# Inventory Module Audit — 2026-12-16
Baseline commit: 4113c88   ·   Prior audit: 2026-11-11-inventory-audit.md
Scope: Inventory ONLY, reliability focus. COO: *"it feels like we are constantly having minor issues with inventory module … why it's not functioning seamlessly."*
Team (read-only): **Ledger & On-Hand Integrity** · **Check-In & Receiving** · **Check-Out & Dispensing** · **Catalog, Reports & Visibility**.
Note: findings come from the code and the LOCAL dev database (read-only). Production counts (how many negative balances, etc.) were not visible and are marked "verify".

## Why it keeps having "minor issues" — the root causes
The core rule (on-hand = SUM of movements) is sound. The recurring problems come from eight design gaps around it; each incident this month was one of these surfacing:

1. **Two stock rules, not one.** A product that has never been "counted / established" at a branch is exempt from the on-hand stop, so its books silently drift below zero. The first receipt or count switches the stop on against that negative balance, and real stock gets blocked. *(12/16 receipt hand-off; repeated "not on hand" reports.)* Six different definitions of "counted" exist across the code; the 40-unit cap exists only in the browser.
2. **Receiving trusts guesses.** The invoice reader's product match is fuzzy word-overlap with no SiteOne item numbers, no memory of corrections, and no check of the invoice's own math or units. Tested against the catalog it matched roach gel → ant gel and wrong sizes. Errors enter the ledger and are fixed later by hand (pack fixes, receipt trace, reconciles).
3. **Units are labels, not conversions.** A case product always multiplies the invoice quantity (an invoice reading "24 EA" posts 24 × 12); other products post "2 CS" as 2 of the product's unit; merges and unit/pack edits re-label existing stock without converting.
4. **Product status sprawl.** ~10 states built from three flags + free-text note markers + the 12/3 "received here" exception, changed by ~16 code paths and 5 separate merge routines. Since 12/3 a retired/denied product that was ever received can still be checked out.
5. **Corrections that don't compose.** Undo a check-in after the receipt hand-off → on-hand negative. Reconcile "correct" then Void → the stock stays deducted. Corrections are dated "today" and move to another month. A count entered after a check-out double-counts it. A manager covering another branch can check out there but can't undo, see it in History, or count there.
6. **Background routines still write stock.** Runtime "healers" in the page layout (baseline, receipts, catalog cleanup, pack units) and deploy steps still post or delete movements with nobody's name; pack-units runs per product on every cold start and would multiply a new matching row ×4/×12. Stock Import still has a "reset" that hard-deletes everything.
7. **Numbers come from different functions and dates.** Dashboard spend still uses the old functions (not the 12/9 Purchases report); three date fields (`invoiceDate`, `createdAt`, `movementDate`) are used by different screens; placeholder budgets look real to managers; low-stock alerts don't reopen.
8. **Missing everyday workflows.** No branch-to-branch transfer (moved stock shows "not on hand" at the receiving branch), and check-ins can only be undone from the receipt screen within 15 minutes.

## Progress since last audit (11/11 → 12/16)
- Voids net out of dispersals, technician spend and reorder (K2 done).
- Go-live baseline and received invoices now "establish" on-hand (933866d); checked in = dispensable at that warehouse (3388857).
- Receipt trace for invoices not showing on-hand (5c54c71); On-hand editable from the report (e53a958); Reconcile can edit warehouse/technician/invoice (532fdeb).
- Pack items stocked/issued as single tubes (ea396e5, 0c1b3fc); per-product case packaging (9ad2aae).
- Check-Out: any warehouse → anyone, full technician picker, Date taken (7756d15, bd8d4f4, c11606e).
- Check-In: warehouse from the invoice's local branch, not Naples (e8b265e); tax & freight captured; check out to a technician from the receipt (e8b265e), drawing on the invoice's units (4113c88).
- Reports: Purchases + Spend merged with chemical category and tax & freight (b090953); dashboard date ranges (e8b265e).

## Ranked plan

