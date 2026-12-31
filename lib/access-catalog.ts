// ---------------------------------------------------------------------------
// Access Rights catalog — the single source of truth for what the portal can
// gate. It lists every module and the sub-pages/tools under it, the access
// levels, and the DEFAULT grant each level has today. The Settings & Admin →
// Access Rights screen renders this, and `lib/access.ts` resolves a user's
// effective grants (level default, overlaid with any per-user override).
//
// IMPORTANT (see CLAUDE.md "Access Rights registry tracks the code"): whenever a
// route, page, or tool is added, renamed, merged, or removed, update MODULES and
// the affected levels' DEFAULT_GRANTS in the SAME change, so the admin screen
// always mirrors the real portal.
//
// Pure data + helpers only — safe to import from both server and client.
// ---------------------------------------------------------------------------

/** What a level/user may do with one item. `true` = access; view/edit = split.
 *  `false` appears ONLY in a per-user override, to explicitly remove access the
 *  level otherwise grants. Level defaults never store `false` (absence = no access). */
export type AccessValue = true | "view" | "edit";
export type Grants = Record<string, AccessValue | false>;

export type AccessLevel = { key: string; name: string; desc: string };
export type AccessItem = { id: string; name: string; ve?: boolean; note?: string };
export type AccessModule = { id: string; name: string; sub: string; items: AccessItem[] };

export const LEVELS: AccessLevel[] = [
  { key: "super_admin", name: "Super Admin", desc: "Full access to everything, including access rights and access-level editing. (Chris, Julie, April.)" },
  { key: "admin", name: "Admin (team-scoped)", desc: "Admin reach across the portal, but personnel limited to their own team; cannot edit access levels." },
  { key: "field_ops", name: "Field Ops Director", desc: "Full admin reach plus the Field Ops command center; cross-branch operational oversight." },
  { key: "manager", name: "Branch Manager", desc: "Their own branch only: dashboard, team, inspections, scorecard, checklists, and branch inventory/fleet." },
  { key: "senior", name: "Senior Leadership", desc: "Company executive views, compliance, and oversight; no day-to-day inventory or fleet operations." },
  { key: "hr", name: "HR", desc: "The full People/HR area, hiring, onboarding, reviews, PTO, and the certification program." },
  { key: "sales_director", name: "Sales Director", desc: "Admin-level reach for their domain: company + branch metrics, cross-branch sales team oversight and advisor goals, and the service advisors' profiles/logs." },
  { key: "service_advisor", name: "Service Advisor", desc: "Lands on their own sales dashboard (My Sales Goals: SmarterLaunch funnel, scorecard, lead map, goal planner + Message the Sales Director), plus Weather and self-service. Also views the Sales Team hub (whole team, read-only) and the Cancellation Center (own branch). No branch KPIs, inventory, fleet or executive." },
  { key: "board", name: "Board Observer", desc: "Read-only executive views and the company bulletin. Nothing else." },
  { key: "employee", name: "Employee / Technician", desc: "Self-service only: their work, training, PTO, and the bulletin." },
];

