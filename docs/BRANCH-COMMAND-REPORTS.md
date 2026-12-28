# Branch Command — weekly report intake (Phase 2 spec)

What the branch (or an admin) exports each week and uploads to **Branch Command**,
and how each file maps to the scoreboard domains + per-technician cards. Mirrors the
Routing Approval ingest pattern: upload → parse → normalized metrics, source-agnostic
(`upload` now, PestPac API later). Run every report for **last week (Mon–Sun)** unless
noted; MTD figures are month-to-date through the run date.

> PestPac report names vary by install. The names below are the common ones — **verify
> the exact report + column names in your PestPac** when we build each parser. Where a
> metric isn't in PestPac (leads/sales), it comes from Sales Center / WorkWave.

## 1. Production & pacing  → domain `production`
- **Report:** *Production Report* (a.k.a. Sales/Production by Branch), run **MTD** and **this week**.
- **Columns needed:** branch, production $ (billed/collected), period.
- **Feeds:** `production_mtd` ($), `production_week` ($), `pacing_pct` (MTD ÷ monthly budget).
- **Budget:** from the monthly manager report / KPI budget already in Canopy (MBR), not PestPac.

## 2. Route & schedule integrity  → domain `route`
- **Report A — Unserviced / Skipped:** *Unserviced Accounts* (or Skipped Services), last week.
  - Columns: date, account, technician, reason. Feeds `unserviced_count`, and
    `unserviced_open` (not yet rescheduled within 7 days — compare to the reschedule report).
- **Report B — Next week's schedule:** *Technician Schedule Report* for **next week**.
  - Confirms routes are built; feeds the "next week ready" check (count of techs with a schedule).
- **Stops/day:** derived from the Technician Production report (Report in §4) ÷ days worked.

## 3. Customer retention  → domain `retention`
- **Report A — Cancellations:** *Cancellation Report* (cancels/stops), last week.
  - Columns: date, account, technician, reason. Feeds `cancellations_count`; "saves" entered by the manager.
- **Report B — Callbacks / re-services:** *Callback* or *Re-service Report*, last week.
  - Columns: original service date, re-service date, technician, account. Feeds
    `callback_rate` = re-services ÷ services (target <3%, alarm >6%).

## 4. Technician oversight  → per-technician cards + `technician`
- **Report:** *Technician Production Report* (per tech), last week.
  - Columns: technician (name/route #), stops/jobs completed, production $, unserviced,
    cancellations, callbacks (join from §2–§3 by technician).
  - Feeds each tech card: production vs. pace, stops/day, unserviced, cancellations, callback rate.
  - **Join key:** tech number ↔ Canopy via the same route-profile mapping Routing Approval uses.

## 5. Compliance & safety (FL 482)  → domain `compliance`
- **Not a PestPac export** — manager checkoffs + existing Canopy data:
  - ID cards / licenses current → Canopy personnel/credentials.
  - Approved products only, use-records complete → manager attestation.
- Feeds the compliance checkoffs (no upload).

## 6. Inventory & finance  → domain `inventory`
- **Already in Canopy** — no upload:
  - Chemical disbursements → the **Check-Out** ledger (sum for the week).
  - Receipts scanned + Friday deposit → manager checkoffs.

## 7. Sales & lead hygiene  → domain `sales`
- **Source:** **Sales Center / WorkWave** (not PestPac), already connected to Canopy.
  - `open_leads`, `stale_leads_60` (60+ days) from the sales pipeline.

---

## Minimum weekly upload set (what the manager actually does)
A short, repeatable list each Friday:
1. **Production Report** (MTD + this week)
2. **Technician Production Report** (per tech, last week)
3. **Unserviced / Skipped**
4. **Cancellations**
5. **Callbacks / Re-services**
6. **Next-week Technician Schedule**

§5–§7 need no upload (Canopy already has them). Each file is dropped on Branch
Command's weekly upload (same confirm-before-apply + replace-on-re-upload flow as
Routing Approval); the parser normalizes into `WeeklyMetric` / `TechWeek`, and the
manager confirms/reacts rather than re-keying.

## Completion & pacing engine (schedule-as-baseline) — `lib/branch-production.ts`

The monthly **Technician Schedule Report is the plan** (already loaded as day-level
`RouteStop` rows via Routing Approval; every stop carries its PestPac **account #** —
the join key). Weekly actuals are matched against it by account #:

- **Completion** — stops completed ÷ scheduled (count) **and** production $ ÷ scheduled $
  (COO decision: track both).
- **Pace** — judged against the **day-level schedule**, not a flat %: expected-done-by-today
  = stops the schedule placed on/before today, per route. `paceDeltaPct = completion −
  expected`; status ahead/on_pace/behind/critical. (So on the 25th each route is measured
  against its *own* calendar, which is why ~10–15% remaining reads as on-pace.)
- **Jobs left behind** — past-due, not completed, not moved to a future day. **Cross-checked**:
  union of the Underserviced report's past-due rows AND schedule-vs-production (so nothing
  slips). `rescheduledAccounts` are excluded.
