// Who may see a review — the pure rules (client-safe, unit-tested). The server
// side (who reports to whom) is in lib/review-access.ts.
// COO 2026-12-08: "it should only be viewable by the supervisor providing the review,
// the person being reviewed, and super admins. Nobody else should be able to see
// reviews unless that person is a direct report of theirs."

/** Personnel-record categories that ARE reviews (filed copies on a profile). */
export const REVIEW_RECORD_CATEGORIES = ["review", "scorecard"];

export type ReviewAudience = {
  superAdmin: boolean;
  userId: string;
  employeeId: string | null;
  /** Employee ids that report directly to this user on the org chart. */
  directReports: Set<string>;
};

export function canSeeReview(a: ReviewAudience, subject: { employeeId: string | null | undefined; reviewerUserId?: string | null }): boolean {
  if (a.superAdmin) return true;
  if (subject.employeeId && a.employeeId && subject.employeeId === a.employeeId) return true; // the person reviewed
  if (subject.reviewerUserId && subject.reviewerUserId === a.userId) return true; // the reviewer
  if (subject.employeeId && a.directReports.has(subject.employeeId)) return true; // their direct supervisor
  return false;
}

/** May this user write a review of this person (as the supervisor or a super admin)? */
export function canConductReview(a: ReviewAudience, subject: { employeeId: string | null | undefined; reviewerUserId?: string | null }): boolean {
  if (a.superAdmin) return true;
  if (subject.reviewerUserId && subject.reviewerUserId === a.userId) return true;
  return !!subject.employeeId && a.directReports.has(subject.employeeId);
}

/** Drop personnel records that are filed reviews the viewer may not see. */
export function visibleRecords<T extends { category: string | null; employeeId: string }>(a: ReviewAudience, records: T[]): T[] {
  return records.filter((r) => !REVIEW_RECORD_CATEGORIES.includes(r.category ?? "") || canSeeReview(a, { employeeId: r.employeeId }));
}