### NOW — stop wrong numbers and surprise blocks (mostly S; ~3–5 days)
| # | Item | Area | Effort |
|---|---|---|---|
| 1 | **One stock rule.** Guard every product (drop the "never counted" exemption and the browser-only 40 cap). When a product has no trusted on-hand or would go negative, ask inline "How many are on the shelf?" → post a physical-count adjustment → dispense, keeping the cart. Plus a one-time **negative-balance queue per branch** to clear today's drift. | Ledger / Check-Out | M |
| 2 | **Close the "received" loophole:** the receipt exception applies only to products awaiting a decision (not retired/denied/merged); ignore undone check-ins in the "established"/"received" sets. | Catalog / Ledger | S |
| 3 | **Make corrections compose:** check-in Undo blocks (or voids) linked technician hand-offs; Reconcile "correct" keeps the checkout line link and the original date; Void follows the reversal chain. | Ledger | S |
| 4 | **Remove the dangerous tools:** role + branch check on Reconcile; delete the legacy `/api/check-out` POST (no role check); delete Stock Import (its reset hard-deletes everything) and the `deploy-db` movement wipe; freeze the pack-units healer to the products already converted. | Ledger / Catalog | S |
| 5 | **Check-Out guard hardening:** total lines per product, run the guard inside the transaction, refresh on-hand after submit and clamp the cart (stops surprise 409s and false over-dispense alerts), apply the catalog check to barcode/QR/photo matches. | Check-Out | S |
| 6 | **Check-In unit safety:** use the invoice's unit (no blind × case; block a unit that doesn't match the product until converted); ask the reader for the **shipped** quantity; recompute line totals on edit; require a valid invoice date; run alert checks after the response so a timeout can't hide a posted check-in. | Check-In | S |
| 7 | **Cross-branch coverage:** the manager who checked out at another branch can undo it, see it in History and recount there. | Check-Out | S |

### NEXT — make receiving and the numbers trustworthy (M each; ~2 weeks)
| # | Item | Area | Effort |
|---|---|---|---|
| 8 | **Match by SiteOne item number first**, remember manager corrections, and leave ties/size conflicts unmatched and highlighted instead of guessing. | Check-In | M |
| 9 | **Show the invoice math** in review (qty × price vs line, lines vs subtotal, + tax/freight vs total); acknowledge before Confirm on a gap. | Check-In | S |
| 10 | **Duplicate-invoice guard that works:** normalized vendor + invoice # across all warehouses, inside the transaction, unique index; idempotency keys on confirm/check-out/adjust. | Check-In / Ledger | M |
| 11 | **Branch-to-branch transfer** (linked out/in pair that establishes on-hand at the receiving branch). | Check-Out | M |
| 12 | **One merge routine** with a unit check (refuse or require a conversion factor), moves photos/barcodes, closes requests, active target only. | Catalog | M |
| 13 | **One effective date** (`movementDate` on every movement) used by every report and as-of view; counts take a "counted at" time. | Ledger | M |
| 14 | **Dashboard truth:** spend from the Purchases report; remove placeholder budget bars; alerts carry a branch; low-stock alerts reopen; reorder divides by real history; remove Reports → Overview (ignores the branch lock). | Visibility | S–M |
| 15 | **Product requests:** atomic approve, no typed on-hand when stock was received, one decisions inbox (no double queue), refuse merged targets. | Catalog | S |
| 16 | **Document Intake drafts** pick the branch from the invoice and link to the invoice so they can't be confirmed twice. | Check-In | S |

### LATER — simplify the structure (M–L)
17. **One product status** (`pending | active | retired | merged`, decided-by/at), one `setProductStatus()` for every writer. *(L)*
18. **Retire the healers and one-off loaders** from the layout, pages and `deploy-db` after confirming production markers. *(M)*
19. **Flow simplification** from 11/11: Check-Out scan → cart → submit; Check-In auto-read, flagged lines first, hide developer text, manual fallback when reading fails; check-in history with Undo. *(M)*
20. **In-app PestPac shipment upload** sharing one duplicate check with Check-In. *(M)*
21. Label and tie out the three chemical-spend sources (QuickBooks, board report, invoices). *(M)*

