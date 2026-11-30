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
  employee profile's branch; names that don't match are listed on the page to assign
  once (stored in the `payroll_branch_overrides` Setting).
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
- Fuel-card charges may post to QuickBooks late.

## Data handling

Payroll lines store only name, department and gross pay (no addresses, SSNs or
withholdings), visible to super admins only. Payroll files are uploaded in the portal,
never committed to the repository.
