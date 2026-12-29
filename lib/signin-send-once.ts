import "server-only";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { emailConfigured } from "@/lib/email";
import { issuePasswordLink, sendPasswordLink, unusablePasswordHash, logLoginEvent } from "@/lib/passwords";

// One-time: email the sales team their Canopy set-password links (COO 2026-12-29), on
// Chris's behalf as super admin, ONLY after a live self-test of the sign-in flow passes.
// Runs from the hourly cron (production server context); a Setting marker makes it run
// once, pass or fail — on failure nothing is sent and the reason is recorded, never
// retried. Results show on Users & Access (Service advisor rollout box) and in LoginEvent.
export const SEND_ONCE_KEY = "signin_links_sales_2026_12_29";
const OWNER_EMAIL = "c.slade@clementspestcontrol.com";
const HOWARD_EMAIL = "hcohn@clementspestcontrol.com";
const TEST_EMAIL = "signin-selftest@clementspestcontrol.invalid";

type Step = { step: string; ok: boolean; detail?: string };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

async function findPerson(name: string, email?: string) {
  if (email) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) return u;
  }
  const emps = await prisma.employee.findMany({ where: { status: "active" }, include: { user: true } });
  return emps.find((e) => norm(e.name) === norm(name))?.user ?? null;
}

/** The live sign-in test: a throwaway login gets a link; the real pages open it, set a
 *  password and sign in over HTTP; then the throwaway login is deleted. */
