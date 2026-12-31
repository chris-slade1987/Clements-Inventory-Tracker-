// Canopy Copilot coverage — which Copilot tool(s) can read the data on each screen.
//
// COO 2026-12-17: "fix copilot so that it is connected to everything within canopy.
// connect it all going forward." Every Access Rights item (lib/access-catalog.ts
// MODULES) MUST appear here: either the tool names that read that screen's data, or
// `{ none: "<why>" }` for a screen with nothing to read (a settings form, a pure entry
// form). lib/copilot/coverage.test.ts fails when an item is missing, when a tool named
// here doesn't exist, or when an entry points at a removed item — so a new page can't
// ship without connecting Canopy to it (see "Copilot tracks the code" in CLAUDE.md).
//
// The agent also uses this map to tell the model which tools match the screen the
// user is on (lib/copilot/system-prompt.ts → describeScreen).
//
// Pure + dependency-free (client-safe, tested).

export type Coverage = readonly string[] | { readonly none: string };

export const COPILOT_COVERAGE: Record<string, Coverage> = {
  // ---- Operations & finance (lib/copilot/tools-operations.ts) ----------------
  "expenses": ["get_expenses"],
  "branch-command": ["get_route_completion"],
  "branch-command-oversight": ["get_route_completion"],
  "cancellations": ["get_cancellations"],
  "sales-attrition": ["get_cancellations"],
  "dashboard": ["get_inventory", "get_product"],
  "check-in": ["get_inventory"],
  "check-out": ["get_inventory"],
  "stock": ["get_inventory", "get_product"],
  "stock-count": ["get_inventory"],
  "history": ["get_inventory"],
  "reconcile": ["get_inventory"],
  "reports": ["get_inventory"],
  "alerts": ["get_inventory"],
  "photo-catalog": ["get_product"],
  "product-profile": ["get_product"],
  "catalog": ["get_product", "get_catalog_admin"],
  "labels": ["get_product"],
  "products": ["get_catalog_admin", "get_product"],
  "stock-import": ["get_catalog_admin"],
  "confirm": ["get_catalog_admin"],
  "product-requests": ["get_catalog_admin"],
  "scan-intel": ["get_catalog_admin"],
  "inventory-data-review": ["get_catalog_admin"],
  "technicians": ["get_inventory"],
  "executive": ["get_executive_financials"],
  "insights": ["get_executive_financials"],
  "upload-mbr": ["get_executive_financials"],
  "management": ["get_branch_kpis", "get_executive_financials"],
  "board": ["get_executive_financials", "get_branch_kpis"],
  // ---- Settings & Admin (lib/copilot/tools-admin.ts) -------------------------
  "access-rights": ["get_portal_admin"],
  "connections": ["get_portal_admin"],
  "copilot-insights": ["get_portal_admin"],
  "users": ["get_portal_admin"],
  "email-log": ["get_portal_admin"],
  "system-map": { none: "Generated from docs/WORKFLOWS.md, which Canopy already reads through its document search" },
  "sys-settings": { none: "Configuration switches only; no operational data to read" },
  // ---- Existing core tools (lib/copilot/tools.ts) -----------------------------
  "routing-approval": ["get_routing", "propose_route_rebalance"],
  "routing-oversight": ["get_routing"],
  "benchmarking": ["get_branch_benchmarking"],
  // ---- People, reviews, training & sales (lib/copilot/tools-people.ts) -------
  "team": ["get_time_off", "find_people", "lookup_employee"],
  "scorecard": ["get_scorecard"],
  "tech-reviews": ["get_tech_reviews"],
  "tech-review-comp": ["get_tech_reviews"],
  "branch-training": ["get_training"],
  "branch-pto": ["get_time_off"],
  "hr-home": ["get_needs_attention", "get_hiring", "get_time_off", "get_handbook_acks", "get_new_hire_reviews"],
  "people": ["lookup_employee", "find_people"],
  "people-profile": ["lookup_employee", "get_new_hire_reviews", "get_training"],
  "pto-calendar": ["get_time_off"],
  "callouts": ["get_time_off"],
  "reviews": ["get_new_hire_reviews"],
  "hiring": ["get_hiring"],
  "candidates": ["get_hiring"],
  "hiring-templates": ["get_hiring"],
  "prehires": ["get_hiring"],
  "former": ["get_hiring"],
  "org": ["find_people"],
  "handbook-acks": ["get_handbook_acks"],
  "training-courses": ["get_training"],
  "training-assign": ["get_training"],
  "training-record": ["get_training"],
  "training-reports": ["get_training"],
  "certifications": ["get_training"],
  "sales-team": ["get_sales"],
  "sales-other": ["get_sales"],
  "sl-seller-match": ["get_sales"],
  "sales-agenda": ["get_sales_agenda"],
  "sales-my-team": ["get_sales_my_team"],
  "scorecards": ["get_scorecard", "get_quarterly_reviews"],
  "scorecards-overview": ["get_quarterly_reviews"],
  "sales-director-review": ["get_quarterly_reviews"],
  "me": ["get_my_portal"],
  "me-profile": ["get_my_portal", "get_handbook_acks"],
  "me-hr": ["get_my_portal"],
  "me-training": ["get_training"],
  "me-sales": ["get_sales", "get_scorecard"],
  "me-pto": ["get_time_off"],
  "me-hiring": ["get_hiring"],
  "inbox": ["get_my_portal"],
  "org-chart": ["find_people"],
  "ask-canopy": { none: "This is Canopy itself (the full-screen assistant)" },
  "account": ["get_my_portal"],
  // ---- Fleet, field & compliance (lib/copilot/tools-field.ts) ----------------
  "fleet": ["get_fleet"],
  "fleet-detail": ["get_fleet"],
  "fleet-inspect": ["get_inspections"],
  "fleet-assign": ["get_fleet"],
  "fleet-fuel": ["get_fleet"],
  "fleet-service": ["get_fleet"],
  "fleet-retired": ["get_fleet"],
  "inspections": ["get_inspections"],
  "warehouse": ["get_inspections", "get_branch_operations"],
  "qc": ["get_inspections", "get_branch_operations"],
  "audits": ["get_audits_compliance", "get_branch_operations"],
  "compliance": ["get_audits_compliance"],
  "insurance": ["get_audits_compliance"],
  "documents": ["get_audits_compliance"],
  "branch-hub": ["get_audits_compliance"],
  "weather": ["get_weather"],
  "weather-settings": ["get_weather"],
  "field-ops": ["get_branch_operations", "get_needs_attention"],
  "checklists": ["get_branch_operations"],
  "checklist-oversight": ["get_branch_operations"],
  "sops": ["get_sops", "get_sop_status"],
  "sop-library": ["get_sops"],
  "groundwork": ["get_my_work", "get_this_month_tasks"],
  "uniforms": ["get_company_board"],
  "bulletin": ["get_company_board"],
  "bulletin-post": ["get_company_board"],
  "help": { none: "Static how-to text for Check-In / Check-Out written into the page; no data behind it" },
  "my-branch": ["get_branch_operations", "get_needs_attention"],
};

/** Tool names that read the data on a catalog item's screen ([] when none). */
export function toolsForItem(itemId: string | null | undefined): string[] {
  if (!itemId) return [];
  const c = COPILOT_COVERAGE[itemId];
  return c && Array.isArray(c) ? [...c] : [];
}