## Quick wins (S, high value)
- Block check-in Undo when a hand-off exists (or void it with the undo).
- Carry the checkout line + original date onto Reconcile corrections.
- Delete legacy `/api/check-out` POST, Stock Import, the deploy wipe.
- Narrow the "received" exception; ignore undone check-ins.
- Refresh/clamp on-hand after each check-out; group lines per product.
- Ask the reader for shipped quantity; recompute line totals; require a valid date.
- Remove placeholder budget bars; reopen low-stock alerts.

## Full findings by domain

### Ledger & On-Hand Integrity
- **A1** Six definitions of counted/established/available (`lib/stock-count.ts:41,49-54,87-103`; `onhand-ledger/route.ts:47-53`; `ScanCheckoutClient.tsx:13,145`; legacy `/api/check-out:88`). WRONG-NUMBER · M
- **A2** Never-counted products driven negative; server has no cap (`checkout/route.ts:142-155`). BLOCKS-WORK · S
- **A3** Guard doesn't total lines per product (`checkout/route.ts:140,148-155`). WRONG-NUMBER · S
- **B1** Reconcile correct → Void leaves stock off the books (`reconcile/route.ts:184-197`; `void/route.ts:59-64`). CORRUPTS-DATA · S
- **B2** Check-in undo ignores linked hand-offs (`check-in/undo/route.ts:62-81`). CORRUPTS-DATA · S
- **B3** Merges re-point movements (`updateMany`) with no unit check, 4 copies (`received-product.ts:51-66`; `products/confirm:90-100`; `product-request:176-185`; `catalog-cleanup.ts:223`). CORRUPTS-DATA · M
- **B4** Reversals/corrections dated now (`reconcile/route.ts:170-196`; `void/route.ts:65-76`). WRONG-NUMBER · S
- **C1** Counts applied as of entry time, not count time; backdated check-outs only warn (`stock-count/route.ts:58-80`; `checkout/route.ts:243-253`). WRONG-NUMBER · S
- **C2** Counts truncated to whole numbers while check-ins accept decimals. WRONG-NUMBER · S
- **D1** Unit / pack edits re-label stock on hand (`manage/products/route.ts:39,59-62`; `catalog-cleanup.ts:342-345`). WRONG-NUMBER · S
- **D2** Check-in unit dropdown relabels without converting (`check-in/confirm:170,198-220`). WRONG-NUMBER · M
- **E1** Three date fields across reports (`reporting.ts:1243-1255,1146-1186`; `receipts-core.ts:152-157`). Local DB: all 22 PestPac receipt check-ins have createdAt 27 days after movementDate. WRONG-NUMBER · M
- **F1** Layout healers write movements on page load; baseline/cleanup have no claim lock (`layout.tsx:67-90`; `onhand-baseline.ts`; `pack-units-ensure.ts`). CORRUPTS-DATA (latent) · S–M
- **F2** `deploy-db` movement wipe and Stock Import reset still live (`deploy-db.ts:905-913`; `manage/inventory-import/route.ts:33-41`). CORRUPTS-DATA (latent) · S
- **G1** Reconcile + legacy check-out API: no role/branch check. CORRUPTS-DATA · S
- **G2** No idempotency; guards read outside transactions (check-out, check-in duplicate check, Reconcile adjust, request approve). CORRUPTS-DATA · M
- Local DB: 1 negative pair (Advion Cockroach Gel, Vero −6; off-catalog, invisible to managers). Production: verify.

