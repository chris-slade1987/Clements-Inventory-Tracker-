import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AppShell from "@/components/AppShell";
import { requireUser, isBoardObserver, isServiceAdvisor, isFieldOpsDirector, homePath, passwordChangeOverdue, PASSWORD_GRACE_MS, PASSWORD_POLICY_ENFORCED } from "@/lib/auth";
import { unreadCount } from "@/lib/threads";
import { isActiveInterviewer } from "@/lib/ats";
import { canManageAccessRights, effectiveGrantsForUser } from "@/lib/access";
import { matchPathToItem } from "@/lib/access-paths";
import { isDemoMode } from "@/lib/demo";
import DemoModeBanner from "@/components/DemoModeBanner";
import { ensureMbrLoaded } from "@/lib/mbr-ensure";
import { ensureUserWarehouses } from "@/lib/inventory-scope";
import { ensureWeatherLoaded } from "@/lib/weather-ensure";
import { ensureProductionSeed } from "@/lib/seed-production";
import { ensureOrlandoQ4AuditDraft } from "@/lib/audit-seed";
import { ensureApprovedCatalog } from "@/lib/approved-catalog-ensure";
import { ensureOnHandBaseline } from "@/lib/onhand-baseline";
import { ensureReceiptsLoaded } from "@/lib/receipts-ensure";
import { ensureCatalogCleanup } from "@/lib/catalog-cleanup";
import { ensurePackUnits } from "@/lib/pack-units-ensure";
import { ensureFleetMaster } from "@/lib/fleet-master-ensure";
import { ensureHolidayCloseTimes } from "@/lib/holiday-hours-ensure";
import { ensureStaleRegistrationNudgesCleared } from "@/lib/registration-nudge-sweep";
import { ensureRoutingAppointments } from "@/lib/routing-appointments-ensure";
import { ensureRoutingSchedules } from "@/lib/routing-schedule-ensure";
import { ensureGraceInspectionsRefiled, ensureInspectionTechnicianNames } from "@/lib/inspection-grace";
import { ensureNovemberRoutingCredits } from "@/lib/routing-credit-ensure";
import { ensureInspectionsRescored, ensureAdvisorInspectionsRescored } from "@/lib/inspection-rescore";
import { ensureTechnicianRoster } from "@/lib/technician-roster-ensure";
import { ensureExpensesSeed } from "@/lib/expenses-seed-ensure";

