import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { parseJson } from "@/lib/inspection";
import { branchLabel } from "@/lib/management";
import { provisionTechnicianForEmployee } from "@/lib/separation";
import { postSystemThread, hrRecipients } from "@/lib/threads";
import { sendEmail } from "@/lib/email";
import { getHrEmail } from "@/lib/personnel";
import { appUrl } from "@/lib/app-url";
import type { SessionUser } from "@/lib/auth";

/** Who may run the pre-hire onboarding portal: admins + granted HR (April). */
export function canManagePreHire(user: SessionUser): boolean {
  return user.role === "admin" || user.hrAccess;
}

// ---------------------------------------------------------------------------
// Pre-hire onboarding. HR builds a candidate profile, emails a magic link, and
// the candidate completes a step-by-step wizard with NO company login. On HR
// approval the pre-hire converts into an active Employee. PRE-EMPLOYMENT ONLY —
// nothing here collects SSN, tax, or bank details (Paychex owns that post-hire).
//
// PACKET CONTENT below is intentionally easy to edit: bodies and document lists
// are placeholders marked `HR to finalize`. Swap in the real language / attach
// the real handbook PDFs when they're ready — the wizard reads straight from
// PACKET_STEPS, so nothing else changes.
// ---------------------------------------------------------------------------

export type StepKind = "form" | "consent" | "acknowledgment";

export type StepField = {
  key: string;
  label: string;
  type?: "text" | "tel";
  required?: boolean;
  half?: boolean; // render two-up on wider screens
};

export type PacketStep = {
  key: string;
  title: string;
  kind: StepKind;
  requireSignature?: boolean;
  intro?: string;
  fields?: StepField[]; // kind === "form"
  body?: string; // kind === "consent"
  note?: string; // extra context under the body
  documents?: { key: string; label: string }[]; // kind === "acknowledgment"
  consentLabel?: string; // checkbox label for consent / acknowledgment
  // When set, this step renders the current Employee Handbook (from the document
  // center) for the new hire to read and acknowledge with a typed signature. The
  // acknowledgment is recorded as source "onboarding" on submit.
  handbookDoc?: boolean;
  // When true, this step's legal body is still PLACEHOLDER language that HR /
  // counsel must finalize before go-live. Surfaced as a draft flag to HR (invite
  // UI) and, until the packet is marked final, to the candidate on the step.
  placeholder?: boolean;
};

// Flip ONBOARDING_PACKET_FINAL=1 once HR/counsel have replaced the placeholder
// legal language below (drug screen, FCRA background authorization, policy list).
// Until then the packet is treated as DRAFT: the invite UI warns HR, and the
// candidate sees a "draft content" flag on the affected steps.
export const PACKET_CONTENT_FINAL = process.env.ONBOARDING_PACKET_FINAL === "1";

export const PACKET_STEPS: PacketStep[] = [
  {
    key: "personal",
    title: "Personal & emergency contact",
    kind: "form",
    intro: "Confirm how we reach you and who to contact in an emergency. This is not payroll or tax paperwork — that's handled separately after you're hired.",
    fields: [
      { key: "homeAddress", label: "Home address", required: true },
      { key: "city", label: "City", required: true, half: true },
      { key: "state", label: "State", required: true, half: true },
      { key: "zip", label: "ZIP", required: true, half: true },
      { key: "personalPhone", label: "Personal phone", type: "tel", required: true, half: true },
      { key: "emergencyName", label: "Emergency contact name", required: true, half: true },
      { key: "emergencyRelationship", label: "Relationship", required: true, half: true },
      { key: "emergencyPhone", label: "Emergency contact phone", type: "tel", required: true, half: true },
    ],
  },
  {
    key: "drug_test",
    title: "Drug test consent",
    kind: "consent",
    requireSignature: true,
    placeholder: true,
    // HR to finalize — replace with the company's approved drug-screen consent language.
    body: "As a condition of employment, Clements Pest Control requires a pre-employment drug screen. By consenting below, you authorize Clements Pest Control and its designated collection facility to collect a specimen and to release the results to Clements Pest Control for the purpose of evaluating your eligibility for employment. You understand participation is voluntary but that declining may end the hiring process.",
    note: "Where & when: HR will contact you with the collection site and a window to complete your screen (typically within 48 hours of your accepted offer). HR to finalize the facility, hours, and any instructions.",
    consentLabel: "I have read the above and I consent to a pre-employment drug screen.",
  },
  {
    key: "background",
    title: "Background check authorization",
    kind: "consent",
    requireSignature: true,
    placeholder: true,
    // HR to finalize — replace with counsel-approved FCRA disclosure + authorization.
    body: "DISCLOSURE: In connection with your application for employment, Clements Pest Control may obtain a consumer report and/or investigative consumer report (a background check) about you from a consumer reporting agency. This may include information about your criminal history, driving record, and prior employment, as permitted by law.\n\nAUTHORIZATION: By signing below, you authorize Clements Pest Control to obtain such reports throughout the application process and, if hired, during your employment to the extent permitted by law. You acknowledge you have received the disclosure above.",
    note: "This disclosure and authorization are placeholders. HR to finalize the exact FCRA disclosure/authorization language and any state-specific notices with counsel before go-live.",
    consentLabel: "I have read the disclosure and I authorize the background check described above.",
  },
  {
    key: "policies",
    title: "Policy acknowledgment",
    kind: "acknowledgment",
    requireSignature: true,
    placeholder: true,
    intro: "Please review and acknowledge the following. Copies will be provided for your records. HR to finalize / attach the real documents.",
    // HR to finalize — attach the real PDFs and adjust this list. The Employee
    // Handbook is acknowledged on its own step below (rendered from the portal).
    documents: [
      { key: "safety", label: "Safety Policy (HR to attach)" },
      { key: "conduct", label: "Code of Conduct (HR to attach)" },
    ],
    consentLabel: "I acknowledge that I have received and reviewed each document listed above.",
  },
  {
    key: "handbook_ack",
    title: "Employee Handbook",
    kind: "acknowledgment",
    requireSignature: true,
    handbookDoc: true,
    intro: "Please read the Clements Pest Control Employee Handbook below, then type your full name to acknowledge that you have read and received it.",
    consentLabel: "I have read and received the Clements Pest Control Employee Handbook and agree to abide by its policies.",
  },
];