export async function selfTest(origin: string, steps: Step[]): Promise<boolean> {
  const pw = `Selftest-${randomBytes(9).toString("base64url")}`;
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  const t = await prisma.user.create({ data: { name: "Canopy sign-in self-test", email: TEST_EMAIL, passwordHash: unusablePasswordHash(), role: "employee", accessLevel: "sales", active: true, mustChangePassword: true } });
  try {
    const { url } = await issuePasswordLink(t.id, "setup", null, origin);
    const token = new URL(url).searchParams.get("token") ?? "";
    const page = await fetch(url, { cache: "no-store" });
    const html = await page.text();
    steps.push({ step: "set-password page opens the link", ok: page.ok && html.includes(TEST_EMAIL), detail: `HTTP ${page.status}` });
    const weak = await fetch(`${origin}/api/auth/set-password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password: "short" }) });
    steps.push({ step: "too-short password refused", ok: weak.status === 400, detail: `HTTP ${weak.status}` });
    const set = await fetch(`${origin}/api/auth/set-password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password: pw }) });
    steps.push({ step: "password set from the link (signed in)", ok: set.ok && !!set.headers.get("set-cookie"), detail: `HTTP ${set.status}` });
    const reuse = await fetch(`${origin}/api/auth/set-password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password: pw + "x" }) });
    steps.push({ step: "used link refused", ok: reuse.status === 400, detail: `HTTP ${reuse.status}` });
    const login = await fetch(`${origin}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: TEST_EMAIL, password: pw }) });
    const lj = (await login.json().catch(() => ({}))) as { redirect?: string };
    steps.push({ step: "sign in with the new password", ok: login.ok && lj.redirect === "/me/sales", detail: `HTTP ${login.status} → ${lj.redirect ?? "?"}` });
    const bad = await fetch(`${origin}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: TEST_EMAIL, password: "clements123" }) });
    steps.push({ step: "old shared password refused", ok: bad.status === 401, detail: `HTTP ${bad.status}` });
  } catch (e) {
    steps.push({ step: "self-test ran", ok: false, detail: (e as Error).message.slice(0, 200) });
  } finally {
    // Remove the throwaway login; if anything blocks the delete, at least switch it off.
    await prisma.user.deleteMany({ where: { email: TEST_EMAIL } }).catch(() =>
      prisma.user.updateMany({ where: { email: TEST_EMAIL }, data: { active: false, passwordHash: unusablePasswordHash() } }).catch(() => {}));
  }
  return steps.every((s) => s.ok);
}

export const SEND_FOLLOWUP_KEY = "signin_links_sales_2026_12_29_followup";
const SENT_SINCE = new Date("2026-12-29T00:00:00Z");

/** The 8:00 PM ET run (first) — all three, once. */
export async function runSalesSigninSendOnce(reqOrigin: string): Promise<{ ran: boolean; result?: unknown }> {
  const first = await runSend(SEND_ONCE_KEY, reqOrigin, false);
  if (first.ran) return first;
  // Follow-up (COO 2026-12-29): once the first run has finished, send to whoever has
  // not yet had a link emailed successfully (by that run or by hand) — never twice.
  return runSend(SEND_FOLLOWUP_KEY, reqOrigin, true);
}

async function runSend(key: string, reqOrigin: string, followup: boolean): Promise<{ ran: boolean; result?: unknown }> {
  if (await prisma.setting.findUnique({ where: { key } })) return { ran: false };
  if (followup) {
    const firstRow = await prisma.setting.findUnique({ where: { key: SEND_ONCE_KEY } });
    if (!firstRow) return { ran: false };
    try {
      const f = JSON.parse(firstRow.value) as { status?: string; at?: string };
      // Still running (and not stale) → wait for it.
      if (f.status === "running" && Date.now() - new Date(f.at ?? 0).getTime() < 30 * 60_000) return { ran: false };
    } catch { /* unreadable → treat as finished */ }
  }
  // Claim the marker first so overlapping cron runs can't both send.
  try { await prisma.setting.create({ data: { key, value: JSON.stringify({ status: "running", at: new Date().toISOString() }) } }); } catch { return { ran: false }; }

  const steps: Step[] = [];
  const sent: { name: string; email: string; purpose: string; status: string; at: string }[] = [];
  const skipped: string[] = [];
  let status = "failed";
  try {
    const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "";
    const origin = (appUrl() || prod || reqOrigin).replace(/\/$/, "");
    const howard = await findPerson("Howard Cohn", HOWARD_EMAIL);
    const michael = await findPerson("Michael Hanna");
    const josh = await findPerson("Josh Flagg");
    let people = [
      { name: "Howard Cohn", u: howard, purpose: "reset" as const, levelOk: (l: string | null, e: string) => l === "sales_director" || e === HOWARD_EMAIL },
      { name: "Michael Hanna", u: michael, purpose: "setup" as const, levelOk: (l: string | null) => l === "sales" },
      { name: "Josh Flagg", u: josh, purpose: "setup" as const, levelOk: (l: string | null) => l === "sales" },
    ];
    if (followup) {
      // Anyone already emailed a link successfully since the 8 PM run window is left out.
      const done = await prisma.loginEvent.findMany({ where: { action: { in: ["setup_link_sent", "reset_link_sent"] }, detail: "email sent", createdAt: { gte: SENT_SINCE } }, select: { userId: true } });
      const doneIds = new Set(done.map((d) => d.userId));
      skipped.push(...people.filter((p) => p.u && doneIds.has(p.u.id)).map((p) => p.name));
      people = people.filter((p) => !(p.u && doneIds.has(p.u.id)));
    }
    if (people.length === 0) {
      status = "already_sent";
    } else {
      steps.push({ step: "public https address", ok: /^https:\/\//.test(origin) && !/localhost/.test(origin), detail: origin });
      steps.push({ step: "email provider configured", ok: emailConfigured() });
      steps.push({ step: "no test redirect on email", ok: !process.env.EMAIL_TEST_REDIRECT?.trim() });
      const owner = await prisma.user.findUnique({ where: { email: OWNER_EMAIL } });
      steps.push({ step: "sender (Chris) is an active super admin", ok: !!owner?.active && owner.role === "admin" });
      for (const p of people) {
        steps.push({ step: `${p.name}: active login with company email and the right level`, ok: !!p.u?.active && /@clementspestcontrol\.com$/i.test(p.u.email) && p.levelOk(p.u.accessLevel, p.u.email.toLowerCase()), detail: p.u ? `${p.u.email} · level ${p.u.accessLevel ?? "none"}${p.u.active ? "" : " · INACTIVE"}` : "no login found" });
      }
      const preOk = steps.every((s) => s.ok);
      const testOk = preOk ? await selfTest(origin, steps) : false;
      if (preOk && testOk) {
        for (const p of people) {
          const r = await sendPasswordLink(p.u!.id, p.purpose, { id: owner!.id, name: owner!.name }, origin);
          sent.push({ name: p.name, email: r.email, purpose: p.purpose, status: r.status, at: new Date().toISOString() });
        }
        status = sent.every((s) => s.status === "sent") ? "sent" : "partly_sent";
      }
    }
  } catch (e) {
    steps.push({ step: "job ran", ok: false, detail: (e as Error).message.slice(0, 200) });
  }
  const result = { status, at: new Date().toISOString(), followup, skipped, steps, sent };
  await prisma.setting.update({ where: { key }, data: { value: JSON.stringify(result) } });
  await logLoginEvent({ actor: null, action: status === "sent" ? "sales_links_sent" : status === "already_sent" ? "sales_links_already_sent" : "sales_links_not_sent", detail: status === "sent" || status === "partly_sent" ? sent.map((s) => `${s.name}: ${s.status}`).join(", ") : status === "already_sent" ? "nothing left to send" : steps.filter((s) => !s.ok).map((s) => s.step).join("; ").slice(0, 300) });
  return { ran: true, result };
}
