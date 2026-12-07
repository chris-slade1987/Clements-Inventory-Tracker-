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