export function stepByKey(key: string): PacketStep | undefined {
  return PACKET_STEPS.find((s) => s.key === key);
}

export function stepIndex(key: string): number {
  return PACKET_STEPS.findIndex((s) => s.key === key);
}

/** The packet steps whose legal content is still placeholder (drug/background/
 *  policy). Empty once ONBOARDING_PACKET_FINAL is set. Drives the HR draft
 *  warning and the candidate-facing draft flag. */
export function placeholderPacketSteps(): PacketStep[] {
  if (PACKET_CONTENT_FINAL) return [];
  return PACKET_STEPS.filter((s) => s.placeholder);
}

/** Whether the onboarding packet is still carrying placeholder legal language. */
export function packetHasPlaceholders(): boolean {
  return placeholderPacketSteps().length > 0;
}

export type Signature = { signedName: string; signedAt: string; consented: true };
export type StepResponse = Record<string, unknown> & { signature?: Signature; acknowledged?: Record<string, boolean> };
export type Responses = Record<string, StepResponse>;

const STATUS_LABELS: Record<string, string> = {
  invited: "Invited",
  in_progress: "In progress",
  submitted: "Submitted — needs review",
  approved: "Approved",
  hired: "Hired",
  rejected: "Rejected",
};

export function statusLabel(s: string): string {
  return STATUS_LABELS[s] ?? s;
}

const str = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};

// ---- HR side ---------------------------------------------------------------

export async function createPreHire(
  data: { name: string; email: string; phone?: string | null; position?: string | null; branch?: string | null; targetStart?: string | null; packet?: string | null },
  createdByName: string | null,
) {
  const token = randomBytes(24).toString("hex"); // 48 hex chars — well over 32
  return prisma.preHire.create({
    data: {
      name: data.name.trim(),
      email: (data.email ?? "").trim().toLowerCase(),
      phone: str(data.phone),
      position: str(data.position),
      branch: str(data.branch),
      targetStart: data.targetStart ? new Date(data.targetStart) : null,
      packet: str(data.packet) ?? "standard",
      token,
      createdByName,
    },
  });
}

export async function preHireByToken(token: string) {
  return prisma.preHire.findUnique({ where: { token } });
}

export async function listPreHires() {
  return prisma.preHire.findMany({ orderBy: [{ createdAt: "desc" }] });
}

// ---- Candidate side --------------------------------------------------------

/** Whether the candidate is still allowed to edit their packet. */
export function isEditable(status: string): boolean {
  return status === "invited" || status === "in_progress";
}

export async function saveStep(token: string, stepKey: string, data: StepResponse) {
  const pre = await prisma.preHire.findUnique({ where: { token } });
  if (!pre) throw new Error("Invalid link.");
  if (!isEditable(pre.status)) throw new Error("This onboarding has already been submitted.");
  const idx = stepIndex(stepKey);
  if (idx < 0) throw new Error("Unknown step.");

  const responses = parseJson<Responses>(pre.responses, {});
  responses[stepKey] = data;

  return prisma.preHire.update({
    where: { token },
    data: {
      responses: JSON.stringify(responses),
      // Advance past the step just saved (never move backwards).
      currentStep: Math.max(pre.currentStep, idx + 1),
      startedAt: pre.startedAt ?? new Date(),
      status: pre.status === "invited" ? "in_progress" : pre.status,
    },
  });
}