// Layout for all authenticated app screens. Redirects to /login when there is
// no valid manager session, and provides the persistent nav shell.
export default async function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();

  // Make sure every committed monthly board report (and all its branch-scoped rows)
  // is present in the live DB — the build-time seed doesn't reliably reach production.
  // Hoisted here so EVERY data surface benefits, including the Branch KPIs/scorecards
  // and branch-locked managers who can't reach the exec/board dashboards. Idempotent,
  // non-fatal, cheap fast-path once the newest month is complete.
  await ensureMbrLoaded();

  // Set each active login's home warehouse from their branch when unset, so every
  // branch-scoped screen defaults to the user's own branch (managers + technicians)
  // rather than the first warehouse alphabetically. Idempotent, non-fatal.
  await ensureUserWarehouses();

  // Seed the four branch weather forecast points if missing (add-only, non-fatal).
  await ensureWeatherLoaded();

  // Carry the October route-completion month (Branch Command) into a fresh production
  // DB so it shows without a manual re-upload. Idempotent (skips once present), non-fatal.
  await ensureProductionSeed();

  // Load Graham's paper Q4 2026 Orlando branch audit as an editable draft so he
  // can open, sign, and route it to the branch manager. Idempotent, non-fatal.
  await ensureOrlandoQ4AuditDraft();

  // Reconcile the CEO's approved product catalog into the live DB FIRST — the
  // on-hand baseline can only attach stock to products that exist, and the
  // build-time seed doesn't reliably reach prod. Idempotent, revisioned, non-fatal.
  await ensureApprovedCatalog();

  // Apply the 2026-10-30 go-live physical-count on-hand baseline (the real
  // starting point for route/technician inventory tracking). Full reset to the
  // count sheet; idempotent (Setting marker), self-retries until the catalog +
  // warehouses exist, non-fatal.
  await ensureOnHandBaseline();

  // Post distributor receipts reported since the 10/30 count (PestPac transfer
  // exports committed under prisma/data/receipts/) as confirmed invoices + check_in
  // movements. Runtime because production only accepts runtime writes. Runs AFTER
  // the baseline so it adds on top of the verified count. Idempotent, non-fatal.
  await ensureReceiptsLoaded();

  // One-time approved-catalog cleanup (COO 2026-11-10): merge SiteOne-named twins
  // into their catalog product, rename catalog products to their full descriptions,
  // and take everything not on the catalog back off it (undoing the 11/5 bulk
  // approval). Runs AFTER the baseline + receipts so they land on the kept rows.
  // Never changes on-hand; once (Setting marker); non-fatal. lib/catalog-cleanup.ts
  await ensureCatalogCleanup();
  // Pack-sold products (gel-bait 4-packs, 5-pk spikes) are stocked/issued as single
  // units — one-time on-hand conversion, value unchanged (COO 2026-11-18). See
  // lib/pack-units.ts / lib/pack-units-ensure.ts. Non-fatal.
  await ensurePackUnits();

  // Force-sync the Fleet registry from the reconciled master sheet (fixes the fields
  // a bad in-app upload scrambled, and adds units 43–48). Revisioned, once, non-fatal.
  await ensureFleetMaster();

  // Resolve stale "Registration expiring/expired" Inbox notices left over from the
  // pre-reconciliation (wrong) registration dates. Idempotent, once, non-fatal.
  await ensureStaleRegistrationNudgesCleared();

  // Correct the Thanksgiving/Christmas early-release close times (1 PM -> 3 PM) on the
  // Company Calendar. Idempotent, date-scoped (leaves Labor Day's real 1 PM), non-fatal.
  await ensureHolidayCloseTimes();

  // Load the committed PestPac Appointment List as the per-day timed route schedule
  // (Routes view): times shown, floated appointments sorted to the end of each day.
  // Idempotent (revisioned Setting marker), self-retries, non-fatal.
  await ensureRoutingAppointments();
  // Next month's Technician Schedule Report (Routes review + sign-off), committed by
  // the COO — December 2026. Revisioned; never overwrites a portal upload. Non-fatal.
  await ensureRoutingSchedules();

  // Re-file any vehicle inspections completed in early November back to October
  // while the October-2026 grace window is open, so spare-truck / catch-up
  // inspections count toward October instead of reading as "pending." Idempotent
  // (skips vehicles that already have an October record), self-expires after the
  // window, non-fatal. See lib/inspection-grace.ts.
  await ensureGraceInspectionsRefiled();
  // File every inspection under the technician's full company-profile name (one
  // person, one row in the grades). Idempotent, non-fatal. See lib/inspection-grace.ts.
  await ensureInspectionTechnicianNames();
  // COO directive: credit Orlando (Ted) + Naples (Corey) with their November 2026
  // routing sign-off — work done, revisions pending at routing. Once, non-fatal.
  await ensureNovemberRoutingCredits();

  // Re-score stored vehicle inspections under the Nov-2026 rule (Meets and Exceeds
  // both earn full Section A points; only Below is penalized) so October's grades
  // feed the rolling technician averages correctly. Recomputes from the stored
  // ratings/checks; idempotent (Setting marker), once, non-fatal.
  // See lib/inspection-rescore.ts.
  await ensureInspectionsRescored();
  // Service-advisor vehicles: re-grade filed inspections without the technician-only
  // items (toolbox, truck bed, PPE, pesticides, signage, sprayers) — COO 2026-11-11.
  // Self-heal (throttled, writes only wrong rows), non-fatal, no emails. See lib/inspection-rescore.ts.
  await ensureAdvisorInspectionsRescored();

  // Put every PestPac route-number holder (phone list + active profiles) on the
  // Check-Out technician roster at their branch warehouse — COO 2026-11-13: Brian
  // Lasneski (28, Vero) was missing for Jason. Fills/reactivates only (never deletes,
  // renames or moves), skips terminated employees; once (Setting marker), non-fatal.
  // See lib/technician-roster-ensure.ts.
  await ensureTechnicianRoster();
  // Command Center → Expenses: November 2026 QuickBooks + Paychex the COO handed over
  // in chat (payroll as branch totals only). Revisioned; never overwrites a portal
  // upload; non-fatal. See lib/expenses-seed-ensure.ts.
  await ensureExpensesSeed();

  // Forced default-password change. The pathname arrives as a request header set
  // by proxy.ts (the layout can't otherwise see the URL). Once a user who is still
  // on the shared default password is past their 72h grace window, every app page
  // is redirected to /account until they set their own password — EXCEPT /account
  // itself, so there is never a redirect loop and they can always reach the form.
  // The whole forced-change policy is gated OFF until PASSWORD_POLICY_ENFORCED=1
  // (no email provider yet). While off, everyone just uses the shared default and
  // is never redirected or nagged.
  const path = (await headers()).get("x-pathname") ?? "";
  const onAccount = path === "/account" || path.startsWith("/account/");
  if (PASSWORD_POLICY_ENFORCED && passwordChangeOverdue(user) && !onAccount) {
    redirect("/account");
  }
  // Before the deadline: a gentle reminder banner (never blocks).
  const passwordDueInMs =
    PASSWORD_POLICY_ENFORCED && user.mustChangePassword && user.firstLoginAt
      ? user.firstLoginAt.getTime() + PASSWORD_GRACE_MS - Date.now()
      : null;
  const passwordReminderHours =
    passwordDueInMs !== null && passwordDueInMs > 0 ? Math.ceil(passwordDueInMs / 3_600_000) : null;

  // Board observers never see Fleet, so skip the (branch-scoped) GPS badge for them.
  const [unread, isInterviewer, demoMode, grants] = await Promise.all([
    unreadCount(user.id).catch(() => 0),
    isActiveInterviewer(user.id).catch(() => false),
    isDemoMode().catch(() => false),
    effectiveGrantsForUser(user).catch(() => ({})),
  ]);

  // Access Rights enforcement. Admins (super admin, team-scoped admin, the
  // field-ops director) are never gated. For everyone else, if the page maps to a
  // catalog item their effective grants don't include, send them to a page they
  // can reach. Unmapped paths are never blocked; the target is loop-safe (falls
  // back to /account, which every level can open). Existing per-page guards stay
  // in place underneath this.
  const grantedKeys = Object.keys(grants).filter((k) => (grants as Record<string, unknown>)[k]);
  if (user.role !== "admin" && path) {
    const item = matchPathToItem(path);
    if (item && !(grants as Record<string, unknown>)[item]) {
      let target = homePath(user);
      const targetItem = matchPathToItem(target);
      if (targetItem && !(grants as Record<string, unknown>)[targetItem]) target = "/account";
      // Carry a flash so the shell can explain the redirect instead of silently
      // dropping the user on a different page (AppShell reads ?denied client-side
      // and strips it). The target is a clean path, so just append the param.
      if (path !== target) redirect(`${target}?denied=${encodeURIComponent(item)}`);
    }
  }
  return (
    <AppShell
      managerName={user.name}
      isAdmin={user.role === "admin"}
      isEmployee={user.role === "employee"}
      isSeniorLeadership={user.seniorLeadership}
      isHrAccess={user.hrAccess}
      isInterviewer={isInterviewer}
      isBoardObserver={isBoardObserver(user)}
      isSalesDirector={user.accessLevel === "sales_director" && user.role !== "admin"}
      isServiceAdvisor={isServiceAdvisor(user)}
      isFieldOpsDirector={isFieldOpsDirector(user)}
      canManageAccessRights={canManageAccessRights(user)}
      grantedKeys={grantedKeys}
      unread={unread}
      branch={user.branch}
    >
      {demoMode ? <DemoModeBanner isAdmin={user.role === "admin"} /> : null}
      {passwordReminderHours !== null && !onAccount ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-medium">
            You&apos;re using the default password. Please set your own
            {passwordReminderHours <= 72 ? ` — due in ${passwordReminderHours}h` : ""}.
          </span>
          <a href="/account" className="font-semibold underline underline-offset-2">
            Set password
          </a>
        </div>
      ) : null}
      {children}
    </AppShell>
  );
}
