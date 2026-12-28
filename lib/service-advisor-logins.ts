import type { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "node:crypto";
import { LEVEL_ROLE } from "./access-levels";

// Service-advisor Canopy access (COO 2026-12-28). Michael Hanna (Naples) and Josh Flagg
// (Orlando) get a login at the "Service Advisor" level (accessLevel "sales"), linked to
// their employee profile and at the profile's company email. Run every deploy;
// idempotent. NEVER sets a usable password and never emails anyone: a super admin sends
// the one-time setup link from Users & Access → Sign-ins when they're ready. Never
// downgrades a deliberately higher level. Reports any missing profile or email so the
// COO can be told (stored under the Setting key below and logged).
export const SERVICE_ADVISORS = ["Michael Hanna", "Josh Flagg"];
export const ADVISOR_ROLLOUT_KEY = "service_advisor_logins";
const UPGRADABLE = new Set([null, "", "technician", "csr", "sales"]);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
function unusableHash(): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(randomBytes(32).toString("hex"), salt, 64).toString("hex")}`;
}

export type AdvisorResult = { name: string; status: "ok" | "created" | "updated" | "no_profile" | "no_email" | "email_taken" | "kept_higher_level"; email?: string; detail?: string };

export async function ensureServiceAdvisorLogins(prisma: PrismaClient): Promise<AdvisorResult[]> {
  const out: AdvisorResult[] = [];
  const emps = await prisma.employee.findMany({ where: { status: "active" }, include: { user: true } });
  for (const name of SERVICE_ADVISORS) {
    const emp = emps.find((e) => norm(e.name) === norm(name));
    if (!emp) { out.push({ name, status: "no_profile" }); continue; }
    const linked = emp.user;
    if (linked) {
      if (!UPGRADABLE.has(linked.accessLevel ?? null)) { out.push({ name, status: "kept_higher_level", email: linked.email, detail: linked.accessLevel ?? "" }); continue; }
      const needs = linked.accessLevel !== "sales" || !linked.active || linked.role !== LEVEL_ROLE.sales || (!linked.branch && emp.branch);
      if (needs) await prisma.user.update({ where: { id: linked.id }, data: { accessLevel: "sales", role: LEVEL_ROLE.sales, active: true, ...(!linked.branch && emp.branch ? { branch: emp.branch } : {}) } });
      out.push({ name, status: needs ? "updated" : "ok", email: linked.email });
      continue;
    }
    const email = emp.email?.toLowerCase().trim();
    if (!email) { out.push({ name, status: "no_email" }); continue; }
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.employeeId && existing.employeeId !== emp.id) { out.push({ name, status: "email_taken", email }); continue; }
      if (!UPGRADABLE.has(existing.accessLevel ?? null)) { out.push({ name, status: "kept_higher_level", email, detail: existing.accessLevel ?? "" }); continue; }
      await prisma.user.update({ where: { id: existing.id }, data: { employeeId: emp.id, accessLevel: "sales", role: LEVEL_ROLE.sales, active: true, name: emp.name, ...(!existing.branch && emp.branch ? { branch: emp.branch } : {}) } });
      out.push({ name, status: "updated", email });
      continue;
    }
    await prisma.user.create({
      data: { name: emp.name, email, passwordHash: unusableHash(), role: LEVEL_ROLE.sales, accessLevel: "sales", branch: emp.branch, employeeId: emp.id, mustChangePassword: true },
    });
    out.push({ name, status: "created", email });
  }
  const value = JSON.stringify({ at: new Date().toISOString(), results: out });
  await prisma.setting.upsert({ where: { key: ADVISOR_ROLLOUT_KEY }, update: { value }, create: { key: ADVISOR_ROLLOUT_KEY, value } });
  return out;
}