export async function submitPreHire(token: string) {
  const pre = await prisma.preHire.findUnique({ where: { token } });
  if (!pre) throw new Error("Invalid link.");
  if (!isEditable(pre.status)) throw new Error("This onboarding has already been submitted.");

  const responses = parseJson<Responses>(pre.responses, {});
  const missing: string[] = [];
  for (const step of PACKET_STEPS) {
    const r = responses[step.key];
    if (!r) { missing.push(step.title); continue; }
    if (step.kind === "form") {
      for (const f of step.fields ?? []) {
        if (f.required && !str(r[f.key])) { missing.push(`${step.title}: ${f.label}`); }
      }
    }
    if (step.requireSignature && !r.signature?.signedName) {
      missing.push(`${step.title}: signature`);
    }
    if (step.kind === "acknowledgment") {
      const ack = r.acknowledged ?? {};
      for (const d of step.documents ?? []) {
        if (!ack[d.key]) missing.push(`${step.title}: ${d.label}`);
      }
    }
  }
  if (missing.length) throw new Error(`Please complete: ${missing.join("; ")}`);

  // Record the onboarding handbook acknowledgment (source "onboarding"). The
  // pre-hire has no Employee profile yet, so we capture the typed name + email;
  // approveAndConvert backfills employeeId when the profile is created.
  const hbSig = responses["handbook_ack"]?.signature;
  if (hbSig?.signedName) {
    try {
      const { recordOnboardingAck, HANDBOOK_SLUG } = await import("@/lib/policy-docs");
      await recordOnboardingAck({ slug: HANDBOOK_SLUG, signedName: hbSig.signedName, email: pre.email });
    } catch {
      // If the handbook isn't published yet, don't block onboarding submission.
    }
  }

  const updated = await prisma.preHire.update({
    where: { token },
    data: { status: "submitted", submittedAt: new Date(), currentStep: PACKET_STEPS.length },
  });

  // Notify HR that a packet is in — reliable Inbox notice plus email. Previously
  // nothing alerted HR on submit (the packet just sat in "submitted"). Best-effort.
  try {
    const reviewHref = `/management/people/prehires/${updated.id}`;
    await postSystemThread({
      subject: `Onboarding submitted — ${updated.name}`,
      body: `${updated.name}${updated.position ? ` (${updated.position})` : ""}${updated.branch ? ` · ${branchLabel(updated.branch)}` : ""} completed their onboarding packet and it's ready for review. Open it to approve and convert them to an employee.`,
      recipients: await hrRecipients(),
      contextType: "reminder",
      contextLabel: `Onboarding — ${updated.name}`,
      contextHref: reviewHref,
      branch: updated.branch,
    });
  } catch {
    /* non-fatal */
  }
  try {
    await sendEmail({
      to: await getHrEmail(),
      subject: `Onboarding submitted — ${updated.name}`,
      kind: "prehire_submitted",
      relatedType: "prehire",
      relatedId: updated.id,
      text: `${updated.name} completed their onboarding packet. Review and approve it: ${appUrl()}/management/people/prehires/${updated.id}`,
      html: `<p><strong>${updated.name}</strong> completed their onboarding packet.</p><p><a href="${appUrl()}/management/people/prehires/${updated.id}">Review &amp; approve →</a></p><p>— CanopyOS</p>`,
    });
  } catch {
    /* non-fatal */
  }

  return updated;
}

// ---- Conversion ------------------------------------------------------------

/** Build the human-readable onboarding summary stored on the new Employee. */
function conversionNotes(pre: { name: string; responses: string }): string {
  const responses = parseJson<Responses>(pre.responses, {});
  const lines: string[] = ["Pre-hire onboarding completed via candidate portal."];

  const personal = responses.personal;
  if (personal) {
    const addr = [personal.homeAddress, personal.city, personal.state, personal.zip].map((v) => str(v)).filter(Boolean).join(", ");
    if (addr) lines.push(`Home address: ${addr}`);
    const emg = [str(personal.emergencyName), str(personal.emergencyRelationship), str(personal.emergencyPhone)].filter(Boolean).join(" · ");
    if (emg) lines.push(`Emergency contact: ${emg}`);
  }

  for (const step of PACKET_STEPS) {
    if (!step.requireSignature) continue;
    const sig = responses[step.key]?.signature;
    if (sig?.signedName) {
      lines.push(`${step.title}: signed by ${sig.signedName} on ${new Date(sig.signedAt).toLocaleDateString("en-US")}.`);
    }
  }
  return lines.join("\n");
}

