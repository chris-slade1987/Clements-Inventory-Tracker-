# Suggested updates — for HR/legal review

**Internal review note. NOT shown to employees and NOT part of the published handbook.**

While transcribing the 2025 Employee Handbook into the portal (version 1), the policy
language was preserved **verbatim** — nothing below was changed inline. This note flags
wording that HR and employment counsel may want to review. Each item is a *question to
confirm*, not a statement that the current policy is wrong. Line references are to the
handbook's section titles.

## Potentially legally risky — recommend counsel review first

1. **Weapons in the Workplace — firearms in a personal vehicle.** The policy prohibits
   possession "in a private vehicle parked on Company property." Florida's *Preservation and
   Protection of the Right to Keep and Bear Arms in Motor Vehicles Act* (Fla. Stat. § 790.251)
   generally bars employers from prohibiting employees from keeping a lawfully-possessed
   firearm locked inside their own vehicle in the parking lot. Recommend carving out the
   locked-personal-vehicle scenario to align with the statute.

2. **"We will resist formal organization" (Working Together).** This phrasing, and parts of
   the confidentiality, no-solicitation, social-media, and e-mail-monitoring policies, could
   be read to chill activity protected by Section 7 of the National Labor Relations Act. The
   handbook already includes an NLRA savings clause in the Disclaimer; counsel should confirm
   the operative sections are consistent with it (or soften the "resist organization" wording).

3. **Final-paycheck deductions for lost/damaged property, parking tickets, and unreturned
   equipment** (Final Paycheck; Traffic Violations; Mobile Device Policy). Deductions that
   reduce pay below the FLSA minimum wage, or that are taken without proper written
   authorization, can create wage-and-hour exposure. Recommend confirming each deduction is
   authorized and minimum-wage-compliant.

4. **Drug-Free Workplace / drug testing.** Florida's Drug-Free Workplace Program (§§ 440.101–
   440.102) has specific prerequisites for the workers'-comp premium credit and testing
   protections — a posted policy, **60 days' advance notice** before implementing testing, an
   EAP resource list, and defined testing circumstances. "Random drug testing" of all
   employees and medical-marijuana / lawful off-duty use should be reviewed against the
   statute and current Florida case law.

5. **Non-Solicitation Agreements (two years).** Enforceability of restrictive covenants in
   Florida turns on reasonableness under § 542.335. Counsel should confirm the two-year
   duration and scope are supportable for the roles being asked to sign.

## Possibly outdated / needs a factual confirmation

6. **FMLA-style leave entitlement (Family, Medical and Military Leave).** The 12-week / 1,250-
   hour language mirrors the FMLA, which applies only to employers with 50+ employees within
   75 miles. Confirm Clements meets the coverage threshold; if not, the entitlement language
   may overstate obligations and should be reframed as a company policy rather than "FMLA."

7. **Parental Leave "job protection."** The policy states leave is "job-protected in
   accordance with applicable federal and state law." If FMLA does not apply (see #6), confirm
   what statute provides the protection so the promise is accurate.

8. **Pre-employment "personality profiling" and skills assessment (How and Why You Were
   Selected).** Confirm any assessment is job-validated and does not constitute a prohibited
   pre-offer medical/disability inquiry under the ADA/EEOC guidance.

9. **Hands-free / Bluetooth prohibition citing the FMCSA (Use of Company Vehicles).** The
   FMCSA hand-held rules apply to commercial motor vehicles / CDL drivers. If Clements'
   service vehicles are not CMVs, the citation may be inaccurate — the safety rule can stand
   on its own as company policy without attributing it to the FMCSA.

10. **E-mail/Voice Mail password disclosure.** "Any password used by employees must be
    revealed to the Company" is appropriate for company systems, but should be scoped so it
    cannot be read to reach employees' **personal** accounts (Stored Communications Act risk).

## Consistency / clarity clean-ups (non-substantive)

11. **PTO forfeiture wording appears in three places** (Resignation, Final Paycheck, and both
    PTO appendices). They are consistent but worth a single cross-check to ensure the
    "forfeited regardless of voluntary/involuntary" rule and the "request payout by October 1"
    rule read together without ambiguity.

