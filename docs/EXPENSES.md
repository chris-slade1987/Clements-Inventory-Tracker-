# Command Center · Expenses (super admins)

Month-to-date company expenses from QuickBooks Online, split by branch, benchmarked
against Command Center production. Page: **Command Center → Expenses**
(`/branch-command/expenses`, super admins only). Code: `lib/expenses/*`,
`app/api/expenses`, `app/(app)/branch-command/expenses/*`.

## Weekly upload (every Monday, month to date)

| File | Where | Settings |
|---|---|---|
| Transaction Detail by Account | QuickBooks Online → Reports | This month to date · **Location** column included · accrual · export to Excel |
| Profit and Loss by Location | QuickBooks Online → Reports | Same dates · accrual · export to Excel |
| Paychex payroll PDF | Paychex (each payday) | The full payroll packet (must include the Payroll Journal) |

Upload all of them together. The import **previews** first and refuses to load unless
the Transaction Detail rebuilds the P&L by Location for every location, and each
payroll journal's employees add up to its department and company totals. Re-uploading
a month (QuickBooks) or a check date (payroll) replaces it. Have the bookkeeper
accept/categorize the bank feed first — items still "For review" are in neither report.

**Or send the files in chat.** The COO can hand the same files to Claude instead of
uploading (COO 2026-11-30: "just input the data from here"). Claude parses and
reconciles them, resolves each payroll employee's branch (employee profile; PestPac
route number for technicians without a division), and commits the month as
`prisma/data/expenses/<YYYY-MM>.json` — QuickBooks lines plus payroll **branch totals
per payday × department only** (technicians 101+102 combined; no names, no per-person
pay). `ensureExpensesSeed` (`lib/expenses-seed-ensure.ts`, run from the app layout)
loads it on the next page view through Setting `expenses_seed_rev:<period>`; a bumped
revision replaces only its own seeded uploads and it never overwrites a month or
payday uploaded in the portal. November 2026 was loaded this way (rev 1), and December 2026 month to date (rev 3, COO 12/28: QuickBooks Transaction Detail Dec 1–28 run 12/28 — transactions through 12/25, a superset of rev 2 — reconciled to the Dec 1–28 P&L by Location at every location, plus the 12/11 and 12/24 Paychex payrolls as branch × department totals; the 12/24 journal ties to QuickBooks journal P122426. Rev 2 was QuickBooks Dec 1–14 with the 12/11 payroll; rev 1 QuickBooks through 12/7 with no payroll). The header's "Production through" date is the Technician Production report's own date, not the latest Branch Command report loaded. Each month is one entry in the loader's `MONTHS` list.

## Standing rules (COO 2026-11-30)

1. **Fuel always comes from Coast, never QuickBooks.** The fuel line is the Coast
   fuel-card spend per branch for the month (`fuelByBranch`, the same source as the
   Fuel page and Branch P&L). QuickBooks fuel lines (account 5110) are excluded from
   every total and shown only as an "excluded" note, so fuel is never double-counted.
2. **Pay is shown by branch, never per person.** The page shows gross payroll only as
   branch totals (technicians / sales / corporate & operations). Names appear only in
   the "assign a branch" list, without pay.
3. **The employee profile decides where pay goes.** A profile with a division (General
   Pest / Lawn / Service) → its branch; a profile with no division (office, leadership,
   operations — e.g. the COO, Chief of Staff, HR) → Corporate. No profile: Paychex
   office staff (100) and owners (103) → Corporate; technicians and salespeople are
   listed to assign once.

## How the numbers are built

- **Branch** = the QuickBooks Location (Vero Beach / Stuart / Orlando / Naples /
  Corporate). Untagged lines show as **Not tagged**.
- **Payroll** posts to QuickBooks as one untagged journal entry per payday
  (`P<mmddyy>-…` = the Paychex check date). Each payroll-account line is split by that
  payday's gross pay per branch for the matching Paychex departments: technician
  accounts (5021–5029) by 101 Pest Control + 102 Lawn & Ornamental; office staff (6421)
  by 100 Staff; sales salaries (6423) by 104 Salesman; officers (6422 / 103
  Owner-Shareholder) to Corporate; payroll taxes, benefits and fees by all
  departments. Payroll-account lines not tied to an uploaded payday (e.g. month-end
  benefit reclasses) are split by the month's uploaded payrolls. Splits always add
  back to the original line.
- **Employee → branch**: the Paychex name ("Last, First") is matched to the Canopy
  employee profile (suffixes/titles ignored; "Ronald" ↔ "Ronnie" by first three letters
  when unique) and placed by rule 3 above; unmatched technicians/salespeople are listed
  on the page to assign once (stored in the `payroll_branch_overrides` Setting).
- **Categories**: QuickBooks account number → category (`categoryFor`):
  technician labor, chemical & materials, fuel, vehicle repair, vehicle insurance, route
  software, office & sales payroll, officers, payroll taxes & benefits, rent,
  utilities, marketing, software, professional, general & admin, and
  interest/depreciation/amortization (non-operating). Income (4xxx) is excluded from
  expense totals.
- **Production** = Command Center route completion for the month (`RouteMonth`
  completed $ and stops). **Month target** = `BranchKpiTarget` production.
- **Budget %** = the latest MBR budget for that line ÷ budgeted production (technician
  wages, chemical, fuel, vehicle R&M), branch-level where the MBR has it, else company.

## Known timing effects

- Payroll lands on paydays (biweekly), so labor % moves in steps; the header shows the
  paydays loaded and the last pay period end.
- Revenue isn't booked in QuickBooks until month end; production comes from PestPac.
- QuickBooks fuel is ignored by design (rule 1); Coast fuel is live from the card sync.

## Data handling

Payroll lines store only name, department and gross pay (no addresses, SSNs or
withholdings), visible to super admins only. Payroll files are uploaded in the portal,
never committed to the repository. Data handed over in chat is committed only as
branch × department totals (`PayrollLine.branch` set, `employeeName` a group label).
