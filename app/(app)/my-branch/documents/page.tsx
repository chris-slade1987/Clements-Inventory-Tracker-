import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { requireUser, scopedBranch, branchLocked } from "@/lib/auth";
import { BRANCHES, branchLabel } from "@/lib/management";
import { listEmployees } from "@/lib/people";
import {
  BRANCH_DOC_CATEGORIES, CONTACT_CATEGORIES, LICENSE_TYPES,
  branchDocuments, branchContacts, certifiedOperators, contactCategoryLabel, rentIncreasePct,
} from "@/lib/branch-hub";
import { AddDocButton, AddContactButton, EditDocButton, DeleteX, RepairButton } from "./BranchHubClient";
import { listArchivedReviews } from "@/lib/scorecard";
import { reviewAudience, scorecardAccess } from "@/lib/review-access";
import { listQcInspections, qcTypeShort } from "@/lib/qc";
import { signedAuditsForBranch } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const metadata = { title: "Branch Hub — CanopyOS" };

const money = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");

export default async function BranchHubPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const requested = BRANCHES.find((b) => b.key === sp.branch)?.key ?? null;
  const branch = scopedBranch(user, requested) ?? BRANCHES[0].key;
  const locked = branchLocked(user);

  const [docGroups, contactGroups, operators, employees, archivedAll, qcInspections, branchAudits] = await Promise.all([
    branchDocuments(branch), branchContacts(branch), certifiedOperators(branch), listEmployees(),
    listArchivedReviews([branch]),
    listQcInspections(branch, 12),
    signedAuditsForBranch(branch),
  ]);

  // A filed manager review is seen only by that manager, their direct supervisor
  // and super admins (COO 2026-12-08) — a later manager doesn't see a predecessor's.
  const reviewAud = await reviewAudience(user);
  const archivedScorecards = [];
  for (const r of archivedAll) if ((await scorecardAccess(user, branch, r.managerName, reviewAud)).see) archivedScorecards.push(r);

  const docCats = BRANCH_DOC_CATEGORIES.map((c) => ({ key: c.key as string, label: c.label }));
  const contactCatOpts = CONTACT_CATEGORIES.map((c) => ({ key: c.key as string, label: c.label }));
  const licenseTypes = LICENSE_TYPES.map((c) => ({ key: c.key as string, label: c.label }));
  const empOpts = employees.map((e) => ({ id: e.id, name: e.name }));
  const brOpts = BRANCHES.map((b) => ({ key: b.key as string, label: b.label }));
  const toIsoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <PageHeader title="Branch Hub" subtitle={`${branchLabel(branch)} — licenses, lease & facility, key contacts a new manager needs`} />
        {user.role === "admin" ? <RepairButton /> : null}
      </div>

      {!locked ? (
        <div className="mb-4 flex flex-wrap gap-1 rounded-xl bg-black/20 p-1 w-fit">
          {BRANCHES.map((b) => (
            <Link key={b.key} href={`/my-branch/documents?branch=${b.key}`} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${branch === b.key ? "bg-emerald-grad text-white shadow" : "text-muted hover:text-ink"}`}>{b.label}</Link>
          ))}
        </div>
      ) : null}

      {/* Archived quarterly scorecards — only the manager reviewed, their supervisor
          and super admins see them. Read-only; opens the completed scorecard. */}
      <Card className="p-4 mb-5">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium text-ink">Archived quarterly scorecards</div>
          <span className="text-[11px] text-muted">Completed &amp; signed — read-only</span>
        </div>
        {archivedScorecards.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No completed scorecards on file for {branchLabel(branch)} yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {archivedScorecards.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="font-medium text-ink">Q{r.quarter} {r.year}</span>
                {r.score != null ? <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-700">{r.score}%</span> : null}
                {r.managerName ? <span className="text-xs text-muted">{r.managerName}</span> : null}
                {r.archivedAt ? <span className="text-[11px] text-muted">archived {fmt(r.archivedAt.toISOString())}</span> : null}
                <Link href={`/my-branch/scorecard?branch=${branch}&year=${r.year}&quarter=${r.quarter}`} className="ml-auto text-xs font-medium text-brand-700 hover:underline">View →</Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Quarterly branch audits — Director of Field Ops visits, signed by both
          the director and the branch manager. Read-only; opens the signed form. */}
      <Card className="p-4 mb-5">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium text-ink">Quarterly branch audits</div>
          <span className="text-[11px] text-muted">Director of Field Ops — signed &amp; filed</span>
        </div>
        {branchAudits.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No signed branch audits on file for {branchLabel(branch)} yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {branchAudits.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="font-medium text-ink">Q{a.quarter} {a.year}</span>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-700">{a.scorePct}%</span>
                {a.auditorName ? <span className="text-xs text-muted">by {a.auditorName}</span> : null}
                {a.managerSignedName ? <span className="text-[11px] text-muted">signed {a.managerSignedName}</span> : null}
                {a.filedAt ? <span className="text-[11px] text-muted">filed {fmt(a.filedAt.toISOString())}</span> : null}
                <Link href={`/management/audits/${a.id}`} className="ml-auto text-xs font-medium text-brand-700 hover:underline">View →</Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Quality Control Form archive — branch-scoped completed field ride-behinds. */}
      <Card className="p-4 mb-5">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium text-ink">Quality Control Form archive</div>
          <Link href={`/my-branch/qc?branch=${branch}`} className="text-xs font-medium text-brand-700 hover:underline">Open Quality Control →</Link>
        </div>
        {qcInspections.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No QC inspections on file for {branchLabel(branch)} yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {qcInspections.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="rounded-full bg-black/5 px-2 py-0.5 text-[11px]">{qcTypeShort(r.type)}</span>
                <span className="font-medium text-ink">{r.customerFirst} {r.customerLast}</span>
                <span className="text-xs text-muted">Acct {r.acctNumber}</span>
                {r.technicianEmployeeId ? <Link href={`/my-branch/team/${r.technicianEmployeeId}`} className="text-xs text-brand-700 hover:underline">{r.technicianName}</Link> : <span className="text-xs text-muted">{r.technicianName}</span>}
                <span className="text-[11px] text-muted">{fmt(r.inspectionDate.toISOString())}</span>
                <span className="ml-auto text-xs tabular-nums"><span className="text-emerald-700">{r.passCount}✓</span>{r.failCount > 0 ? <span className="ml-1 text-red-600">{r.failCount}✗</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Certified operator compliance banner */}
      <Card className={`p-4 mb-5 ${operators.length === 0 ? "ring-1 ring-red-300" : ""}`}>
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium text-ink">Certified operator</div>
          <span className="text-[11px] text-muted">FL Ch. 482 requires a certified operator per branch</span>
        </div>
        {operators.length === 0 ? (
          <p className="mt-2 text-sm text-red-600">No certified operator on file for {branchLabel(branch)}. Add the operator&rsquo;s license under Licensing below.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {operators.map((o) => {
              const crit = o.daysOut != null && o.daysOut <= 45;
              return (
                <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                  <span className="font-medium text-ink">{o.holder}</span>
                  {o.categories ? <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-medium text-brand-700">{o.categories}</span> : null}
                  {o.licenseNumber ? <span className="text-xs text-muted">#{o.licenseNumber}</span> : null}
                  {o.expirationDate ? <span className={`ml-auto text-xs font-medium ${o.daysOut != null && o.daysOut <= 0 ? "text-red-600" : crit ? "text-amber-600" : "text-muted"}`}>{o.daysOut != null && o.daysOut <= 0 ? "EXPIRED" : `expires ${fmt(o.expirationDate.toISOString())}`}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Documents by subcategory */}
      <div className="space-y-4 mb-6">
        {docGroups.map((g) => (
          <Card key={g.key} className="p-0 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-line bg-black/[0.02] flex items-center justify-between">
              <div>
                <span className="text-sm font-semibold text-ink">{g.label}</span>
                <span className="ml-2 text-[11px] text-muted">{g.hint}</span>
              </div>
              {(user.role === "admin" || user.role === "manager") ? <AddDocButton category={g.key} docCats={docCats} licenseTypes={licenseTypes} employees={empOpts} branch={branch} /> : null}
            </div>
            {g.items.length === 0 ? (
              <p className="px-4 py-5 text-center text-sm text-muted">Nothing filed yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {g.items.map((d) => {
                  const expIso = d.expirationDate ? d.expirationDate.toISOString() : d.leaseEnd ? d.leaseEnd.toISOString() : null;
                  const expDate = d.expirationDate ?? d.leaseEnd;
                  const days = expDate ? Math.round((expDate.getTime() - Date.now()) / 864e5) : null;
                  const pct = rentIncreasePct(d.monthlyRent, d.priorMonthlyRent);
                  return (
                    <li key={d.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {d.filePath ? <a href={`/api/branch/document/${d.id}/file`} target="_blank" className="text-sm font-medium text-brand-700 hover:underline">📄 {d.title}</a> : <span className="text-sm font-medium text-ink">{d.title}</span>}
                          {d.categories ? <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-medium text-brand-700">{d.categories}</span> : null}
                        </div>
                        <div className="text-xs text-muted mt-0.5">
                          {g.key === "licensing" ? [d.employee?.name ?? d.holderName, d.licenseNumber ? `#${d.licenseNumber}` : null].filter(Boolean).join(" · ") : null}
                          {g.key === "lease" ? [d.landlord, d.monthlyRent != null ? `${money(d.monthlyRent)}/mo` : null].filter(Boolean).join(" · ") : null}
                          {d.notes && g.key === "other" ? d.notes : null}
                        </div>
                        {pct != null && pct > 0 ? <div className="text-[11px] text-amber-600 mt-0.5">▲ Rent up {pct.toFixed(1)}% from {money(d.priorMonthlyRent)}</div> : null}
                      </div>
                      <div className="text-right shrink-0">
                        {expIso ? <div className={`text-xs font-medium ${days != null && days <= 0 ? "text-red-600" : days != null && days <= (g.key === "lease" ? 270 : 90) ? "text-amber-600" : "text-muted"}`}>{g.key === "lease" ? "lease ends" : "expires"} {fmt(expIso)}{days != null && days > 0 ? ` · ${days}d` : days != null && days <= 0 ? " · expired" : ""}</div> : null}
                        {(user.role === "admin" || user.role === "manager") ? (
                          <div className="mt-1 flex items-center justify-end gap-3">
                            <EditDocButton
                              doc={{
                                id: d.id, branch: d.branch, category: d.category, title: d.title,
                                employeeId: d.employeeId ?? "", holderName: d.holderName ?? "",
                                licenseType: d.licenseType ?? "", licenseNumber: d.licenseNumber ?? "", categories: d.categories ?? "",
                                issueDate: toIsoDate(d.issueDate), expirationDate: toIsoDate(d.expirationDate),
                                landlord: d.landlord ?? "", monthlyRent: d.monthlyRent, leaseStart: toIsoDate(d.leaseStart), leaseEnd: toIsoDate(d.leaseEnd), notes: d.notes ?? "",
                              }}
                              branches={brOpts} docCats={docCats} licenseTypes={licenseTypes} employees={empOpts} canMove={!locked}
                            />
                            <DeleteX kind="document" id={d.id} />
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ))}
      </div>

      {/* Key contacts */}
      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-line bg-black/[0.02] flex items-center justify-between">
          <div className="text-sm font-semibold text-ink">Key contacts</div>
          {(user.role === "admin" || user.role === "manager") ? <AddContactButton category="property_manager" contactCats={contactCatOpts} branch={branch} label="+ Add contact" /> : null}
        </div>
        {contactGroups.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted">No contacts yet. Add the property manager, vendors, FDACS rep, and anyone a new manager would need.</p>
        ) : (
          <div className="divide-y divide-line">
            {contactGroups.map((g) => (
              <div key={g.key} className="px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-1.5">{contactCategoryLabel(g.key)}</div>
                <ul className="space-y-2">
                  {g.items.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink">{c.name}{c.role ? <span className="font-normal text-muted"> · {c.role}</span> : null}</div>
                        <div className="text-xs text-muted">{[c.company, c.phone, c.email].filter(Boolean).join(" · ") || "—"}</div>
                        {c.notes ? <div className="text-[11px] text-muted mt-0.5">{c.notes}</div> : null}
                      </div>
                      {(user.role === "admin" || user.role === "manager") ? <DeleteX kind="contact" id={c.id} /> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