12. **At-will vs. progressive discipline.** The Progressive Discipline and General Rules
    sections describe escalating steps; the Disclaimer preserves at-will. Confirm the
    "four write-ups in twelve months = termination" mechanic is intended to be a floor, not a
    guarantee of process, so it does not read as an implied contract.

13. **Two PTO appendices** (Commission technicians vs. Salary team members) duplicate several
    rules with slightly different request-timing windows. A short table comparing the two
    tracks would reduce the risk of a technician applying the wrong deadline.

14. **Typos observed and left as-is** (policy language preserved): "onbaording"
    (Onboarding section of the Manager Manual, not this handbook), "eight- hour" style
    hyphen-spacing was a PDF artifact and was cleaned during transcription. No wording was
    altered.

## Portal-reconciliation pass — July 21, 2026 (Version 2)

*Added during the workflow-registry / doc-reconciliation audit. See `docs/DOC-RECONCILIATION.md`.*

15. **PTO request channel corrected inline (the ONE inline change in v2).** The two PTO
    appendices previously said requests "must be submitted **via Paychex Flex**." The portal
    now owns PTO requests (My PTO → request → branch-supervisor approval → team/company
    calendar; `lib/pto.ts`, `/api/pto`), and the handbook's own "Using the Clements Portal"
    section already states this. To remove the internal contradiction, the submission
    **mechanic** was corrected to "through the Clements portal" in both appendices. **Only the
    channel changed** — the 2-week / 3-week advance-notice windows and every other PTO rule
    (allotment, rollover, payout, forfeiture, cap) are verbatim. Because this is a wording
    change to a signed document, the handbook was bumped to **Version 2** and **every employee
    who acknowledged v1 will be re-prompted to acknowledge v2**. *HR/legal: confirm you accept
    the re-acknowledgment and that "the Clements portal" is the correct name to print.*

16. **Paychex is still the system of record for payroll, 401(k), and time/attendance.** The
    portal took over only PTO *requests*. Paychex Flex references elsewhere (401(k) enrollment;
    the "web clock" / time-sheet mechanics in General Rules) were **left unchanged** because
    those functions did not move. HR should confirm this split is described the way it operates
    (e.g., that sick-time and web-clock entries are still Paychex, not the portal).

17. **Sick-day / absence reporting mechanic — verify.** Both PTO appendices require sick
    absences to be reported "by phone call" to the Branch Manager/Supervisor. This mechanic was
    **not** changed; the portal does not capture sick-day call-outs. Confirm whether leadership
    wants call-outs logged anywhere in the portal or kept as the phone-call procedure.

18. **"Posting Work to Mobile App" (PestPac) unchanged.** The field-service logging policy still
    references PestPac Mobile, which remains accurate — the Command & Control portal does not
    track per-stop service. Left as-is (no portal mechanic to reconcile).

## Attendance / Call-Out tracking + doctor's-note policy — July 23, 2026

*Added when the **Attendance / Call-Outs** feature shipped (`lib/absence.ts`, `/api/absence`,
the "Attendance / Call-Outs" profile card, and **People / HR → Call-out overview**). **No
handbook policy language was changed** — these are flags for HR/legal to formalize the written
policy. The handbook body was NOT edited, so there is **no `employee-handbook` version bump and
no re-acknowledgment** from this change.*