### Check-In & Receiving
- **A1** Matcher confuses siblings (roach↔ant gel, 8 oz↔1 qt, 10 gm↔500 gm); ties go to the first DB row (`invoice/match.ts:28-56`; `check-in/parse/route.ts:54-60`). WRONG-NUMBER · M
- **A2** Item numbers never used; corrections never remembered; picking a product overwrites the invoice text (`anthropic.ts:4-25`; `CheckInClient.tsx:347`; `siteone-aliases.ts` script-only). WRONG-NUMBER · M
- **A3** Case products always multiply, ignoring the invoice's unit (`confirm/route.ts:189-194`). WRONG-NUMBER · S
- **A4** Non-case units are labels; ledger mixes units (`confirm/route.ts:162,218`). WRONG-NUMBER · S
- **A5** Every unmatched line creates a new off-catalog product; surcharge lines may become products (verify). WRONG-NUMBER · S
- **A6** Reader may record ordered, not shipped, quantity (verify on a real backordered invoice). WRONG-NUMBER · S
- **B1** No invoice math validation. WRONG-NUMBER · S
- **B2** Stored line total stale after edits (Purchases uses it). WRONG-NUMBER · S
- **B3** Unparseable invoice date silently becomes today. WRONG-NUMBER · S
- **C1** Duplicate guard: exact distributor text, exact invoice #, per warehouse, blank # never checked, outside the transaction, no unique index. CORRUPTS-DATA · M
- **C2** Post-commit alert checks can time out → "Network error" on a posted check-in (verify timing). CORRUPTS-DATA · S
- **C3** Document Intake drafts skip branch resolution and footer fields; can be confirmed twice (`lib/intake.ts:286-299`). WRONG-NUMBER · S
- **D1** Confirm accepts any branch; Undo is own-branch only. BLOCKS-WORK · S
- **D2** Undo after hand-off → negative (same as Ledger B2). WRONG-NUMBER · S
- **D3** Undo only on the receipt screen, 15 min. FRICTION · M
- **E1** ~18 taps + typing for a 10-line invoice; 6 controls per line; developer copy shown. FRICTION · S–M
- **E2** Reader failure shows a raw API error; uncompressed phone photos; `max_tokens` 3000 may truncate long invoices (verify). BLOCKS-WORK · S
- **E3** New PestPac shipments need a developer commit; one-way duplicate check. BLOCKS-WORK · M

### Check-Out & Dispensing
- **A1** Uncounted exemption → negative → later blocks (root of 12/16; `checkout/route.ts:142-155`). CORRUPTS-DATA · M
- **A2** Blocked product is a dead end ("Nothing on hand to dispense"; Stock Count link drops the cart; cross-branch count refused). BLOCKS-WORK · S–M
- **A3** UI and server disagree: no refresh after submit, cart unclamped, 40 cap browser-only, warehouse switch keeps old caps (`ScanCheckoutClient.tsx:410,476-483,346-375,660-676`). BLOCKS-WORK · S
- **A4** No branch-to-branch transfer (`schema.prisma:382`). BLOCKS-WORK · M
- **A5** Undo check-in after hand-off → negative; undone check-ins still count as established. WRONG-NUMBER · S
- **A6** Lines not totalled per product; guard outside transaction; `isCountReason` matches "account". CORRUPTS-DATA (rare) · S
- **B1** Leadership escalated twice for one block. FRICTION · S
- **B2** Off-catalog products reach the cart via barcode/QR/photo (K7 partial). FRICTION · S
- **C1** Any-warehouse check-out, but void/History/Stock Count are own-branch only. BLOCKS-WORK · S
- **D1** Reconcile correct of a check-out: re-dated, unlinked from the checkout line, unchecked, breaks later Void. WRONG-NUMBER · M
- **D2** Backdated check-out after a later count double-deducts (warns only after posting). WRONG-NUMBER · S
- **E1** Legacy `/api/check-out` POST live with no role check. CORRUPTS-DATA (latent) · S
- **E2** Three healers + full ledger reads on every Check-Out load and scan. FRICTION · M
- **E3** Pack products are a hard-coded name list (`pack-units.ts:32-43`). WRONG-NUMBER · M
- **E4** Two request forms; duplicate pending requests; non-atomic approve; no on-hand asked. FRICTION · S
- **E5** Technician picker gaps mostly closed (only people not on the org chart). FRICTION · S

