import type { PrismaClient } from "@prisma/client";

// Sales branch corrections (COO 2026-12-26).
//
// 1. A service advisor's sales count for the advisor's OWN branch — the branch their
//    goal sheet is counted under — so % of goal compares like with like. Before, a
//    SmarterLaunch proposal took the branch of its SmarterLaunch location first, so a
//    Naples advisor's proposal filed under a Stuart location counted for Stuart while
//    his goal counted for Naples, throwing both branches' % of goal off.
// 2. Michael Hanna works in Naples (technician / phone list, prisma/data/tech-numbers.json),
//    but Canopy had him under Stuart. His profile, login branch and sales snapshots are
//    set to Naples.
//
// Idempotent and logged; run on every deploy. Never deletes anything. Only branch
// fields change; no sale, goal or amount is touched.

const KEYS = ["vero", "stuart", "orlando", "naples"] as const;
const LABELS: Record<string, string> = { vero: "vero beach", stuart: "stuart", orlando: "orlando", naples: "naples" };

/** Canonical branch key for a stored branch spelling ("naples", "Naples", "Naples - Branch 4"); null if none. */
export function canonicalBranch(s: string | null | undefined): string | null {
  const t = (s ?? "").trim().toLowerCase();
  if (!t) return null;
  for (const k of KEYS) if (t === k || t.includes(LABELS[k]) || t.startsWith(k)) return k;
  return null;
}

/** Branch a SmarterLaunch lead belongs to: an advisor's own branch first, else location, else the seller's branch. */
export function leadBranch(seller: { isAdvisor: boolean; branch: string | null } | null, locationBranch: string | null): string | null {
  const own = seller ? canonicalBranch(seller.branch) : null;
  if (seller?.isAdvisor && own) return own;
  return locationBranch ?? own ?? null;
}

// Named profile corrections, from the COO's phone list.
const BRANCH_CORRECTIONS: { name: string; branch: string }[] = [{ name: "Michael Hanna", branch: "naples" }];

export async function fixSalesBranches(db: PrismaClient) {
  const log: string[] = [];
  for (const c of BRANCH_CORRECTIONS) {
    const emps = await db.employee.findMany({ where: { name: c.name }, select: { id: true, branch: true, user: { select: { id: true, branch: true } } } });
    if (emps.length !== 1) { log.push(`${c.name}: ${emps.length} profiles found — not changed`); continue; }
    const e = emps[0];
    if (canonicalBranch(e.branch) !== c.branch) {
      await db.employee.update({ where: { id: e.id }, data: { branch: c.branch } });
      log.push(`${c.name}: profile ${e.branch ?? "none"} → ${c.branch}`);
    }
    if (e.user && e.user.branch && canonicalBranch(e.user.branch) !== c.branch) {
      await db.user.update({ where: { id: e.user.id }, data: { branch: c.branch } });
      log.push(`${c.name}: login ${e.user.branch} → ${c.branch}`);
    }
    const where = { advisorEmployeeId: e.id, NOT: { branch: c.branch } };
    const [g, s, f] = await Promise.all([
      db.salesGoalSheet.updateMany({ where, data: { branch: c.branch } }),
      db.salesPeriodStat.updateMany({ where, data: { branch: c.branch } }),
      db.salesFocusItem.updateMany({ where, data: { branch: c.branch } }),
    ]);
    if (g.count + s.count + f.count) log.push(`${c.name}: snapshots → ${c.branch} (goal sheets ${g.count}, stats ${s.count}, focus ${f.count})`);
  }

  // Advisors' SmarterLaunch sales → the advisor's own branch.
  const ids = (await db.salesLead.findMany({ where: { advisorEmployeeId: { not: null }, origin: "smarterlaunch" }, distinct: ["advisorEmployeeId"], select: { advisorEmployeeId: true } }))
    .map((r) => r.advisorEmployeeId as string);
  const people = await db.employee.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, branch: true } });
  for (const p of people) {
    const b = canonicalBranch(p.branch);
    if (!b) continue;
    const r = await db.salesLead.updateMany({
      where: { advisorEmployeeId: p.id, origin: "smarterlaunch", OR: [{ branch: null }, { NOT: { branch: b } }] },
      data: { branch: b },
    });
    if (r.count) log.push(`${p.name}: ${r.count} SmarterLaunch lead(s) → ${b}`);
  }
  return log;
}