/**
 * Auto-assign the onboarding course set to a (new) employee: every ACTIVE course
 * in the "onboarding" category, skipping any already assigned. Returns how many
 * were newly assigned. Safe to call repeatedly — the unique (course,employee)
 * constraint plus the skip keep it idempotent. Never throws past its own catch.
 */
export async function assignOnboardingCourses(employeeId: string): Promise<number> {
  try {
    const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { branch: true } });
    if (!emp) return 0;
    const courses = await prisma.course.findMany({ where: { active: true, category: "onboarding" }, select: { id: true } });
    if (courses.length === 0) return 0;
    const existing = await prisma.trainingAssignment.findMany({
      where: { employeeId, courseId: { in: courses.map((c) => c.id) } },
      select: { courseId: true },
    });
    const have = new Set(existing.map((e) => e.courseId));
    const toAdd = courses.filter((c) => !have.has(c.id));
    if (toAdd.length === 0) return 0;
    await prisma.trainingAssignment.createMany({
      data: toAdd.map((c) => ({ courseId: c.id, employeeId, branch: emp.branch })),
    });
    return toAdd.length;
  } catch {
    return 0;
  }
}

/**
 * Approve a submitted pre-hire and convert it into an active Employee, carrying
 * over name, personal email (a company email is assigned later), phone, branch,
 * and position. Signed consents/acknowledgments are recorded on the employee's
 * notes. Returns the new employee id.
 */
export async function approveAndConvert(id: string, reviewerName: string | null): Promise<string> {
  const pre = await prisma.preHire.findUnique({ where: { id } });
  if (!pre) throw new Error("Pre-hire not found.");
  if (pre.status !== "submitted") throw new Error("Only submitted pre-hires can be approved.");

  const employee = await prisma.employee.create({
    data: {
      name: pre.name,
      email: pre.email, // personal email for now; company email assigned later
      phone: pre.phone,
      branch: pre.branch,
      role: pre.position,
      title: pre.position,
      status: "active",
      hireDate: pre.targetStart ?? new Date(),
      notes: conversionNotes(pre),
    },
  });

  // Add them to the check-out (chemical dispersement) roster so chemicals can be
  // issued immediately — the mirror of offboarding, which deactivates the tech.
  // Name-matched (create if none, reactivate a matching inactive one). Never blocks
  // the conversion if roster provisioning hits a snag. (The sign-in is created just
  // below — every profile gets one; "Grant login" then sets the level + welcome.)
  try {
    await provisionTechnicianForEmployee({ name: employee.name, nickname: employee.nickname, branch: employee.branch });
  } catch {
    // Non-fatal: the employee is created either way; the roster can be reconciled later.
  }
  try {
    const { ensureEmployeeLogins } = await import("@/lib/employee-logins");
    await ensureEmployeeLogins(prisma, { employeeIds: [employee.id] });
  } catch {
    // Non-fatal: the daily check creates it.
  }

  await prisma.preHire.update({
    where: { id },
    data: {
      status: "hired",
      employeeId: employee.id,
      approvedAt: new Date(),
      reviewedByName: reviewerName,
    },
  });

  // Link any onboarding handbook acknowledgment(s) captured under this pre-hire's
  // email to the new employee profile so the HR roster reflects them.
  if (pre.email) {
    await prisma.documentAcknowledgment.updateMany({
      where: { source: "onboarding", employeeId: null, email: pre.email },
      data: { employeeId: employee.id },
    });
  }

  // New-hire handoff: auto-assign the onboarding course set so the Hub's
  // onboarding checklist is actually populated instead of an empty promise.
  await assignOnboardingCourses(employee.id);

  return employee.id;
}

export async function rejectPreHire(id: string, reviewerName: string | null) {
  return prisma.preHire.update({
    where: { id },
    data: { status: "rejected", reviewedByName: reviewerName },
  });
}

// ---- Presentation helpers --------------------------------------------------

/** A flat, ordered list of a form step's answered fields for read-only display. */
export function formRows(step: PacketStep, resp: StepResponse | undefined): { label: string; value: string }[] {
  if (!resp) return [];
  return (step.fields ?? [])
    .map((f) => ({ label: f.label, value: str(resp[f.key]) ?? "—" }))
    .filter((r) => r.value !== "—");
}

export function branchName(key: string | null | undefined): string {
  return key ? branchLabel(key) : "—";
}