export const MODULES: AccessModule[] = [
  { id: "mybranch", name: "My Branch", sub: "Branch operations", items: [
    { id: "my-branch", name: "Branch Dashboard" }, { id: "team", name: "My Team", ve: true }, { id: "inspections", name: "Vehicle Inspections" },
    { id: "warehouse", name: "Warehouse Inspection", ve: true }, { id: "qc", name: "Quality Control", ve: true }, { id: "branch-hub", name: "Branch Hub / Documents" },
    { id: "scorecard", name: "My Scorecard", ve: true, note: "Edit = sign. `/my-branch/scorecard` shows only the scorecard of the manager reviewed (matched by linked employee, else same name on a manager login for the branch) to that manager, their direct supervisor and super admins; anyone else sees a private-review notice." }, { id: "tech-reviews", name: "Annual Technician Reviews", ve: true, note: "`/reviews/technician` (list + branch progress) and `/reviews/technician/[id]` (the interactive review form). COO 2026-12-01. KPIs come from the PestPac + Verizon review data file and are never editable; Edit = set/reset targets (with a reason), mark a number as a data problem, confirm/overturn speeding, the four 3-2-1 ratings, comments, and approve (manager certification). Edit = super admins and the tech's org-chart supervisor (through the review's linked profile) — or, when no supervisor is on file or the supervisor has no active login, the manager(s) of the tech's branch; super admins see a Conducted by column naming who each review goes to and any routing problem (COO 2026-12-17); the list shows each person only the reviews they conduct (super admins see every branch) — the HR and senior-leadership `view` grant only opens the list, which then holds just their own direct reports' reviews. Reviews are private (COO 2026-12-08): any review is seen only by the reviewer, the person reviewed, that person's direct supervisor on the org chart, and super admins — no role, HR flag or senior-leadership grant reaches someone else's review (`lib/review-access.ts`, self-guarded). On approval the super admins are notified; the technician sees their own review (self-guarded, not grant-gated) and, from the 2027 reviews, is notified and must sign it — the 2026 round has no technician sign-off (COO 2026-12-17). Also shown on the employee profile and the manager home to-do list (due Dec 20)." }, { id: "tech-review-comp", name: "Technician Reviews · Compensation upload", note: "Super admins load each technician's year-to-date pay (Paychex stubs) for the reviews (`POST /api/tech-reviews/compensation`, self-guarded). Each person's pay appears ONLY on their own review — to the technician, their reviewing supervisor and super admins — never on a shared or grouped view." }, { id: "branch-training", name: "Team Training" }, { id: "branch-pto", name: "Branch PTO" },
    { id: "branch-command", name: "Branch Command", ve: true, note: "Weekly branch cockpit — fed scoreboard + AI forced-feedback + attested weekly sign-off. Edit = respond / sign." }, { id: "expenses", name: "Command Center · Expenses", ve: true, note: "`/branch-command/expenses` — super admins only (COO 2026-11-30). Month-to-date QuickBooks expenses by branch + category, payroll split by branch from the Paychex journals, benchmarked against Command Center production and MBR budget ratios. Edit = upload the weekly QuickBooks exports + payroll PDFs, assign payroll names to branches. Self-guards on isSuperAdmin; the toggle tab only shows to super admins." },
    { id: "routing-approval", name: "Routes", ve: true, note: "Monthly routing review (\"Routes\", `/routing-approval`) — map + per-tech sign-off + scoped optimizer (stop / day order / week / month) with before→after efficiency + PestPac change-set export. Edit = approve / sign. Upload is admin-only." },
    { id: "cancellations", name: "Cancellation Center", ve: true, note: "`/management/cancellations`, in the Company center nav (COO 2026-11-16: super admins, admins and branch managers; 2026-11-21: + service advisors, view, pinned to their branch). PestPac Gain & Loss Report (one month, sorted by Branch, Route) broken out by branch, division, service type, route/technician, city and account value, with an MBR cancellations variance check. View = dashboard (branch managers pinned to their branch); Edit = upload a month (admin role only; the API also requires role admin)." },
    { id: "checklists", name: "Checklists", ve: true }, { id: "sops", name: "SOP Runner", ve: true, note: "Edit = run / sign" },
    { id: "weather", name: "Weather Ops", note: "Forecast → routing/service impact: current + risk + AI ops briefing + 5-day + radar. Managers see their territory; admins all. Read-only page (config is weather-settings)." } ] },
  { id: "inventory", name: "Inventory", sub: "Stock & movements", items: [
    { id: "dashboard", name: "Inventory Dashboard", note: "Reorder / low stock card: consumables only, real usage + buying patterns, nightly Claude review; managers/admins can mark an item Not needed here (90 days, Undo)." }, { id: "check-in", name: "Check-In", note: "The warehouse is set from the invoice's local branch / ship-to (never a default branch). The receipt screen offers Check out to a technician now (managers/admins — posts through the Check-Out API, same guards + 15-min undo)." }, { id: "check-out", name: "Check-Out" }, { id: "stock", name: "Stock" },
    { id: "stock-count", name: "Stock Count" }, { id: "history", name: "History" }, { id: "reconcile", name: "Reconcile" }, { id: "reports", name: "Reports", note: "Tabs: Overview · Purchases · Dispersals · On-hand. Spend was folded into Purchases (2026-12-09; `?view=spend` lands on Purchases) — one purchasing report with by-distributor / chemical-category / branch / month summaries, invoice lines with category, and an Include tax & freight checkbox. Includes the On-hand \"How this number was built\" breakdown (GET /api/inventory/onhand-ledger, read-only, same grant)." }, { id: "alerts", name: "Alerts" },
    { id: "photo-catalog", name: "Photo Catalog", note: "Capture + match product label photos (human-in-the-loop); managers + admins" },
    { id: "product-profile", name: "Product Profile (read-only)", note: "Read-only product detail view at /manage/products/[id] — photo, fields, linked barcodes, on-hand & movements. Any inventory viewer (managers + admins); editing stays super-admin on the Edit screen (the `products` item)." },
    { id: "catalog", name: "Catalog" }, { id: "labels", name: "Labels" } ] },
  { id: "catadmin", name: "Catalog & Inventory Admin", sub: "The /manage area", items: [
    { id: "products", name: "Products", note: "Catalog add/edit/deactivate + per-product photos — super-admin-only (Chris, Julie, April)" },
    { id: "stock-import", name: "Stock Import", note: "Bulk product/stock import — super-admin-only" },
    { id: "confirm", name: "Catalog Review", note: "Duplicates + off-catalog + new-product confirm queue — super-admin-only" },
    { id: "product-requests", name: "Product Requests", note: "New-product approval queue — super-admin-only (Chris, Julie, April); self-guarded with isSuperAdmin" },
    { id: "scan-intel", name: "Scan Intelligence", note: "Check-out AI photo-identify accuracy log + 'turn good scans into reference photos' queue — super-admin-only (Chris, Julie, April); self-guarded with isSuperAdmin" },
    { id: "inventory-data-review", name: "Inventory Data Review", note: "Also `/manage/data-review/count-12-23` — READ-ONLY preview of the 12/23/2026 manager physical-count spreadsheet against live balances (COO 2026-12-29); the approved 12/23/2026 inventory reset posts from here (one-time, checked, reversible; snapshot CSV + Reverse for super admins — `/api/manage/inventory-reset`). `/manage/data-review` — READ-ONLY production data audit (COO 2026-12-23): negative balances, look-alike products, mixed units, duplicate invoices/receipts/entries, mis-dated rows, balances that may be historically wrong, and pending approvals already holding stock, with a CSV of every record. Changes nothing; Julie approves any clean-up (posted later as reversals/adjustments). Super-admin-only (Chris, Julie, April); self-guarded with isSuperAdmin" },
    { id: "technicians", name: "Technicians" } ] },
  { id: "fleet", name: "Fleet", sub: "Vehicles & fuel", items: [
    { id: "fleet", name: "Fleet Overview" }, { id: "fleet-detail", name: "Vehicle Detail" }, { id: "fleet-inspect", name: "Inspect Vehicle" },
    { id: "fleet-assign", name: "Driver Assignments" }, { id: "fleet-fuel", name: "Fuel" }, { id: "fleet-service", name: "Log Service" }, { id: "fleet-retired", name: "Retired Vehicles" } ] },
  // Executive dashboard (nav/IA refactor P1): `management`, `executive`, `board`,
  // `benchmarking` and `sales-attrition` are now the four TABS of the one tabbed
  // `/executive` dashboard (Overview · Branches · Financials · Sales & Attrition);
  // the old routes redirect in. The `management` item (Overview) is what the (app)
  // layout gates `/executive` on — the least-privileged tab; the Branches /
  // Financials (`executive`/`board`/`benchmarking`) and Sales (`sales-attrition`)
  // tabs self-guard in-page (canViewExec / canManageSales). `insights` is retired as
  // a page (folded into the docked Copilot) — kept here for the redirect's guard.
  { id: "mgmt", name: "Management & Executive", sub: "Company-wide", items: [
    { id: "management", name: "Executive · Overview (operating KPIs)", ve: true, note: "Overview tab of /executive — role-scoped operating budget-vs-actual; gates page access. Not exec-only (branch managers branch-scoped, admins/exec company-wide)." },
    { id: "executive", name: "Executive · Branches tab (per-branch P&L)", ve: true, note: "Branches tab of /executive — per-branch P&L + cross-branch benchmarking. Exec-only; self-guarded in-page (canViewExec)." },
    { id: "board", name: "Executive · Financials tab (P&L / balance sheet / cash flow)", ve: true, note: "Financials tab of /executive. Exec-only; self-guarded in-page. `/management/board` redirects here." },
    { id: "insights", name: "Insights (AI) — retired page / redirect", note: "Standalone page retired; the docked Canopy Copilot is the single AI entry point. Kept for the `/management/insights` redirect's guard (admin + senior)." },
    { id: "sales-attrition", name: "Executive · Sales & Attrition tab", ve: true, note: "Sales & Attrition tab of /executive — pipeline + cancellations. Exec OR Sales Director; self-guarded in-page (canManageSales). `/management/sales` redirects here." },
    { id: "sales-team", name: "Sales Team", ve: true, note: "`/sales`. Leads, proposals, signed agreements (first-year + annual revenue) and outstanding agreements come from SmarterLaunch hourly (COO 2026-11-30) — only monthly targets are manual. Edit = Sales Director / admins (goals, director tools). View = branch managers (every branch, read-only — COO 2026-12-26) and service advisors (advisors' goals and actuals only, all branches — no branch/company totals, budgets, coaching queue, follow-ups, other advisors' goal sheets, customer follow-up list or non-advisor sales; `/sales/[id]` redirects advisors)." }, { id: "sales-my-team", name: "Sales Team · My Team (service advisors)", note: "`/sales/team` (COO 2026-12-31). The Sales Director's team page: every service advisor (any branch) with a 90-day snapshot of write-ups, coaching, call-outs and reminders; each card opens the advisor's profile to log coaching, write-ups, call-outs and notes. Sales Director + admins (self-guarded with canManageSales)." }, { id: "sales-other", name: "Sales Team · Other sales", note: "Sales by non-advisor sellers (technicians, branch managers, leadership, unmatched SmarterLaunch users) + the outstanding-agreement follow-up list, on `/sales` (COO 2026-11-30). Super admins, admins, the Sales Director, and branch managers (every branch). NEVER service advisors — the page doesn't load those rows for them." }, { id: "sl-seller-match", name: "SmarterLaunch seller matching", note: "Super admins link a SmarterLaunch seller name to an employee profile (`/sales` list + `POST /api/sales/smarterlaunch/sellers`, self-guards on isSuperAdmin); their sales then count for that person." }, { id: "sales-agenda", name: "Weekly Sales Agenda", ve: true, note: "`/sales/agenda` — Howard's Thursday team agenda + rep scorecards (generated 7:00 AM ET from SmarterLaunch + game plans; metrics frozen per week). Edit = fill notes/coaching actions, refresh a draft, submit (Sales Director; admins on his behalf). Super admins (Chris, Julie) mark it reviewed. Self-guards on canManageSales." }, { id: "scorecards", name: "Scorecards", ve: true, note: "`/management/scorecards` — the branch-manager quarterly review. The branch picker lists only the reviews this user may see: the manager reviewed (sign only), their direct supervisor and super admins (score / finalize / publish). The same rule gates the scorecard APIs, coaching notes, archived scorecards in the Branch Hub, the Executive scorecard strip and Canopy's get_scorecard. Reviews are private (COO 2026-12-08): any review is seen only by the reviewer, the person reviewed, that person's direct supervisor on the org chart, and super admins — no role, HR flag or senior-leadership grant reaches someone else's review (`lib/review-access.ts`, self-guarded)." },
    { id: "scorecards-overview", name: "Scorecards · Overview (all quarterly reviews)", note: "Super admins only. `/management/scorecards/overview` — every quarterly review (4 branch-manager scorecards + the Sales Director review) with status, score and bonus; super admins land here from Scorecards. Self-guarded (isSuperAdmin)." },
    { id: "sales-director-review", name: "Scorecards · Sales Director Review", note: "Super admins only. `/management/scorecards/sales-director` — the Quarterly Sales Director Review (moved from Sales Team; `/sales/quarterly-review` redirects here). Release & email → Director e-signs via `/sales-review-sign/[token]`. Self-guarded (isSuperAdmin)." },
    { id: "benchmarking", name: "Branch Benchmarking", note: "Cross-branch league table + pacing — now rendered in the Executive · Branches tab. `/management/benchmarking` redirects there; exec-only (self-guarded)." },
    { id: "audits", name: "Branch Audits", ve: true, note: "Director of Field Ops quarterly branch audit (`/management/audits`, fill at `/edit`, read-only signed form at `/management/audits/[id]`). Two e-signatures: the auditor (admin / Director of Field Ops) signs to route it to the branch manager, who signs via a tokenized no-login link (`/audit-sign/[token]`, public) — which files the signed form to the Branch Hub + both profiles and credits the auditor. Branch managers can also sign in-app and see signed audits on their profile + Branch Hub (read-only)." }, { id: "compliance", name: "Compliance & Insurance", ve: true, note: "Compliance Command Center (senior leadership) + the Insurance tab (admin / senior / HR). Insurance was folded in from the former standalone page (P2)." }, { id: "insurance", name: "Insurance (tab of Compliance)", ve: true, note: "Now the Insurance tab of /management/compliance. `/management/insurance` redirects there. Admin / senior / HR." },
    { id: "documents", name: "Documents", ve: true }, { id: "upload-mbr", name: "Upload MBR" },
    { id: "checklist-oversight", name: "Checklist Oversight" }, { id: "branch-command-oversight", name: "Branch Command Oversight", note: "Cross-branch weekly scoreboard rollup (Phase 4)" }, { id: "routing-oversight", name: "Routing Oversight", note: "Cross-branch monthly routing sign-off rollup (Phase 4)" }, { id: "field-ops", name: "Field Ops Center" }, { id: "sop-library", name: "SOP Library", ve: true, note: "Edit = publish / assign" } ] },
  { id: "people", name: "People / HR", sub: "Personnel & hiring", items: [
    { id: "hr-home", name: "HR Command Center" }, { id: "people", name: "People Roster", ve: true }, { id: "people-profile", name: "Employee Profile", ve: true, note: "Coaching / write-ups / recognition / accidents, call-outs and reminders can be logged by admins, HR, the branch manager, the Sales Director (service advisors) and any org-chart supervisor (lib/supervision.ts)." },
    { id: "pto-calendar", name: "PTO Calendar" }, { id: "callouts", name: "Call-outs", note: "Attendance on the employee profile: call-outs plus partial days (tardy, left early, half day — COO 2026-12-17); the overview counts call-outs only." }, { id: "reviews", name: "New-hire Reviews", note: "`/management/people/reviews` — every 30/60-day review: super admins only. A single review (`/reviews/[id]`) opens for its assigned reviewer, the new hire, their direct supervisor (read-only) and super admins. Reviews are private (COO 2026-12-08): any review is seen only by the reviewer, the person reviewed, that person's direct supervisor on the org chart, and super admins — no role, HR flag or senior-leadership grant reaches someone else's review (`lib/review-access.ts`, self-guarded)." }, { id: "hiring", name: "Hiring / ATS" },
    { id: "candidates", name: "Candidates" }, { id: "hiring-templates", name: "Hiring Templates" }, { id: "prehires", name: "Pre-hires" }, { id: "former", name: "Former Employees" },
    { id: "org", name: "Org Chart" }, { id: "handbook-acks", name: "Handbook Acknowledgments" } ] },
  { id: "training", name: "Training Center", sub: "Courses & certifications", items: [
    { id: "training-courses", name: "Course Authoring" }, { id: "training-assign", name: "Assign Training" }, { id: "training-record", name: "Employee Cert Record", ve: true, note: "Edit = mark complete" },
    { id: "training-reports", name: "Training Reports" }, { id: "certifications", name: "Certifications Catalog", ve: true } ] },
  { id: "settings", name: "Settings & Admin", sub: "Super-admin tools", items: [
    { id: "access-rights", name: "Access Rights" }, { id: "connections", name: "Data Connections" }, { id: "copilot-insights", name: "Copilot Insights", note: "Read-only Copilot usage + knowledge-gaps report; self-guarded (super admins)" }, { id: "weather-settings", name: "Weather Settings", note: "Admin-only — Weather Ops rule thresholds, forecast locations, and the fertilizer blackout calendar. Page self-guards with requireAdmin." },
    // System Map relocated here from the Management/Executive nav (nav/IA refactor
    // P2) — it's an admin utility. Admin + senior leadership (page self-guards);
    // surfaced in the Settings & Admin footer of AppShell.
    { id: "system-map", name: "System Map", note: "Auto-generated workflow/interconnection map from docs/WORKFLOWS.md; admin + senior leadership. Lives in the Settings & Admin nav footer." },
    { id: "users", name: "Users & Access", note: "Sign-ins & passwords panel (one-time set/reset links, temporary password, unlock, change email, sign out everywhere, activity log) is super admins only. Replaces the retired Login Audit." }, { id: "email-log", name: "Email Log" }, { id: "sys-settings", name: "System Settings" } ] },
  { id: "self", name: "Self-service", sub: "Available to the signed-in person", items: [
    { id: "me", name: "Employee Hub" }, { id: "me-profile", name: "My Profile" }, { id: "me-hr", name: "HR & Support" }, { id: "me-training", name: "My Training" }, { id: "me-sales", name: "My Sales Goals", note: "`/me/sales` — the service advisor's home (login lands here). Their own live funnel, scorecard, lead heat map + lead sources (SmarterLaunch feed), monthly goal planner with Sales Director proposals/approval, and a Message-the-Sales-Director button (Inbox thread)." }, { id: "me-pto", name: "My PTO" },
    { id: "me-hiring", name: "My Hiring" }, { id: "account", name: "Account" }, { id: "bulletin", name: "Company Bulletin" },
    { id: "bulletin-post", name: "Company Bulletin · Post & manage", note: "Create, edit, feature, publish/schedule and REMOVE bulletin posts (stories, announcements, shoutouts, events) and company-calendar entries, with photos (`/bulletin` New post / + Event, `/api/bulletin/post`, `/api/bulletin/event`; COO 2026-12-17). Super admins and admins (login role admin) always have it — the server floor, so they can never be locked out — plus the designated authors flagged on their login; grant it here to let any other level or person post. Remove is a soft remove (hidden everywhere, acknowledgments kept). Self-guarded (canAuthorBulletin)." },
    { id: "inbox", name: "Inbox" }, { id: "help", name: "Help" },
    { id: "groundwork", name: "Groundwork", note: "Universal work home: My Work (To-Dos + follow-ups), Huddles, The Greenhouse, Projects. Assigning to others is role-scoped server-side." },
    { id: "org-chart", name: "Org Chart (company)", note: "Universal company-readable reporting chart + directory search (/org); cards are read-only for field TECHNICIANS, and every other staff member may expand + edit a card's info (route, approved services, corporate role / who-to-go-to, scheduling) company-wide — enforced server-side in updateTileFields. SUPER ADMINS (Chris/Julie/April) additionally get an 'Edit structure' mode to reassign a person's supervisor (POST /api/org/reports-to, gated by canManageAccessRights, cycle-guarded) which updates their profile + team. Distinct from the HR-console Org Chart item." },
    { id: "ask-canopy", name: "Ask Canopy (Copilot)", note: "Universal docked assistant; answers are access-scoped server-side. Reads every screen's data through read-only tools (lib/copilot/tools*.ts) gated by the SAME Access Rights items as the screens — every item is mapped in lib/copilot/coverage.ts (tested). No new access: a person only gets what their grants already allow." },
    { id: "uniforms", name: "Uniform Guidelines", note: "Universal: the approved customer-facing uniform standard per field role (/uniforms). A viewer's own role is called out; referenced from onboarding." } ] },
];