19. **Item 17 is now partially addressed — but the WRITTEN policy should be formalized.** The
    prior reconciliation note (#17) observed that the portal did not capture sick-day call-outs.
    It now does: managers/HR log unplanned absences on the employee profile, and HR monitors
    patterns in the Call-out overview. **The phone-call reporting requirement in both PTO
    appendices was NOT changed** — a call to the Branch Manager is still the required
    notification; the portal is where HR *records* the absence afterward. HR/legal should decide
    whether to add a short written **Attendance / Call-Out policy** to the handbook describing:
    (a) the phone-call notification chain (unchanged), and (b) that call-outs are logged and
    monitored for attendance patterns.

20. **Doctor's-note / medical-certification rule — recommend a written policy.** The portal
    applies a consistent rule: an **illness (employee or family) lasting more than 2 calendar
    days** auto-flags a **medical-note requirement**. The portal stores only the note **status**
    (requested / received / **waived**) and **never any diagnosis or medical detail**. HR/legal
    should formalize the threshold and confirm it is applied uniformly. Points for counsel:
    - **ADA.** A returning-to-work / fitness-for-duty note should confirm the **absence** (and
      any work restrictions), **not** request a diagnosis; medical information must be kept
      confidential and separate from the personnel file. The portal's status-only design supports
      this — confirm the written policy matches.
    - **FMLA.** For an FMLA-covered serious health condition, the appropriate instrument is an
      **FMLA medical certification**, which is distinct from a simple doctor's note. Confirm
      Clements' FMLA coverage (see #6) and how the note requirement interacts with FMLA
      certification so the two are not conflated. The portal's **"waived"** status is the intended
      path for FMLA/ADA situations where a note is not separately required.
    - **FL workers' compensation.** When an absence is a **workplace physical injury** (the
      portal links it to the workplace accident report), the **workers'-comp-authorized provider**
      governs work status and documentation — the ordinary doctor's-note rule should defer to the
      comp process. Confirm the written policy routes injury absences through workers' comp rather
      than the standard note requirement.

    *HR/legal: please confirm the >2-day threshold, the ADA/FMLA/workers'-comp handling above, and
    whether any of this should be added to the handbook (which would trigger a version bump +
    re-acknowledgment).*

---

### PTO approval routing for managers (portal mechanic)

The portal now routes **manager-and-above PTO requests** (anyone with manager, admin, or
super-admin access) to the **Director of HR** for approval, rather than to a branch
supervisor. Branch supervisors approve their team's requests as before; a manager's own (and
any peer manager-level) request is HR/admin-only and does not appear in the branch queue.

The current handbook note (Using the Clements Portal › Time off) states only that "your request
goes to your branch supervisor for approval." That remains accurate for the large majority of
employees, so it was left unchanged (editing the handbook triggers a version bump +
re-acknowledgment by everyone).

*HR/legal: please confirm whether the handbook should state that management-level PTO is
approved by the Director of HR, and if so, we'll make the inline edit + version bump.*

---

### Employee Hub / self-service navigation (portal mechanic)

Employee self-service now lives in a single **Employee Hub** (a dedicated top-bar button on every
screen) with a card grid into My profile, Time off, HR & support, Handbook & policies, Training &
certificates, and the Inbox. The underlying mechanics are unchanged — PTO is still requested on the
time-off page, the handbook is still read and acknowledged at the same place, training is unchanged
— only the way employees navigate to them was consolidated.

The handbook's "Using the Clements Portal" section describes finding these areas in the portal. No
inline edit was made (navigation convenience only; no policy change, and any handbook edit triggers
a version bump + re-acknowledgment).

*HR/legal: please confirm whether the "Using the Clements Portal" section should be refreshed to
point employees at the Employee Hub; if so, we'll make the inline edit + version bump.*

---

### PTO over-balance requests (portal mechanic + policy question)

The portal time-off form now shows the employee's remaining balance and a **non-blocking warning**
when a request exceeds it — the employee can still submit, and the approver decides how to handle
the overage. This matches at-will practice but the handbook's Paid Time Off policies do not state
**how days beyond the allotment are treated** (denied, unpaid, borrowed against next year, etc.).

*HR/legal: please confirm the intended rule for over-balance PTO so the portal warning can point to
a policy; if the handbook should state it, we'll make the inline edit + version bump.*

---

### Employee self-service contact & emergency-contact edits (portal mechanic)

Employees can now update **their own** personal phone, personal email, and **emergency contact**
(name / relationship / phone) from My Profile in the portal. Work email, branch, role and pay remain
HR-managed. This is a convenience mechanic, not a policy change.

*HR/legal: please confirm whether the "Using the Clements Portal" section should note that employees
keep their own contact/emergency info current in the portal; if so, we'll make the inline edit +
version bump.*

---

### Onboarding packet legal language is still placeholder (action for HR/counsel)