- **Projection** — month-end completion from the route's own throughput (daily rate ×
  remaining service days); status on_track/at_risk/wont_finish.
- **Route size** — new starts − cancellations (accounts + $). Explicitly NOT "sales".

Pure + unit-tested (`lib/branch-production.test.ts`). Parsers map each PestPac report into
its normalized input shape; the engine never touches Prisma or a file format.

### Reports this adds to the weekly set (parsers pinned to real Oct exports — `lib/branch-production-parse.ts`)
- **Technician Production Report** → `parseProductionReport` (Location=account · Work Date · Service · Amount). Completion + per-tech.
- **Appointment List** (open appts ahead) → `parseAppointmentList` (4-line records). Remaining workload + reschedules — a past-due job on the board ahead is NOT left behind.
- **Unserviced / Uncommitted Orders** → `parseUnservicedReport` (authoritative outstanding; past-due = left behind).
  Run it with **Include Unposted** (Start/End Work Date = the month). With that and the Production report,
  completion uses the **service-order method** (`lib/branch-production-orders.ts`, COO 2026-12-28): stops =
  production lines (callbacks excluded) + uncommitted lines; done = production + posted-not-committed; left
  behind = open orders before today (with $); remaining = open orders today or later. This matches PestPac's
  dashboard. Without Include Unposted the importer warns and falls back to the schedule method.
- **Gain & Loss** — sort by **Branch, Tech 1** and include gains and losses. PestPac drops the headings when
  Service is the second sort; such a run is routed only from facts (a headed run in the same upload, then the
  schedule's account + service / account route) and unplaceable lines are reported.
- **Gain & Loss Report** → `parseGainLossReport` (gains = new starts, losses = cancellations, net $). One file = route growth/decline; replaces separate cancellation + new-start reports. **Not "sales."**
- The **monthly Technician Schedule Report** is the baseline (reuses the routing parser).

Oct reconciliation (through the 25th): schedule 5,862 stops / $674.6K · production 4,946 rows ·
appointments 1,106 open ahead · unserviced 505 → **484 truly left behind ≈ $86.7K** (matches the
schedule-diff estimate of 503) · gain/loss net **−$31.8K** (110 starts $69K vs 107 cancels $101K).

## Where it lives + the forced weekly gameplan (Stage B)

- **Reachability (the toggle).** Branch Command is now the 4th tab on the shared manager
  toggle — **To-dos · KPIs · Routes · Command** (`MyBranchViewToggle`, rendered on My Branch,
  Routing Approval, and Branch Command). The route-completion data lives in the **Command**
  tab, so a manager reaches it from the same toggle as the daily surfaces instead of hunting
  for the nav link.
- **Command deck hero** (`BranchCommandHero.tsx`): a forest command band (brand chrome/content
  duality, same treatment as the Weather Ops deck) at the top of Branch Command. It puts the
  week's **completion %, jobs left behind ($), remaining, callbacks, route net**, the sign-off
  lamp, the branch switcher (leadership), and quick-jumps (Route completion ↓ · Flags ↓ · Sign ↓
  · Routing Approval →) front and center the moment a manager lands. Route completion is rendered
  first in the body (`#route-completion`), then the scoreboard/flags/tech review/sign-off.
- **Branch Command** has a **"Production & Completion"** panel (`ProductionCompletion.tsx`):
  one multi-file drop (auto-detect), a totals strip, a per-route table (completion · pace
  chip · left-behind · callbacks · projection · route net), and the **Jobs-Left-Behind**
  drill-down where each job is marked addressed with a plan. Upload API:
  `/api/branch-command/production` (preview/apply/addressJob; manager+admin).
- **Forced sign-off gate:** `getBranchCommand`'s gate adds `openLeftBehind` (open left-behind
  jobs for the branch's latest loaded month); **the week cannot be signed until every
  left-behind job is addressed** — the forced weekly gameplan. Enforced server-side in the
  `sign` action (it re-checks `gate.canSign`).
- **My Branch glance:** a compact "Route completion" card (completion % · jobs left behind ·
  remaining · callbacks) that deep-links into Branch Command.
- **Leadership rollup:** non-branch-locked viewers see a "Completion rollup · all branches"
  card on Branch Command (per-branch completion % · left-behind · callbacks · net value).
- **Trend + AI route-intelligence:** lights up once ≥2 months are loaded (reads `RouteMonth`
  across periods).

## Build order (Phase 2)
1. Upload UI on Branch Command (reuse the Routing Approval confirm flow).
2. Parsers per report (pin to a real sample export of each — same way the routing
   parser was pinned to the Technician Schedule Report).
3. Map parsed rows → `WeeklyMetric` (branch) + `TechWeek` (per tech) with `source:"upload"`.
4. Status thresholds already exist in `lib/branch-command.ts` (callback <3/>6, stops/day, pacing).

**To build the parsers, we need one real sample export of each report above** (one branch,
one week) — exactly how the routing parser was pinned to your November file.
