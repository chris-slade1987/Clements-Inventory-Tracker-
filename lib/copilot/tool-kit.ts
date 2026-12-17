import "server-only";
import { branchLocked, canViewExec, isSuperAdmin, type SessionUser } from "@/lib/auth";
import { effectiveGrantsForUser } from "@/lib/access";
import { hasAccess, type Grants } from "@/lib/access-catalog";
import { BRANCHES } from "@/lib/management";

// Shared building blocks for Canopy Copilot tools (lib/copilot/tools*.ts).
//
// RULES FOR EVERY TOOL (COO 2026-12-17: "connect it to everything within Canopy …
// the entire point is that we use the AI layer to provide us with guidance, insight
// and patterns"):
//   • Read-only. Re-check the caller's real access on the server with `gate()` using
//     the SAME Access Rights item(s) as the screen the data comes from, and branch-lock
//     with `scopeBranch()` exactly as that screen does. The model is never trusted.
//   • Reuse the screen's own lib functions so Canopy and the screen always agree.
//   • Return INSIGHT-READY data, not just a number: the comparison the screen shows
//     (vs budget / target / pace), the prior period, the other branches where the caller
//     may see them, and a short trend — so Canopy can spot patterns and advise.
//   • Respect every privacy rule of the screen: no individual pay on grouped views,
//     reviews only to their audience (lib/review-access), roster-level people data.
//   • Every Access Rights item must be covered in lib/copilot/coverage.ts (tested).

export type ToolContext = {
  user: SessionUser;
  grants: Grants;
  /** True super admin (Chris / Julie / April, isSuperAdmin) — may see everything. */
  superadmin: boolean;
  /** May view company-wide / cross-branch data (admin, senior leadership, board). */
  canExec: boolean;
  /** True when this principal is NOT pinned to a single branch. */
  allBranches: boolean;
  /** The principal's home branch (the lock target for branch-scoped data). */
  branch: string | null;
};

/** Resolve the caller's real scope ONCE. Mirrors the access model used across the portal. */
export async function resolveToolContext(user: SessionUser): Promise<ToolContext> {
  const grants = await effectiveGrantsForUser(user);
  // TRUE super admins only (Chris, Julie, April). canManageAccessRights also admits
  // senior leadership + HR, which would let gate() wave them past super-admin-only
  // screens (Expenses, pay, quarterly reviews). Their grants still apply as normal.
  const superadmin = isSuperAdmin(user);
  const canExec = canViewExec(user);
  const locked = branchLocked(user);
  return { user, grants, superadmin, canExec, allBranches: !locked || canExec, branch: user.branch };
}

export type AnthropicToolSchema = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

export type CopilotTool = {
  schema: AnthropicToolSchema;
  handler: (input: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

export const BRANCH_KEYS = new Set<string>(BRANCHES.map((b) => b.key));

export const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
export const numIn = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
export const round = (n: number | null | undefined, d = 0): number | null => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

/** Resolve which branch a data tool should act on, ENFORCING branch-lock: a
 *  branch-locked principal is always forced to their own branch. Returns null when an
 *  all-branch principal asked for all/company (and companyOk). */
export function scopeBranch(ctx: ToolContext, requested?: string | null, opts: { companyOk?: boolean } = {}): { branch: string | null; forced: boolean } {
  if (!ctx.allBranches) return { branch: ctx.branch, forced: true };
  const req = typeof requested === "string" ? requested.trim().toLowerCase() : "";
  if (req && BRANCH_KEYS.has(req)) return { branch: req, forced: false };
  if (req === "company" && opts.companyOk) return { branch: null, forced: false };
  if (opts.companyOk) return { branch: null, forced: false };
  return { branch: ctx.branch, forced: false };
}

/** Access gate: the caller must hold at least one of these Access Rights items (super
 *  admins always pass). Returns an error object to return from the handler, or null. */
export function gate(ctx: ToolContext, ...itemIds: string[]): { error: string } | null {
  if (ctx.superadmin) return null;
  if (itemIds.some((id) => hasAccess(ctx.grants, id))) return null;
  return { error: "You don't have access to this information in Canopy (Access Rights). Ask a super admin if you need it." };
}

/** Standard branch parameter schema for tools. */
export const BRANCH_PARAM = { type: "string", description: "Branch key: vero | stuart | orlando | naples, or 'company' for all branches where allowed. Branch-locked managers are always scoped to their own branch." };