The online onboarding packet's **drug-screen consent, FCRA background-check disclosure/authorization,
and policy-acknowledgment** steps currently contain **placeholder language** that a candidate
e-signs. The portal now flags this (to HR on the invite screen and to the candidate on the step)
until the packet is marked final, but the underlying text still needs HR/counsel to finalize the
approved consent/disclosure language (and any state-specific FCRA notices) before the packet is used
for a real hire. This is onboarding packet content, not the Employee Handbook, but is flagged here so
it isn't lost.

*HR/legal: please provide the final approved drug-screen, FCRA background, and policy-acknowledgment
language; engineering will swap it into the packet and set ONBOARDING_PACKET_FINAL to clear the flag.*


---

### Semi-Annual Review Process — annual technician reviews now run in the portal (2026-12-01)

*For HR/legal review. The handbook was not changed.*

The handbook's **Semi-Annual Review Process** says reviews happen "every six months" with every full-time employee. The portal now runs an **annual technician review**, due December 20, 2026. Its mechanics:

- **Data and scoring:**
  - The review is filled in with route KPIs from PestPac and Verizon Connect.
  - It is scored on production, growth, cancellations, idle time and four manager ratings.
  - Driving safety (speeding) caps the result.
  - The result sets a commission increase: Exceptional +1.0%, Strong +0.5%, Developing none.
- **Pay:** the review shows each technician an annualized estimate of their pay and benefits.
- **Sign-off:** the manager signs a certification, and the technician signs to acknowledge receipt and discussion. HR is notified on approval.

Questions for HR/legal:
1. Should the handbook mention the annual technician review alongside the semi-annual review?
2. Should the handbook describe the commission-increase tiers or the speeding gate as policy, or should they stay as operating practice?
3. The employee acknowledgment says "I have reviewed and discussed the contents of this evaluation with my supervisor." Is any further language needed, for example that a signature means receipt, not agreement?

---

### Employment file access vs. portal review privacy (2026-12-08)

*For HR/legal review. The handbook was not changed.*

The handbook's personnel-file passage says: "Your immediate supervisor, Director of Human Resources and the Executive Team are entitled to view your employment file."

The portal now applies a narrower rule to **reviews** (30/60-day new-hire reviews, the quarterly manager scorecard, the Sales Director quarterly review and the annual technician review). A review, including its filed copy on the profile, is visible only to:

- the person reviewed;
- the supervisor giving it (the assigned reviewer, or the person's direct supervisor on the org chart); and
- the super admins (Chris, Julie, April; April is the Director of HR).

Other Executive Team members, senior leadership, HR-flag holders and other managers no longer see a review unless the person reports directly to them. Other personnel records (write-ups, notes, recognition, accidents) are unchanged.

Questions for HR/legal:
1. Should the handbook say that performance reviews are restricted to the employee, their supervisor and designated administrators, or is the broader "Executive Team" wording intended to stay as policy?
2. If the Executive Team must keep access to reviews as policy, should the portal rule be widened to match? Engineering would need a decision on who counts as the Executive Team.

---

### Technician review sign-off and partial-day attendance (2026-12-17)

*For HR/legal review. The handbook was not changed.*

1. **Annual technician review sign-off.** For the 2026 reviews, technicians do not sign their review in the portal (they don't have portal access yet); the manager's approval is final. From the 2027 reviews, technician sign-off is mandatory. If the handbook's review passage says the employee signs the review, HR may want to note the 2026 exception or how 2026 acknowledgment is captured on paper.
2. **Partial-day attendance.** Managers can now record "left early" and "half day" in the portal beside tardies and call-outs. If the handbook's attendance policy defines how leaving early or a half day is treated (notice, approval, PTO deduction, discipline), confirm the portal records match that policy. The portal only records the occurrence; it does not deduct PTO.

---

### Submission confirmations (2026-12-17)

*For HR/legal review. The handbook was not changed.*

Employee-facing screens that submit something to another person (a PTO request, a review or handbook acknowledgment) now show a confirmation naming who was notified and where the record is saved. No policy changed. If the handbook tells employees how they'll know a request was received (for example "your supervisor will confirm"), HR may want to mention the on-screen confirmation.
