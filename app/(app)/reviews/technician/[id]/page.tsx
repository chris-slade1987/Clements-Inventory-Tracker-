import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import PrintButton from "@/components/PrintButton";
import { requireUser, homePath, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  ensureTechReviews, loadReviewData, canEditReview, canViewReview, compFor, inspectionsFor, techSalesFor, parse,
  type TechData, type Benchmarks,
} from "@/lib/tech-review";
import type { CompYtd, CompEstimate } from "@/lib/tech-review-comp";
import type { ScoreResult } from "@/lib/tech-review-score";
import TechReviewForm, { type ReviewState } from "@/components/tech-review/TechReviewForm";

export const dynamic = "force-dynamic";

// Annual technician review — one technician's interactive review form. Numbers
// come from the review data file (frozen into the snapshot at approval); the
// manager adds targets, exclusions, the speeding check, ratings and comments.
export default async function TechReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  await ensureTechReviews();
  const r = await prisma.techReview.findUnique({ where: { id } });
  if (!r) notFound();
  if (!(await canViewReview(user, r))) redirect(homePath(user));
  const canEdit = await canEditReview(user, r);
  const isTech = !!user.employeeId && user.employeeId === r.employeeId;

  // Approved reviews render exactly what was approved.
  const snap = parse<{ data: TechData; benchmarks: Benchmarks; periodLabel: string; comp: { ytd: CompYtd; estimate: CompEstimate } | null; score?: ScoreResult } | null>(r.snapshot, null);
  const file = await loadReviewData(r.year);
  const tech = snap?.data ?? file?.technicians.find((t) => t.technician === r.technicianName);
  if (!tech || !file) notFound();
  const bench = snap?.benchmarks ?? file.benchmarks;
  const comp = snap ? snap.comp : await compFor(r.year, r.technicianName);
  const inspections = await inspectionsFor(r.employeeId, r.technicianName, r.year);
  const sales = await techSalesFor(r.employeeId, r.technicianName, r.year);
  const supervisor = r.employeeId ? (await prisma.employee.findUnique({ where: { id: r.employeeId }, select: { reportsTo: { select: { name: true } } } }))?.reportsTo?.name ?? null : null;

  const review: ReviewState = {
    id: r.id, year: r.year, status: r.status, technicianName: r.technicianName,
    targets: parse(r.targets, {}), nextYear: parse(r.nextYear, {}), exclusions: parse(r.exclusions, {}),
    speedingDecision: (r.speedingDecision as ReviewState["speedingDecision"]) ?? null, speedingNote: r.speedingNote,
    ratings: parse(r.ratings, {}), comments: parse(r.comments, {}), overrideLog: parse(r.overrideLog, []),
    approvedAt: r.approvedAt?.toISOString() ?? null, approvedByName: r.approvedByName,
    acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null, acknowledgedName: r.acknowledgedName,
    savedAt: r.status === "not_started" ? null : r.updatedAt.toISOString(),
    recommendation: parse(r.recommendation, {}),
  };
  const back = isTech ? "/me/route" : "/reviews/technician";
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 print:hidden">
        <Link href={back} className="text-xs font-medium text-brand-300 hover:underline">← {isTech ? "Back to my route" : "All technician reviews"}</Link>
        <PrintButton />
      </div>
      <TechReviewForm
        review={review} tech={tech} bench={bench} periodLabel={snap?.periodLabel ?? file.periodLabel} dueDate={file.dueDate}
        inspections={inspections} sales={sales} frozen={snap?.score ?? null}
        comp={comp ? { estimate: comp.estimate, paydaysYtd: comp.ytd.paydaysYtd, paydaysFullYear: comp.ytd.paydaysFullYear, hireDate: comp.ytd.hireDate, commissionRate: comp.ytd.commissionRate, payType: comp.ytd.payType, currentBaseAnnual: comp.ytd.currentBaseAnnual, base: comp.ytd.base, commissions: comp.ytd.commissions } : null}
        canEdit={canEdit} isTech={isTech} canReopen={isSuperAdmin(user)} canSeePay viewerName={user.name}
        supervisorName={supervisor} approverView={canEdit}
      />
    </>
  );
}