export const ALL_ITEMS: AccessItem[] = MODULES.flatMap((m) => m.items);
export const ITEM_IDS: string[] = ALL_ITEMS.map((i) => i.id);
const VE_IDS = new Set(ALL_ITEMS.filter((i) => i.ve).map((i) => i.id));
export const isVeItem = (id: string): boolean => VE_IDS.has(id);

/** A level with access to everything (ve items at "edit"), minus any exceptions. */
function allAccess(except: string[] = []): Grants {
  const g: Grants = {};
  for (const i of ALL_ITEMS) {
    if (except.includes(i.id)) continue;
    g[i.id] = i.ve ? "edit" : true;
  }
  return g;
}

const SELF_BASIC: Grants = { me: true, "me-profile": true, "me-hr": true, "me-training": true, "me-pto": true, account: true, bulletin: true, inbox: true, help: true, groundwork: true, "org-chart": true, "ask-canopy": true, uniforms: true };

/** Each level's access AS IT IS TODAY — the pre-checked state on the admin screen. */
export const DEFAULT_GRANTS: Record<string, Grants> = {
  super_admin: allAccess(),
  // Data Connections and Copilot Insights (like Access Rights) are super-admin-only
  // surfaces; exclude them from the team-scoped admin's otherwise-full reach. The
  // pages self-guard with canManageAccessRights (Chris, Julie, April). Catalog
  // editing (products, stock-import, confirm/Catalog Review, product-requests) is
  // ALSO super-admin-only now — excluded here and self-guarded with isSuperAdmin.
  admin: allAccess(["access-rights", "connections", "copilot-insights", "product-requests", "products", "stock-import", "confirm", "scan-intel", "inventory-data-review", "expenses", "sl-seller-match", "tech-review-comp", "reviews"]),
  // Bulletin posting stays as it was for Field Ops (role-based floor only).
  field_ops: allAccess(["connections", "copilot-insights", "product-requests", "products", "stock-import", "confirm", "scan-intel", "inventory-data-review", "sl-seller-match", "tech-review-comp", "reviews", "bulletin-post"]),
  manager: {
    "my-branch": true, team: "edit", inspections: true, warehouse: "edit", qc: "edit", "branch-hub": true,
    scorecard: "edit", "tech-reviews": "edit", "branch-training": true, "branch-pto": true, "branch-command": "edit", "routing-approval": "edit", checklists: "edit", sops: "edit",
    dashboard: true, "check-in": true, "check-out": true, stock: true, "stock-count": true, history: true, reconcile: true, reports: true, "photo-catalog": true, "product-profile": true,
    fleet: true, "fleet-detail": true, "fleet-inspect": true, "fleet-assign": true, "fleet-fuel": true, "fleet-retired": true,
    management: "view", cancellations: "view", scorecards: "view", audits: "view", people: "view", "sales-team": "view", "sales-other": true, weather: true, ...SELF_BASIC,
  },
  senior: {
    board: "view", management: "view", executive: "view", benchmarking: true, insights: true, "sales-attrition": "view", compliance: "view", "system-map": true,
    "checklist-oversight": true, "branch-command-oversight": true, "routing-oversight": true, scorecards: "view", "tech-reviews": "view", audits: "view", insurance: "view", documents: "view", "field-ops": true,
    "sop-library": "edit", sops: "view", weather: true,
    people: "view", org: true, ...SELF_BASIC,
  },
  hr: {
    "hr-home": true, people: "edit", "people-profile": "edit", "pto-calendar": true, callouts: true, "tech-reviews": "view", hiring: true,
    candidates: true, "hiring-templates": true, prehires: true, former: true, org: true, "handbook-acks": true,
    // Catalog Review ("confirm") was removed from HR — catalog editing is now
    // super-admin-only.
    "training-assign": true, "training-record": "edit", "training-reports": true, certifications: "view",
    // Insurance folded into the Compliance center as a tab (nav/IA refactor P2).
    // HR keeps insurance access; `compliance: "view"` lets the (app) layout admit HR
    // to `/management/compliance` so the Insurance tab resolves — the page still
    // role-gates the senior-leadership Command Center tab (canViewCompliance), so HR
    // sees ONLY the Insurance tab, not the compliance board.
    insurance: "view", compliance: "view", documents: "view", ...SELF_BASIC,
  },
  // Admin-level reach for the sales domain (COO decision, Oct 2026): the Sales
  // Director oversees the sales team AND sees company + branch performance
  // metrics, plus the service advisors' profiles/logs (roster scoped to advisors
  // in `visibleEmployeeIds`; they still report to branch managers in the org
  // chart, who own day-to-day call-out/write-up/accident logging).
  sales_director: {
    "sales-team": "edit", "sales-other": true, "sales-agenda": "edit", "sales-my-team": true, "sales-attrition": "view", management: "view",
    people: "view", "people-profile": "edit", weather: true, ...SELF_BASIC,
  },
  // COO 2026-11-21: advisors also VIEW the Sales Team hub (whole team, all branches;
  // no coaching queue, no other advisors' goal sheets) and the Cancellation Center
  // (pinned to their own branch, like branch managers).
  service_advisor: { "me-sales": "edit", "sales-team": "view", cancellations: "view", weather: true, ...SELF_BASIC },
  board: { board: "view", management: "view", executive: "view", benchmarking: true, "sales-attrition": "view", compliance: "view", bulletin: true, account: true, groundwork: true, "org-chart": true, "ask-canopy": true },
  employee: { ...SELF_BASIC },
};

/** True if these grants allow at least viewing the item. */
export function hasAccess(grants: Grants, itemId: string): boolean {
  return !!grants[itemId];
}
/** True if these grants allow editing (for a view/edit item). Non-ve items: access == edit. */
export function hasEdit(grants: Grants, itemId: string): boolean {
  const v = grants[itemId];
  if (!v) return false;
  return isVeItem(itemId) ? v === "edit" : true;
}

/** Normalize an unknown stored object into a clean Grants map over known items. */
export function sanitizeGrants(raw: unknown): Grants {
  const out: Grants = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ITEM_IDS.includes(k)) continue;
    if (v === true) out[k] = true;
    else if (v === false) out[k] = false;
    else if (v === "view" || v === "edit") out[k] = v;
  }
  return out;
}
