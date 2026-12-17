// Linking a review (payroll name) to an employee profile (pure, testable).

// Payroll names vs profile names (COO 2026-12-07: "Steven Liberti" is "Steve Liberti" in
// People). Requires the LAST name to match: the first name may be a common nickname,
// else the last name must be unique in the branch (or the company).
const NICKNAMES: Record<string, string[]> = {
  steven: ["steve"], steve: ["steven", "stephen"], michael: ["mike"], mike: ["michael"], matthew: ["matt"], matt: ["matthew"],
  augustus: ["gus"], gus: ["augustus"], john: ["johnny", "jack"], robert: ["rob", "bob", "bobby"], rob: ["robert"], samuel: ["sam"], sam: ["samuel"],
  christian: ["chris"], christopher: ["chris"], joshua: ["josh"], josh: ["joshua"], charles: ["charlie", "chuck", "rusty"], david: ["dave"],
  jacob: ["jake"], edward: ["ed", "eddie"], renzo: [], olivia: ["liv"], thomas: ["tom"], william: ["will", "bill"], james: ["jim", "jimmy"],
};
const normName = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\b(jr|sr|ii|iii)\b/g, " ").replace(/\s+/g, " ").trim();
export function matchTechByLastName(name: string, branch: string | null, emps: { id: string; name: string; nickname: string | null; branch: string | null }[]): string | null {
  const parts = normName(name).split(" ");
  if (parts.length < 2) return null;
  const first = parts[0], last = parts[parts.length - 1];
  const lastOf = (s: string | null) => { const p = normName(s).split(" "); return p.length > 1 ? p[p.length - 1] : ""; };
  const firstOf = (s: string | null) => normName(s).split(" ")[0] ?? "";
  const sameLast = emps.filter((e) => lastOf(e.name) === last || lastOf(e.nickname) === last);
  const nick = new Set([first, ...(NICKNAMES[first] ?? [])]);
  const byNick = sameLast.filter((e) => nick.has(firstOf(e.name)) || nick.has(firstOf(e.nickname)) || (NICKNAMES[firstOf(e.name)] ?? []).includes(first));
  if (byNick.length === 1) return byNick[0].id;
  const inBranch = sameLast.filter((e) => e.branch === branch);
  if (inBranch.length === 1) return inBranch[0].id;
  return sameLast.length === 1 ? sameLast[0].id : null;
}

// Linking a review to the RIGHT profile (COO 2026-12-17: Matt Potter missing from
// Jason Colontrelle's review list). A review reaches its conducting supervisor only
// through the profile it's linked to, so a missing or wrong link hides it from the
// supervisor (or, worse, shows it to the wrong person). Rules, in order:
//   1. the exact name / nickname — the review's payroll name, or the phone-list name
//      for the same route # at the same branch (e.g. "Matthew Potter" → "Matt Potter");
//   2. the same route # at the same branch on the profile;
//   3. same last name with a compatible first name (matchTechByLastName).
// Every candidate must share the review's last name — never a first name alone
// ("Brian Lasneski" must not land on "Brian Krause"). When two profiles fit (a
// duplicate profile), the one on the org chart (has a supervisor) wins; still tied → no link.
export type LinkEmployee = { id: string; name: string; nickname: string | null; branch: string | null; routeNumber: string | null; hasSupervisor: boolean };
export type PhoneRow = { name: string; techNumber: string | null; branch: string };
const strip0 = (s: string | null | undefined) => (s ?? "").trim().replace(/^0+/, "");
const lastName = (s: string | null | undefined) => { const p = normName(s).split(" ").filter(Boolean); return p.length > 1 ? p[p.length - 1] : ""; };

function pickOne(list: LinkEmployee[], branch: string | null): string | null {
  const uniq = [...new Map(list.map((e) => [e.id, e])).values()];
  if (uniq.length <= 1) return uniq[0]?.id ?? null;
  for (const narrowed of [uniq.filter((e) => e.hasSupervisor), uniq.filter((e) => e.branch === branch), uniq.filter((e) => e.hasSupervisor && e.branch === branch)]) {
    if (narrowed.length === 1) return narrowed[0].id;
  }
  return null;
}

export function reviewNames(t: { technician: string; route: string; branch: string | null }, phone: PhoneRow[]): string[] {
  const last = lastName(t.technician);
  const fromPhone = phone
    .filter((p) => p.branch === t.branch && p.techNumber && strip0(p.techNumber) === strip0(t.route) && lastName(p.name) === last)
    .map((p) => p.name);
  return [...new Set([t.technician, ...fromPhone])];
}

export function pickReviewEmployee(t: { technician: string; route: string; branch: string | null }, phone: PhoneRow[], emps: LinkEmployee[]): string | null {
  const names = reviewNames(t, phone);
  const last = lastName(t.technician);
  if (!last) return null;
  const pool = emps.filter((e) => lastName(e.name) === last || lastName(e.nickname) === last);
  const exact = pool.filter((e) => names.some((n) => normName(n) === normName(e.name) || (!!e.nickname && normName(n) === normName(e.nickname))));
  const byRoute = pool.filter((e) => e.branch === t.branch && !!e.routeNumber && strip0(e.routeNumber) === strip0(t.route));
  const byLast = names.map((n) => matchTechByLastName(n, t.branch, pool)).filter((x): x is string => !!x).map((id) => pool.find((e) => e.id === id)!);
  for (const tier of [exact, byRoute, byLast]) {
    const id = pickOne(tier, t.branch);
    if (id) return id;
  }
  return null;
}

/** Whether a review's CURRENT link is plausibly the same person (shares the last name). */
export function linkMatchesReview(technician: string, emp: { name: string; nickname: string | null } | null | undefined): boolean {
  if (!emp) return false;
  const last = lastName(technician);
  return !!last && (lastName(emp.name) === last || lastName(emp.nickname) === last);
}
