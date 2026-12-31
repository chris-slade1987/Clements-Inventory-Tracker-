import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { refreshAll } from "@/lib/weather/service";

export const runtime = "nodejs";
export const maxDuration = 300; // room for one-time jobs (12/23 inventory reset)

// Secured refresh for every active location + briefing regeneration. Called by the
// hourly Vercel cron (Authorization: Bearer CRON_SECRET) or an admin manually. The
// refresh-on-read path keeps data fresh without this; the cron just guarantees the
// morning briefing and keeps things warm. Dual auth mirrors the other cron routes.
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authed = secret && req.headers.get("authorization") === `Bearer ${secret}`;
  if (!authed) {
    const user = await getSessionUser();
    if (!user || user.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // One-time (marker-guarded): sales team set-password links after a live sign-in
  // self-test (COO 2026-12-29). Cron only; never blocks the weather refresh.
  if (authed) {
    try {
      const { runSalesSigninSendOnce } = await import("@/lib/signin-send-once");
      const r = await runSalesSigninSendOnce(new URL(req.url).origin);
      if (r.ran) console.log("signin-send-once:", JSON.stringify(r.result));
    } catch (e) {
      console.error("signin-send-once failed:", e);
    }
  }
  // One-time (marker-guarded): the approved 12/23/2026 inventory reset (COO 2026-12-30).
  // Checks everything first and posts nothing if any check fails. Cron only.
  if (authed) {
    try {
      const { runInventoryReset1223 } = await import("@/lib/inventory-reset");
      const r = await runInventoryReset1223();
      if (r.ran) console.log("inventory-reset-1223:", r.state?.status, JSON.stringify(r.state?.problems ?? r.state?.verify?.totalsAtCount));
    } catch (e) {
      console.error("inventory-reset-1223 failed:", e);
    }
  }
  // Once a day (first hourly run of each ET day, and right after a deploy): Claude reviews
  // the reorder candidates against real buying/usage history, then low-stock alerts are
  // re-filed so stale ones (equipment, no-use items) close. Lives here for the 300s budget.
  if (authed) {
    try {
      const { runDailyReorderRefresh } = await import("@/lib/reorder-ai");
      const r = await runDailyReorderRefresh();
      if (r) console.log("reorder-refresh:", JSON.stringify(r));
    } catch (e) {
      console.error("reorder-refresh failed:", e);
    }
  }
  const result = await refreshAll();
  return NextResponse.json({ ok: true, ...result });
}

export async function GET(req: Request) { return run(req); }
export async function POST(req: Request) { return run(req); }