### Catalog, Reports & Visibility
- **A1** Retired/denied/discarded products still dispensable if ever received; undone check-ins count (`checkout/route.ts:104-112`; `stock-count.ts:81-100`). CORRUPTS-DATA · S
- **A2** ~10 product states, ~16 writers; Products-editor deactivation reverted by the approved-catalog reconcile if the build writes to prod (verify). CORRUPTS-DATA · L
- **A3** Five merge routines; photos not moved by Catalog Review merge despite the editor saying so; no unit check. CORRUPTS-DATA · M
- **A4** Product-request holes (K6): typed on-hand double-counts received stock; non-atomic approve; old request revives a merged twin; check-in products land in two queues; no de-dupe. CORRUPTS-DATA · S each
- **A5** Stock Import wipe still live (K5). CORRUPTS-DATA · S
- **A6** Pack-units healer can multiply a new matching row ×4/×12 on cold start. CORRUPTS-DATA · S
- **B1** Purchases share math counts reversal + replacement → corrected lines under-reported (`reporting.ts:964-984`). WRONG-NUMBER · S
- **B2** Dashboard spend, category, top products, Reports Overview use old functions (no reversals, no tax/freight). WRONG-NUMBER · S
- **B3** Overview compares invoice cases to on-hand units. WRONG-NUMBER · S
- **B4** Corrected check-out moves to the correction's day in Dispersals/tech spend. WRONG-NUMBER · S
- **B6** Three chemical-spend sources (QuickBooks, board report, invoices) unlabelled. WRONG-NUMBER · M
- **B7** On-hand value uses the last price of any movement regardless of unit (verify). WRONG-NUMBER · S
- **C1** Placeholder budgets look real on managers' branch tiles (`lib/budgets.ts`). WRONG-NUMBER · S
- **C2** Alerts have no branch; managers see every branch's. FRICTION · M
- **C3** Low-stock alerts never reopen; negative-stock alerts never auto-close. WRONG-NUMBER · S
- **C4** Low stock computed in 4 places; alerts refreshed only on in-app check-in. WRONG-NUMBER · S
- **C5** Reorder divides by 90 days with ~47 days of history; includes reversed check-ins; mixes packs/tubes (K10). WRONG-NUMBER · S
- **C6** "Products to Confirm" nudge for admins/HR who can't open `/manage`. FRICTION · S
- **D1** Reports Overview is the default and ignores the branch lock (also in CSV). WRONG-NUMBER · S
- **D2** Catalog admin structure unchanged (5 tabs + sub-tabs; Labels lists unapproved). FRICTION · M
- **D3** WORKFLOWS row says Purchases/Dispersals default to last month (code: this month); ~8 dead report functions. FRICTION · S

## Prior recommendations — status (11/11 → 12/16)
| Item | Status |
|---|---|
| K1 one stock rule / counted / 40 cap | **Partial** — baseline + receipts establish on-hand; exemption and browser-only cap remain (root of 12/16) |
| K2 voids net out | **Done** |
| K3 Reconcile/legacy API guards | **Not done** |
| K4 branch lock | **Superseded** (COO 11/13 "any warehouse"); undo/History/count not aligned; Check-In default fixed 12/9 |
| K5 Stock Import wipe | **Not done** |
| K6 product-request holes | **Partial** |
| K7 off-catalog in cart | **Partial** (manual search fixed; barcode/QR/photo not) |
| K8 case/unit | **Partial** (× case compounding superseded by per-product packs; unit dropdown still relabels; duplicate guard unchanged) |
| K9 dashboard budgets/alerts | **Not done** |
| K10 reorder | **Not done** |
| K11 baseline erase | **Superseded** (v4 measures as of count date; concurrency risk remains) |
| K12 deploy-time wipes | **Not done** |
| Plan 7 manager nav / History undo | **Not done** |
| Plan 8 Check-Out scan → cart → submit | **Not done** |
| Plan 9 Check-In snap → review → confirm, item-number match | **Not done** |
| Plan 10 Reports 5 → 3 | **Partial** (Spend folded in 12/9; Overview remains) |
| Plan 11 Catalog admin | **Not done** |
| Plan 12 one product status | **Not done** (grew with the 12/3 exception) |
| Plan 13 healers out of the page path | **Not done** (pack-units added to layout + pages) |
| Plan 14 delete one-off loaders | **Not done** |
| Plan 16 in-app shipment upload | **Not done** |
| Plan 17 low stock in one place | **Not done** (now 4 places) |
