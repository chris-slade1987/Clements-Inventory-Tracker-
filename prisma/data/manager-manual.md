# Clements Manager Operating Manual

**Version 4**  ·  Last updated July 23, 2026

*This is a living, manager-only reference. It preserves the original operating manual and has been reconciled against what the Clements Command & Control portal actually does today. Portal notes are marked* **Portal (v1)**. *Version 41 consolidates the management/executive dashboards into ONE tabbed **Executive dashboard** (Overview · Branches · Financials · Sales & Attrition) and folds the standalone Insights assistant into the docked **Canopy Copilot** (one AI entry point). Version 6 overhauls the **Vehicle Inspection Form**: mileage is now required, Section B is next-oil-change-only (next-due mileage and/or month, driving an oil-change-due alert), four photos are required and ride on the filed/emailed record, and only technician / service-advisor trucks are listed for inspection (executives', managers', spare, and trailer units are excluded). Version 5 expands the **GPS / Live Fleet Tracking** subsection with the **GPS Analytics dashboard** and the dedicated **GPS Alerts** section (automatic detection of speeding, long idling, after-hours movement, offline devices, and out-of-area trips, plus optional AI pattern analysis). Version 4 adds the **GPS / Live Fleet Tracking** subsection under Company Vehicles (the portal Live Map and per-vehicle location/trips, reading near-real-time data from Verizon Connect Reveal). Version 3 added the **Attendance / Call-Outs** tracking flow to the Technician Absence Policy (call-outs are now logged on the employee profile, with the >2-day illness medical-note rule and the physical-injury → accident-report link). Version 2 replaced the last remaining paper-form procedures — the routine vehicle/equipment maintenance logs and the monthly vehicle inspection form — with the Fleet "Log Service" and digital inspection workflows they became, and corrected the inventory escalation contacts.*

## What's new in the portal

Clements now runs on the **Clements Command & Control** portal. This manual has been updated to describe what the portal actually does today. Highlights:

- **Ask Canopy** — the assistant (bottom-right on every screen) can read every area of the portal you have access to: KPIs and the board report, Command Center expenses, Branch Command route completion, cancellations, inventory (purchases, on-hand, usage, alerts), fleet and fuel, inspections and audits, compliance, weather, checklists and SOPs, your team, reviews, time off, training, hiring, sales and scorecards. Ask in plain English ("how are chemical expenses looking for December?", "which routes are behind?", "who's overdue on training?"). It answers with the number, compares it to budget, last period and the other branches, points out what stands out, suggests next steps, and says how current the data is. It only shows what your access allows (branch managers see their own branch, except in the sales module, where they see every branch; pay is never shown per person; reviews only to their audience). It knows which screen you're on, so "how does this look?" works. If it can't reach something, it tells you which screen has it.
- **Inventory** is tracked in the portal, not a spreadsheet: invoice-reader **Check-In** with a **confirm queue** for new products, unit-governed **Check-Out**, an **over-dispense hard stop** with one-click escalation to senior management, and month-end **Reconcile** with a full audit trail. See *Inventory Process & Procedure*.
- **Annual technician reviews** in the portal: KPIs filled in from PestPac and GPS, manager-set targets with reasons, a speeding gate, charts, and an annualized pay estimate. See *Annual technician reviews* under section 4.
- **Fleet** module for vehicle records, monthly inspections, maintenance/fuel/insurance logging, and a document center with expiry reminders. See *Company Vehicles*.
- **GPS / Live Fleet Tracking** — a live map of the fleet and a per-vehicle location panel, reading near-real-time positions and trips from **Verizon Connect Reveal**. See *GPS / Live Fleet Tracking*.
- **Hiring / ATS** and **online onboarding** with interview scorecards and 30/60-day new-hire reviews. See *Hiring / Onboarding*.
- The **Executive dashboard** (branch drill-down, budget-vs-actual, attrition, revenue by line of business — one page with **Overview · Branches · Financials · Sales & Attrition** tabs) and the docked **Canopy Copilot** for KPI review and All-Hands prep. See *Monthly Responsibilities*.
- **PTO** request/approval with a team & company time-off calendar. See *Paid Time Off (PTO)*.
- **Attendance / Call-Outs** logging for unplanned absences (separate from PTO — monitoring only), with an automatic medical-note rule for illness over 2 days and a physical-injury → accident-report link. See *Technician Absence Policy*.
- **Attested checklists** for weekly & monthly manager responsibilities, with a leadership completion rollup. See *Weekly* and *Monthly Responsibilities*.
- **Branch Hub** for on-site licenses/documents with expiry reminders. See *FDACS On-site Document Management* and *Warehouse Safety*.
- **Cancellation Center** — upload PestPac's monthly Gain & Loss Report and break cancellations out by branch, division, service type, route/technician and city, with an MBR check. See *Cancellation Center*.
- **Sales Team** — service advisors plan their month with a built-in **Monthly Goal Sheet**, and the **Sales Director** oversees advisors and goals across all four branches. See *Sales Team*.
- **Certifications** — a read-only console to browse the internal certification program's structure (certifications, modules, prerequisites, and career pathways). Leadership and HR can SEE the program today; training content and tracking are coming. See *Certifications*.
- **Org Chart & Directory** — a universal, company-readable reporting chart laid out as a **family tree** that branches across the screen, with search (name, route number, service, branch) and collapsible teams. Each card expands to show the person's **corporate role** (what they do + when to go to them for help), certifications, approved services, scheduling rules, and latest note. **Every staff member except field technicians** can expand a card and edit its details. Open to everyone from the **Org Chart** button in the top bar (`/org`). See *Org Chart & Directory*.
- **Uniform Guidelines** — the approved customer-facing uniform standard for each field role (Service Manager, Service Advisor, Technician). Open to everyone at **`/uniforms`** and from the **Uniform guidelines** card on the Employee Hub; a person whose role has a uniform sees theirs called out first. Point new hires here on day one so they know exactly what to wear.

## Table of Contents

- [1. Manager Expectations](#1-manager-expectations)
- [2. Weekly Responsibilities](#2-weekly-responsibilities)
- [3. Monthly Responsibilities](#3-monthly-responsibilities)
- [4. Other Ongoing Responsibilities](#4-other-ongoing-responsibilities)
- [Standard Operating Procedures (SOPs)](#standard-operating-procedures-sops)
- [5. Policies, Procedures & Forms](#5-policies-procedures-and-forms)
- [Org Chart & Directory](#org-chart-and-directory)
- [Hiring / Onboarding](#hiring-onboarding)
- [Hiring and Onboarding Roadmap](#hiring-and-onboarding-roadmap)
- [Onboarding Process for New Technicians](#onboarding-process-for-new-technicians)
- [Technician Uniform Protocols](#technician-uniform-protocols)
- [Rain Day Policy](#rain-day-policy)
- [Callback Policy](#callback-policy)
- [Technician Absence Policy](#technician-absence-policy)
- [Company Vehicles](#company-vehicles)
- [GPS / Live Fleet Tracking](#gps-live-fleet-tracking)
- [New Vehicle Onboarding Checklist](#new-vehicle-onboarding-checklist)
- [Company Vehicle Cleaning Procedures](#company-vehicle-cleaning-procedures)
- [Routine Vehicle Maintenance Log](#routine-vehicle-maintenance-log)
- [Routine Small Machinery/ Equipment Maintenance Log](#routine-small-machinery-equipment-maintenance-log)
- [Vehicle Inspection Form](#vehicle-inspection-form)
- [Spare Service Vehicle Checklist](#spare-service-vehicle-checklist)
- [Workplace Accidents](#workplace-accidents)
- [Reporting a Workplace Accident](#reporting-a-workplace-accident)
- [Checklist for Workplace Injury Response](#checklist-for-workplace-injury-response)
- [Workplace Accident Report](#workplace-accident-report)
- [Vehicle Accident Procedures](#vehicle-accident-procedures)
- [Vehicle Accident Report](#vehicle-accident-report)
- [Drug Free Workplace](#drug-free-workplace)
- [Sales Center Clean Up Process & Procedure](#sales-center-clean-up-process-and-procedure)
- [Inventory Process & Procedure](#inventory-process-and-procedure)
- [Certifications](#certifications)
- [Paid Time Off (PTO)](#paid-time-off-pto)
- [Extra Days Policy](#extra-days-policy)
- [Hurricane Preparedness Guidelines](#hurricane-preparedness-guidelines)
- [FDACS On-site Document Management](#fdacs-on-site-document-management)
- [Warehouse Safety](#warehouse-safety)
- [Disciplinary / Termination](#disciplinary-termination)
- [Employee Disciplinary Action Procedure](#employee-disciplinary-action-procedure)
- [Employee Disciplinary Action Form](#employee-disciplinary-action-form)
- [Termination Policy](#termination-policy)
- [Marketing](#marketing)
- [Outbound Marketing Strategy](#outbound-marketing-strategy)

## 1. Manager Expectations

Manager Expectations & Responsibilities

At Clements Pest Control, our managers are far more than just supervisors—they are the driving force behind the strength, consistency, and culture of our teams. As a manager, you are the bridge between field operations and leadership, and your ability to lead with clarity, accountability, and integrity directly impacts the performance and morale of your branch.

We expect our managers to lead by example—upholding our standards, modeling professionalism, and holding their teams accountable. Whether you're meeting with technicians to review performance, checking in with the operations team, or preparing for an all-hands meeting, your presence sets the tone. Being organized, communicative, and responsive is just as important as being knowledgeable about pest control services or operational procedures.

Leadership at Clements involves both proactive and reactive responsibilities. On any given day, a manager may need to pivot between resolving a customer concern, supporting a technician in the field, organizing inventory, or responding to a cancellation in a way that protects the relationship. Managers are expected to keep a pulse on the data—reviewing KPIs regularly, preparing for leadership meetings with insights and trends, and ensuring records and systems are kept up to date.

The role also comes with a responsibility to develop and maintain the operational health of your branch. That includes staying on top of equipment maintenance, ensuring workplace safety, maintaining a clean and organized environment, and preparing the team for everything from hurricane season to quarterly audits. Managers are expected to understand and enforce company policies and maintain compliance with industry regulations, including FDACS documentation and safety requirements.

Perhaps most importantly, Clements managers are people-first leaders. That means being present during the hiring and onboarding process, supporting team development through regular coaching and training, and handling discipline or conflict with fairness and professionalism. You're expected to represent the company both internally and externally, with a consistent voice and a high level of customer service. Communication—both with your team and with customers—should always be clear, respectful, and timely.

Ultimately, being a manager at Clements Pest Control means taking ownership—not just of your branch’s performance, but of its culture, its reputation, and its growth. It means showing up each day with the mindset of a leader: thoughtful, thorough, and committed to building something stronger with every interaction.

## 2. Weekly Responsibilities

> **Portal (v2) — your weekly oversight now runs in Branch Command.** From **My Branch → Branch Command**, you review your branch's week on a **live scoreboard** across the seven oversight domains (production & pacing, route & schedule, retention, technician, compliance, inventory, sales). Canopy is **fed the numbers** (uploaded weekly reports now; a direct PestPac feed later) so you confirm and react rather than pulling and decoding reports yourself. Route completion counts every December service order on the route the way PestPac's dashboard does — completed orders plus still-open ones (one-time and initial orders included, callbacks counted separately and never against the technician) — so **Left behind** lists each open order dated before today with its dollar value and **Remaining** shows what is still scheduled for the rest of the month. Canopy **flags anything off-pace and asks you to explain it**, you **review each technician's week**, and you **check off every domain** — then sign with your typed signature, **due every Friday**. You **cannot sign until every flag is answered, every technician is reviewed, and every item is checked**, so a signed week means you have genuinely seen and understood it. Each signed week is **filed to your employee profile**; leadership sees a **completion rollup** across branches; and a Friday you don't sign is recorded as a **missed week** that only the CEO or HR can clear — so keep them current. Branch Command **replaces the old weekly checklist** (that page now opens Branch Command). The full weekly responsibilities below remain your guide. Weekly inventory disbursements are recorded live on the **Check-Out** screen (see *Inventory Process & Procedure*).

While no two weeks are exactly the same, strong leadership comes from consistency. The weekly responsibilities of a Clements manager are designed to keep operations smooth, teams aligned, and goals on track. These tasks aren’t just checkboxes—they’re opportunities to lead proactively, identify potential issues early, and ensure the team has the support and resources they need to succeed.

Whether you’re reviewing technician performance, organizing inventory, or following up on sales leads, your role is to keep a steady hand on the wheel. Staying engaged in these weekly rhythms ensures that each branch is not only operating effectively, but also growing in the right direction.

To help you stay organized, a checklist of weekly tasks is provided below for easy reference and accountability.

Operational:

- Weekly check in with Dir of Field Ops
- Check in with ops team before EOD Friday
- Bank Deposit (if applicable)
- Vehicle/equipment cleaning
- Office /warehouse cleaning
- Input weekly inventory disbursements
- Sales Center clean up

KPI Review:

- Review weekly & MTD data
- Meet with each tech to review production, unserviced, cancellations (ensure data is cleaned and ops team informed of necessary changes)
- Run cancel, unserviced “detail” report
- Review nonserviced/skipped and send the account names to Robin Berning to update
- Run next week's technician schedule report to ensure all techs are clear on their schedule for the next week

Sales Follow Up’s / Sales Center Clean Up:

- Follow up on any necessary sales leads
- Clean up sales Center data - close any leads that have been outstanding for 60+ days

Other ongoing responsibilities:

- When cancellations come in, call customers to save accounts
- Ordering supplies/Inventory
- Promptly follow up on emails, phone calls
- Reminder of marketing initiatives

## 3. Monthly Responsibilities

> **Portal (v1) — these monthly tasks are now tracked in the portal.** Sign off your monthly oversight items under **Checklists → Monthly** (typed-signature attestation; leadership sees the rollup). **Vehicle inspections** and the **warehouse safety inspection** are completed on their portal screens (see the Fleet and Branch Hub notes). **Quality Control** ride-behinds are completed under **My Branch → Quality Control**: grade a completed treatment in the field (same or next day) on the **GHP** or **L&O** form — goal **10 of each per month**, **starting January 2027 (Q1)**. November and December 2026 are waived: QC isn't on your monthly to-do list those months and they're credited on the Q4 scorecard (you can still log one if you do it). Each inspection is filed to the technician's profile, emailed to them, archived in the **Branch Hub → Quality Control Form archive**, and counts toward the Quality Control line on your quarterly scorecard. **Routing sign-off** is a monthly responsibility: from **My Branch → Routes** (also reached by the **"Complete [month] routing sign-off"** item on your dashboard), review each technician's routing for the month, **approve every route**, and sign the month off. This is **due by the first Friday of the month** (for example, Friday, November 6 for November). **January 2027 is the exception:** its first Friday is New Year's Day, so January routing is due **Thursday, December 31** — the dashboard item and the Routes page already show January. Your dashboard item is complete once every one of your branch's routes is approved for the month. If you've done your part but the month can't be signed yet — for example, you've sent the route changes you want and the routing department hasn't finished the revisions — leadership can **credit** the month as complete. It then counts as done on your dashboard, any missed-duty strike for that month is cleared, a note goes on your personnel file, and the credit stays in place when the revised routes are uploaded. For KPI review and All-Hands prep, use the **Executive dashboard** — one page with **Overview · Branches · Financials · Sales & Attrition** tabs: branch drill-down, month selector, budget-vs-actual, book-attrition %, and revenue by line of business (branch managers are scoped to their branch; leadership sees company-wide with the branch switcher). To ask grounded questions about the numbers before the meeting, use the **Canopy Copilot** docked on every screen (it replaced the standalone Insights assistant — one AI entry point).

> **Portal — how urgent is each to-do?** Your dashboard to-do list (**My Branch → What needs you**, and the review, training and attention cards on the other home pages) now shows how close each deadline is, not just what's open. A green calendar badge with plenty of days left (for example *Due in 28 days · Dec 30*) means you're on track. A green clock means it's coming up within the week. An amber hourglass means it's due within about three days or the month is nearly over, so plan it now. Red appears only on the due day or once it's overdue, and an overdue item says how many days late it is. The thin bar under each item shows how much of the time window has passed. Items tagged **Required** (such as the monthly routing sign-off) turn amber a little earlier. The most urgent items are always at the top; items with no due date stay neutral.

> **Portal — Messages.** Discussions you start, are added to, or open with a **Discuss** button live in **Messages** (the envelope at the top of every page). Open one to reply, **Mark resolved**, or **Clear** it. **Clear** (on the list or inside the discussion) removes it from *your* list only — everyone else still has it — and it comes back on its own if someone replies. Cleared discussions are under the **Cleared** tab, where **Restore** puts one back.

> **Portal — after you submit.** When you submit, sign or approve anything that goes to someone else (a review, a scorecard, a sign-off, a PTO decision, an inspection, a call-out or a personnel record), Canopy shows a confirmation. It lists exactly who was told and how (their Inbox and/or email) and where the record now lives, with a link. If an email didn't go out, the confirmation says so and tells you what to do (for example, copy the sign link from the page). If nobody else was notified, it says that too. Close it with **Done** or Esc; you stay on the page or move on as usual.

Beyond the day-to-day operations, monthly responsibilities offer managers a broader view of their branch’s performance, preparedness, and team development. This is the time to step back, assess trends, and ensure that both people and processes are aligned with Clements' standards and goals. It’s also when managers prepare for leadership touchpoints, reflect on KPIs, and ensure that safety, compliance, and training protocols are being followed.

These monthly tasks serve as important checkpoints that support long-term stability and growth. From conducting vehicle inspections and reviewing training completion, to preparing for the Director of Field Operations' visit, this is your opportunity to elevate your role from manager to strategic leader—one who is planning ahead, tracking performance, and ensuring the branch is moving forward.

See below for a checklist of tasks that will help guide your monthly rhythm and keep you on track.

Operational:

- Vehicle Inspections (see form)
- Maintenance & logging (see form)
- Equipment maintenance & logging (see form)
- Warehouse Safety Inspection & logging (see form)
- Routing sign-off (My Branch → Routes) — review and approve every route for the month, due by the first Friday (January 2027: Thursday, December 31)
- Review monthly tech training lessons
- Ensure technicians are using approved products and techniques
- Prep for Dir of Field Ops onsite visit. **Portal (v1):** the quarterly branch audit is now completed in the portal by the Director of Field Operations (ride-along evaluations, facility inspection, personnel & training checks, and action items). After the visit the Director signs the audit and it is routed to you for signature — you'll get an email with a sign link and a **"Quarterly branch audit (sign-off)"** item on your **My Branch** worklist. Review the completed form and sign to acknowledge (receipt and discussion, not necessarily agreement). Your signature files the signed audit to the **Branch Hub → Quarterly branch audits** and to your employee profile; the action items also appear on your dashboard with their due dates.

KPI Review:

- Review prior month KPIs ahead of All Hands Meeting (always compare budget to actual)
- Gather marketing efforts for the month to discuss in the All Hands

Sales Follow Up’s / Sales Center Clean Up:

- Ensure all leads are followed up on, and any older leads are close-lost within sales center. Should be done weekly, but a final check at the end of the month is required.
- Sales & Marketing Initiatives (see form)

Other ongoing responsibilities:

- Review of tank mixes/product being used for the month ahead
- Ordering of inventory should be based on tank mix spreadsheet

## 4. Other Ongoing Responsibilities

Beyond weekly and monthly tasks, managers are responsible for a set of ongoing duties that support the long-term health of the branch. These include leadership in areas like hiring and onboarding, customer retention, compliance, communication, and upholding workplace standards. These responsibilities require daily attention and a proactive mindset—they shape the culture of your team and reflect the professionalism of the company as a whole.

You’ll also play a key role in maintaining the image and performance of your team, ensuring that vehicles, uniforms, and customer interactions align with Clements’ expectations.

To help guide you, a checklist and set of procedures follow this section. These tools are here to support you in handling common situations with clarity and consistency.

- Hiring process HR Hiring & Onboarding Roadmap (see form)
- Technician Onboarding Daily Training Schedule - (see form)
- FDACS requirements for onsite documents (see policy)
- Employee disciplinary / write up procedure (see form)
- Workplace accident policy / procedure (see form)
- Drug free workplace policy / procedure (see policy)
- Termination procedures (see form)
- Dress code (see policy)
- Vehicle accident procedures (see form)
- Vehicle & Equipment standards, maintenance (see forms)
- Hurricane Preparedness Guidelines (see policy)
- Ordering chemicals, equipment and supplies (in process)

### Annual technician reviews (due December 20)

Every technician's annual review is completed in the portal. Open **My Branch → Technician Reviews** (or the **"Annual technician reviews"** item on your dashboard, or the **2026 annual technician review** card on the technician's profile). You see the technicians who report to you on the org chart; a technician with no supervisor on file, or whose supervisor has no portal login, shows for their branch's manager. A review reaches you through the technician's profile, so if someone who reports to you is missing from your list, ask a super admin to check the **Conducted by** column on the review list: it names who each review goes to and why (for example *Not linked to a profile* or *No supervisor on the org chart*). Fix the org chart under **People** and the review moves to the right list. Reviews are private (see *Who can see a review* below). Reviews are due **Sunday, December 20**.

Each review is already filled in with the technician's numbers for January 1 – November 30. These come from PestPac (production, Gain & Loss, cancels with reasons, callbacks) and Verizon Connect (GPS days and speeding). Two-technician jobs are split evenly between the two technicians. **You can't edit the numbers.** Your job is to check them, set fair targets, and add your judgment.

**Work on it as a draft ahead of the meeting.** Open the review any time before you sit down with the technician: rate, write notes, adjust targets, and come back as often as you like. Every change saves as you go; the bar at the top says **Draft** with the time it was last saved, and **Save draft** saves anything you're still typing. The technician can't see the review until you approve it. The review list shows it as **Draft** until then.


- **Driving safety comes first.** Speeding is shown per 1,000 miles as **Pass**, **Caution** or **Fail**, with the severe events listed (20+ mph over the limit, or 80+ mph). It's the **pattern** that counts: severe events lower the result only when there are four or more. Two or three (for example 50 in a 35) are there to talk through and don't affect the result. One 80+ mph event is still a Caution. A Caution or Fail must be **confirmed or overturned** before you can approve. Overturn only for a GPS error or the wrong driver on the truck, and say what you checked. A confirmed Caution caps the result at Strong. A confirmed Fail means no increase.
- **Scored items:** monthly production (30%), route growth (15%), service-related cancellations a year (15%), idle time (10%), and the four performance standards (30%). The header shows how each one came out (Exceeds, Met or Below) at a glance.
  - Each scored item is **Exceeds**, **Met** or **Below** its target.
  - Production targets depend on the kind of route: **pest control / GHP** $17,500 a month minimum and $19,000 as the goal; **lawn** $25,000 minimum and $27,000 as the goal. The review header shows which kind of route it is.
  - **Service routes** (route 12, Matt Potter, and route 29, John Schultz) rise and fall with the work that comes in, so production **isn't scored** on them and the other items carry the weight. You can still set a production target if one fits.
  - Every route: +7% growth, idle under 20% (best) or up to 25%, and **service-related cancellations** of 3% or less a year (1.5% or less is Exceeds). Only cancellations for service reasons (unhappy, new vendor) count; moves, finances and unclear reasons are shown for discussion and don't affect the score.
- **Changing a target.** Use **Change target** on any scored item, for example a small or acquired route, or a technician new to Clements. Pick a reason and explain it in a sentence. At or above your target counts as **Met**. Your target is shown on the technician's copy as set by the manager, with your reason. You can also record **next year's production target** with a date and a note. It carries forward to the next review.
- **Mark as a data problem.** Use this when a number is wrong, for example cancels pushed up by an account transfer. That item drops out of the score and the other weights scale up. It never counts as Met. A reason is required.
- **Discussion only, not scored:**
  - **Callbacks** never count against a technician. The form says so, and they're shown as a % of stops: under 2% very good, over 4% worth a conversation.
  - **Customers gained and lost:** accounts gained and lost on the route with the net change, and why customers cancelled (service-related, life event or unclear, plus every reason), all in one tile.
  - A typical day from GPS.
  - **Sales they brought in:** agreements the technician sold (SmarterLaunch since November 1, plus the November WorkWave Sales Center deals). A strength to recognize, not scored.
  - **Vehicle inspections:** for discussion this year, scored from the 2027 review.
- **Performance standards and comments.** Mark each of the four standards **Met** or **Not met**. The review spells out what each one means:
  - **Communication with the operations team:** answers or returns the office's calls and texts promptly; tells the office right away about running late, a stop that can't be done, a customer concern or a request for added service; logs in and out of every appointment in the PestPac app with clear notes; the office hears about problems from the technician, not the customer.
  - **Uniform and dress code:** company-issued shirt and pants every day, tucked in (including gas and lunch stops), belt, black work boots or shoes; clean and odor-free; no non-company hats or layers over the uniform; long hair secured, no jewelry other than a wedding band.
  - **Vehicle cleaning and upkeep:** truck clean and organized; chemicals and equipment secured; maintenance and damage reported promptly; no smoking or passengers (monthly vehicle inspections are a good guide).
  - **Customer interaction:** courteous and professional; explains what was done and what's next; follows through on requests; no substantiated conduct complaints; professional written messages.
  - Met counts as full credit. **Not met** lowers the score and **requires a corrective action**: what needs to change, by when, and how you'll follow up. You can't approve until each Not met has one. **Suggested talking points**, drafted from the review's numbers, list strengths and things to work on; **Add** drops them into the comment boxes for you to edit in your own words. Then fill in the comment prompts. Everything saves as you go.
- **Compensation.** The review shows the technician's pay as an **annualized estimate**: gross pay (base, commissions, bonuses, vacation), what's withheld (taxes, their share of benefits, their 401(k), other deductions), take-home pay, and what the company pays on top (its share of benefits, the 401(k) match, and estimated employer payroll taxes). Pay is visible only to the technician, their manager, super admins and HR.

The result is a weighted score out of 3:
- **Exceptional**, 2.60 and up: eligible for an increase; the guideline is +1.0%.
- **Strong**, 2.00 and up: eligible; the guideline is +0.5%.
- **Developing:** not eligible for an increase.

**Recommended increase.** Below the result, recommend the technician's increase. The review shows their current pay (commission, salary, or salary plus commission, from their last three paychecks; correct it if it's wrong) and whether they're eligible:
- **Commission:** pick +0.5%, +0.75% or +1.0%. The new rate can't go past **30%**, so a technician already at 30% isn't eligible for a commission increase.
- **Salary:** enter the increase as a dollar amount a year; the review shows it per paycheck and the new base.
- **Salary plus commission (hybrid):** a commission step, a dollar amount, or both.
- Each commission step shows what it's worth a year (annualized commissions ÷ the current rate × the step).
- The result's guideline step is marked. Choosing a different step, or **No increase recommended** for an eligible technician, needs a reason. Add a note for HR if it helps (for example the effective date).

**Fill it in while you draft.** You don't have to wait for the review to be scored: the commission steps (within the 30% cap), the salary dollar amount and **No increase recommended** are open while the review is a draft, and your choice saves with the draft. Until the review is scored the panel shows **Eligibility pending**, because the result decides eligibility and the guideline step. Your recommendation is checked when you approve: if the result is eligible, a step different from the guideline still needs a reason; if the result isn't eligible (Developing, or already at the 30% cap), the review shows **Remove the recommended increase** and you can't approve until you remove it. Nothing is cleared on its own.

**When a technician isn't eligible, the review says why.** The panel names the cause and what you can do:
- **Speeding Fail:** how many severe speeding events and the rate per 1,000 miles, and what the result would be without it. If the GPS data is wrong (another driver, a misread speed limit), overturn the speeding result with a reason.
- **Developing score:** the score against the 2.0 needed for Strong, the items below target, and any performance standards marked Not met.
- **At the 30% commission cap:** the current rate, and that a commission step isn't possible (change the pay type if it's wrong).

While the review is still a draft, a speeding Fail shows as a heads-up so there are no surprises.

**You can always override.** If you still want to recommend an increase for a technician who isn't eligible, tap **Override and recommend an increase anyway**, choose the increase (still within the 30% cap; at the cap, use a dollar amount), and give the reason. The override is shown clearly to everyone who can see the review: an **Override** box with your reason on the review, "Increase by override" on the result, an **Override** tag in the review list, an entry in the change log, and an "increase override" approval notice to the super admins. Final pay changes are still confirmed by HR.

You can't approve an eligible technician's review until the recommendation is filled in. The approval notice to the super admins includes it, and final pay changes are confirmed by HR. Super admins see the **cost of the recommended increases** by branch at the top of the review list (branch totals only).

The approver sees a list of every override at the top, and any override that changed the result is highlighted. Every change is logged with a reason.

When everything's done, type your name and **Approve**. This is your certification that the review is fair and accurate. The review then **locks**. The super admins are notified. **For the 2026 reviews, your approval is final:** technicians aren't on Canopy yet, so they don't sign and aren't sent a sign request. **From the 2027 reviews on, technician sign-off is mandatory:** the technician gets an in-app notice to read the review and **sign to acknowledge** it. Only a super admin can reopen an approved review, and they must give a reason. The signed review stays on the technician's profile for you, the technician and the super admins.

### Who can see a review

Every review in the portal is private: the 30- and 60-day new-hire reviews, your quarterly manager scorecard, the Sales Director's quarterly review, and the annual technician reviews. A review can be opened only by:

- the person being reviewed;
- the supervisor giving the review (the assigned reviewer, or the person's direct supervisor on the org chart); and
- the super admins (Chris, Julie and April).

No one else can see it, whatever their role, including HR, senior leadership and other managers in the branch, unless the person reviewed reports directly to them. In practice:

- **New-hire reviews.** The reviewer the super admins assign fills in and signs the review, and the new hire reads and signs it. The new hire's direct supervisor can read it. The list of every new-hire review (**People / HR → New-hire reviews**) is for super admins only.
- **Your quarterly scorecard** (**My Branch → Scorecard**) is your review. Only you, your direct supervisor and the super admins can see it, including the score, bonus, coaching notes and archived quarters in the **Branch Hub**. Your supervisor or a super admin scores and publishes it; you sign your line. A later manager of the branch doesn't see a predecessor's scorecards.
- **Annual technician reviews.** The technician's direct supervisor completes the review, and the technician reads it once it's approved (from 2027 they must also sign it; the 2026 round has no technician signature).
- **Profiles.** Filed reviews on a person's profile (and their printouts) show only to the same people. Other personnel records are unchanged.

If you supervise someone but can't open their review, the org chart probably doesn't list you as their supervisor. Ask a super admin to fix the reporting line in **People / HR → Org chart**.

## Weather Ops

> **Portal — what the weather means for your day.** **My Branch → Weather Ops** (and the Weather tile on your dashboard) is a forecast built for routing and service completion, not just a temperature. It reads the free National Weather Service and National Hurricane Center feeds and grades today as **Green** (clear to work), **Yellow** (caution — some work is affected), or **Red** (high risk — expect disruption). The risk level is computed by a fixed rules engine (rain windows, heavy rain, wind/drift, thunder, heat index, NWS warnings, tropical systems); Canopy's AI then writes a plain-language ops briefing — the best work window, what it means for lawn / pest / termite work, crew-safety notes, and a look-ahead. A branch manager sees their own territory; leadership sees all four.
>
> **Use it to plan the day.** Front-load routes before a storm window, hold liquid sprays when it's too windy, and move fertilizer apps off heavy-rain or flood-alert days. The forecast refreshes automatically (never more than about an hour old during the day); if a feed is down you'll see the last good reading with a "stale" note rather than a blank tile. The **fertilizer blackout calendar** is reminder-only and must be set by an admin per county ordinance — it never blocks work on its own. *(Thresholds, forecast points, and blackout dates are admin-settable under Weather Ops → Settings.)*

## Standard Operating Procedures (SOPs)

> **Portal — guided, signed SOPs.** Recurring branch procedures that aren't on the weekly checklist now live in the portal as **Standard Operating Procedures** under **My Branch → SOPs**. An SOP is a step-by-step, phone-first walk-through: tap through each step (some are a simple check, others ask for a short note, a number, or a photo), then sign your typed name to file a permanent record. The flow has a progress bar and a stepper you can jump around in, and it **remembers your place** if you get interrupted and come back. Any step marked *required* must be answered before you can sign.
>
> **Due now vs. run on demand.** The top of the SOPs screen shows anything **assigned** to your branch with a due date ("Due now"); below that you can **run any published SOP on demand** as many times as you need. Every signed SOP is **filed to your employee profile** (just like a signed checklist) and cannot be edited afterward — if something was recorded wrong, run it again; the history stays intact.
>
> **Who sets these up.** Leadership (the COO, the Chief of Staff, and the Director of Field Operations) publishes and assigns SOPs from the **SOP Library** (Management → SOP Library). Branch managers run them; they don't author or assign them. Two examples ship to start — **Branch Open / Close** and **New-Vehicle Onboarding** — and more will be added over time as the Clements Way is codified. *(Verify with the Director of Field Operations which SOPs are required at your branch and how often.)*

## 5. Policies, Procedures & Forms

## Document Intake

**Document Intake (`Management → Documents`, the "Add" tab).** Documents now live under one **Documents** page with two tabs: **Add** (this AI intake — the single way to bring any document in) and **Filed** (the filed vehicle-document library, renewals, and fuel statements, for HR/leadership). A single place to hand any file to the portal and have it filed correctly. Drop in a PDF, an image, or another document — an insurance policy, a registration, an invoice, the Monthly Board Report, a photo of a form — and the reader looks it over and tells you what it is. Alongside the upload is a short chat with Claude: say in plain words what the file is and where it should go ("this is the renewal for truck 12 — file it and remind HR 30 days out"). Claude then proposes exactly where it will route the document, and **nothing is filed until you approve it.** You can adjust the details (which vehicle, which branch, the category, the expiration date, tags) on the approval card before confirming.

Where documents can go: a **vehicle document** (filed to a specific truck, with a renewal reminder set), a **branch document** (licensing, lease, or other paperwork for a branch), the **MBR review** (financial reports are never changed automatically — Claude hands you off to the MBR reader to extract and confirm the numbers), **Inventory check-in** (for a distributor invoice of products received — Claude reads the invoice and hands you off to the Check-In screen with the lines staged for you to review and Confirm), or simply **filed in intake** with tags for later reference. Routing an invoice to Inventory check-in never adds stock on its own — it only stages the lines; you still review and press Confirm on the Check-In screen. If you only want to keep an invoice as a record rather than receive it, choose "Filed in intake" instead. Admins and managers have access; a branch-locked manager files only to their own branch. Every document you handle is listed under "Recently handled" with where it ended up.

## Sales Team

The portal has a dedicated Sales Team area for service advisors and the Sales Director, extending the existing Sales & Attrition reporting.

**Service advisors — My Sales Goals (`My Sales Goals`, their home page).** A service advisor signs in straight to **My Sales Goals** — it is the first item in their menu. The top of the page is their own live sales dashboard (funnel, scorecard, **My agreements** — what they signed this month with first-year and annual revenue, and their outstanding agreements by customer with age and expiry — plus the lead heat map and lead sources, all fed from SmarterLaunch hourly), and the **Message Howard** button (it names whoever holds the Sales Director login) opens an Inbox conversation with the Sales Director, so questions about goals, leads or support stay in the portal. Each advisor plans the month with a simplified, plain-language version of the Sales Director's Monthly Goal Sheet. They enter two things: (1) **last month's results** — leads, re-inspections, appointments and proposals, then a row of boxes **for each service** (termite, pest control, lawn & shrub, rodent, wildlife, one-time services, mosquito and other): **dollars proposed, dollars sold and units sold**; and (2) **this month's sales goal and number of workdays**. A sale with two services counts one unit on each. Proposals and the per-service boxes **fill in from SmarterLaunch** (and the WorkWave Sales Center history for November) when last month has data: a second proposal to the same customer in the month counts once, at the larger offer; proposals deleted in SmarterLaunch are left out; and a bundled sale SmarterLaunch didn't price service by service keeps its dollars on a **Not split by service** line (its services still each count a unit) — the advisor can move those dollars into the right boxes. Every number can be corrected. The portal instantly works out the advisor's own numbers — overall close rate, **average job value** (all dollars sold ÷ all units sold), **termite close rate** (termite dollars sold ÷ termite dollars proposed), **average termite job** (termite dollars ÷ termite units), a close rate and average for each service, proposals per lead and dollars proposed per proposal — and the daily game plan needed to hit the goal (from the all-services close rate) — sales per day, proposals per day and per month, and leads per day and per month. Sheets saved before the per-service boxes show their pest-control and termite figures in those rows. When the plan isn't realistic, the page flags it so the advisor can adjust the goal or raise their average job value by cross-selling.

The sheet leads with a **pace speedometer**: it shows the advisor's **projected month-end close next to their goal** and colors the gauge, the goal slider, and the progress bars by **real on-track pace** — the projection measured against the goal — on a red-to-green signal. The projection is built from the dollars actually closed so far this month (extrapolated to a full-month run-rate and blended with last month's close), so **dragging the goal slider higher does not turn the bar green** — only real closed dollars relative to the goal move the color. Until the sales system is connected and closed dollars are flowing, the gauge sits in a neutral "Awaiting results" state rather than showing a green or red reading. Close rates from last month are shown as rings so the advisor's strengths stand out.

If the Sales Director has **proposed a goal** for the advisor (see the Sales Director section below), it appears here as a banner: the advisor can **Accept this goal** to adopt it, or simply set their own target with the slider — nothing changes until the advisor chooses.

The same page shows the advisor's **live funnel** — **Leads → Proposals → Closed $** — with each stage drawn as a bar against its goal and a marker for where they should be at today's pace, plus a plain-English read on where the funnel is leaking (for example, plenty of leads but too few proposals points to the consultation; enough proposals but a low close rate points to pricing or follow-up). Advisors also see their ranks, earned badges, and the branch closed-$ leaderboard, and can tap **✨ Coach** for an AI read on their month and what to focus on next. The funnel comes straight from SmarterLaunch, refreshed every hour during the business day: **leads** are proposals created that month, **proposals** are proposals sent, and **closed** is the agreements signed that month — counted in the month they were signed — shown as **first-year revenue** (one-time plus the first year) with **annual revenue** (the recurring amount per year) beside it. The only numbers anyone types in are the monthly targets on the goal sheet.

**Sales Director — Sales Team hub (`Sales Team`).** The Sales Director oversees every service advisor across all four branches, much as a branch manager oversees their team: a roster showing each advisor's monthly goal, required sales-per-day and leads-per-day, and whether their goal sheet is set, with a branch filter and a link into Sales & Attrition. The director can open any advisor to review or set their goal sheet. **My Team** (in the director's menu, and the **My team** card at the top of the Sales Team page) lists every current service advisor at every branch, the same way a branch manager's My Team lists their people. Each card shows the last 90 days at a glance (write-ups, coaching notes, call-outs, late / left early / half days, recognition, open reminders) and the latest entry, with buttons to **Open profile**, go straight to **Coaching or write-up**, or **Log a call-out**. On the profile the director logs **coaching, warnings and write-ups, recognition, accidents, call-outs and tardies, other notes and reminders**, the same tools a branch manager has. The advisor's branch manager can still log on them too, from My Branch → My Team. Former employees never appear. On an advisor's sheet the director can also **propose a goal alongside the advisor's own** — a non-destructive suggestion that never overwrites what the advisor entered. The advisor sees the proposed figure on their My Sales Goals page and accepts it (or sets their own); a status chip on the sheet shows whose goal is in force — **Advisor set**, **Director proposed**, or **Agreed** — and the director's sheet, like the advisor's, colors the proposed-goal slider by the advisor's real projected pace so the director can see at a glance whether the proposal is realistic. The hub also carries a **leaderboard** (leads, proposals, and closed $ each ranked on their own), a **most-improved** callout, a **"This month's funnel"** table showing each advisor's leads, proposals, deals, first-year $ and annual $ from SmarterLaunch (no longer entered by hand — only targets are manual), and a **"Funnel health" matrix** that flags, per advisor, which stage is the bottleneck. **AI team briefing** gives the director an AI summary of the whole team and where to steer it. Until SmarterLaunch is connected the director can **load or clear sample data** from this hub; **once SmarterLaunch is connected the lead views switch to the live feed automatically and the "Load sample data" button disappears** (a one-time "Clear leftover sample data" remains so any sample rows can be wiped at cutover). The hub opens on the current month; a **Month** dropdown looks back at any earlier month. Every month has a **Goal vs. actual** table — each advisor's goal sheet (goal $, and leads / proposals / deals against their goals) beside what SmarterLaunch says actually happened (first-year $ and % of goal, annual $), with a result for each advisor (**Hit**, or **Missed by** the shortfall, for a past month; on pace or behind for the current month) and a team total. Looking back hides the live-only parts (the action queue, follow-ups and outstanding agreements). The hub also shows **Agreements** for the month — signed agreements with first-year and annual revenue, and outstanding agreements (sent, not yet signed or expired) with their quoted value, age and how many expire within 14 days — per advisor and in total, plus a **follow-up list** of the oldest and soon-to-expire outstanding agreements by customer. Below it, **Other sales** shows agreements sold by technicians, branch managers and leadership, by seller and branch. Other sales and the follow-up list are for the Sales Director, admins, super admins and branch managers (every branch) only — **service advisors never see them**, so advisors compete as a team without seeing opportunities they weren't brought into. **November 2026 includes WorkWave Sales Center sales.** Sales closed in WorkWave Sales Center in November before the switch to SmarterLaunch are loaded from the Sales Center export and count in November like signed agreements (deals and first-year $, by seller and branch). They are tagged **WorkWave Sales Center** wherever they appear, are dated November 1 (the export carries no close dates), and count as closed sales only, not as leads or proposals. They cannot be edited on the page. Super admins also see **SmarterLaunch sellers to match**: anyone selling in SmarterLaunch whose name doesn't match an employee profile; pick the person and their sales count for them. Admins and super admins see the same hub.

**Sales scorecard (`Sales Team`).** Below Team attainment, the hub shows a **Sales scorecard** for the selected month. **This year vs. last year by branch** shows, per branch and for the company: the **sales team goal** (the sum of the branch's service advisors' goal sheets), what the service advisors have **signed** month to date, and **% of goal** — advisors' sales against advisors' goals, colored for how far into the month it is (green at or above that share of the goal, amber below); then **all sales signed** (adding technicians, managers and leadership), **last year** over the same days from the same SmarterLaunch and Sales Center records, and **% of last year**. A service advisor's sales count for the advisor's own branch (the branch on their profile), the same branch their goal counts for, even when the proposal is filed under another SmarterLaunch location; other sellers' sales count by the SmarterLaunch location. Canopy holds sales history from November 2026, so earlier months read **Data unavailable**, never $0, and the company total is never built from only some branches. The branch's MBR new-sales budget is shown for reference only. **By branch and company** and **By salesperson** show proposals sent this month, how many of them are signed (the **closing %**, which rises as late signatures come in), agreements signed, first-year $, **average sale**, how many signed agreements were **bundled** (two or more lines of service, for example pest and lawn) and how many of this month's leads have **no referral source** entered. **Services sold** shows the lines of service and the individual services on this month's signed agreements, and **Who is bundling**. **Referral source** lists this month's SmarterLaunch leads by the referral source entered in SmarterLaunch, with **Not entered** flagged, and (for the Sales Director, admins and branch managers) the leads that are missing one, so the advisor can fill it in in SmarterLaunch. A referral source already captured is kept when a later SmarterLaunch update arrives without one. Service detail comes from each proposal's service plans in SmarterLaunch and fills in as the sync re-reads proposals; agreements without it are counted separately.

**What service advisors see on the Sales Team hub.** Service advisors see their own goals and actuals and every other service advisor's, at any branch — goal vs. actual, the leaderboard, funnel health, agreements, the advisors' combined target and team attainment, and the scorecard's salesperson table, services and referral counts. They do **not** see branch or company totals (the year-to-date closed and open pipeline tiles, the branch closed column, the scorecard's branch and company tables), branch budgets, customer names, or sales by anyone outside the sales team (technicians, managers, leadership). Canopy's answers follow the same rule. Branch managers, the Sales Director, admins and super admins see everything, for every branch — a branch manager opens the hub on **All branches** and can pick any branch or any advisor (read-only).

**Weekly sales agenda (`Sales Team → Weekly agenda`, or `Weekly Agenda` in the Sales Director's menu).** Every Thursday at 7:00 AM Eastern the portal builds one team agenda for the Sales Director's weekly meeting with the COO and Chief of Staff, using month-to-date SmarterLaunch deals and each advisor's monthly game plan. It opens with any coaching actions still open from earlier weeks, then a team summary, the advisors who need attention, and a scorecard for each advisor: game-plan targets against month-to-date results and the remaining gap; leads run, wins, losses and close rate (with the counts behind it); booked value, recurring and one-time amounts, average and median sale and the largest deal's share; what changed since last Thursday; open quotes; and the advisor's cross-sell, networking and drop-off plan with any logged outcomes. Numbers are frozen when the agenda is built so past meetings stay reproducible; anything without a data source says **Not tracked**, and a missing target says **No target set**. The Sales Director adds what explains the results, coaching actions (owner and due date), and any decision needed, then clicks **Submit for review**; the COO and Chief of Staff are notified and can **Mark reviewed**. **Refresh numbers** updates a draft without touching notes, **Reopen** unlocks a submitted agenda, and **Print** produces the same agenda with the notes. Coaching actions stay on every later agenda until marked done or dropped.

**Lead heat map (where leads are).** Both the director hub and the advisor page carry a **lead heat map** — a visual of where leads are coming in geographically, with each neighborhood/zip drawn as a density blob **color-coded by funnel stage** (lead → proposal → closed). Tap an area for its breakdown (counts by stage, close rate, and dollars). A **date-range control** sits above the map — **This month · Last month · Year-to-date · a custom range** — and a **stage filter** isolates a single stage so the director can see pending leads by stage. The director's map is **company-wide** (and respects the branch filter); each advisor sees **only their own areas**, highlighting the neighborhoods that perform best for them so they can target those more often. **AI heat-map insight** reads the map and names the densest, highest-closing areas to concentrate on — company-wide for the director, personal for the advisor. Map tiles aren't used (no live map service is connected); the density view is drawn from the lead data itself and works offline.

**Lead source performance (which sources work best).** Below the map, a **lead source performance** board breaks leads down by where they came from — **BNI networking, customer referrals, inbound Google/web, website form, other** — showing volume, close rate, and closed dollars per source. It also calls out the key split: **company-provided leads vs. leads the advisor generated themselves**, and how each bucket converts. The director sees this across the company; each advisor sees their own. **AI source insight** summarizes which sources to lean into. Until **SmarterLaunch** is connected this runs on sample data; once it's connected, real leads flow in automatically — each SmarterLaunch proposal becomes a mapped lead (its stage, source, assigned advisor, branch, address and value) via an hourly sync during the business day — and the heat map and this board show the live feed instead of the sample data.

**Quarterly Sales Director Review (super admins only).** The Sales Director reports to the COO, and each quarter the COO completes the Director's review at **Scorecards → Sales Director** (`/management/scorecards/sales-director`). Only super admins can open, fill, and release it — it is not listed under Sales Team — and the COO gets a standing reminder for about three weeks after each quarter ends. The review is built on the **hard branch sales numbers** from the Director's bonus structure. The top table groups each focus branch (Stuart, Naples, Orlando) with its months underneath. Each month shows the $50K monthly minimum against actual Total Branch Sales, a **Yes / No** "met target" toggle, and the bonus that month earns (1.5% at $50K+, 2% at $65K+, 2.5% at $80K+). The quarter's bonus totals automatically. Vero Beach is shown for context but is excluded from the bonus. Below that, the reviewer scores four role intangibles (team build-out and rep ramp; pipeline, forecasting and accountability; team training, education and culture; pricing discipline and sales mix) as **Strong / On track / Needs focus** with a note. Then come the notes (strengths, areas to improve, next-quarter goals, COO summary), the overall rating, and the reviewer's typed signature and date. Edits save as you go — to your account as well as your browser — so you can start the review on one device and finish it on another.

When it's ready, tap **Release & email**. The portal saves the review, signs it for you as reviewer, and emails the Director a secure link to read it and **e-sign** (no login needed). The review then **locks**. The page shows that it's awaiting his signature, the sign link (copy it and send it yourself if the email didn't go), **Resend sign link**, and **Reopen to revise**. Reopening returns it to draft and stops the old link; releasing again sends a fresh one. When the Director signs, the review is **filed to his personnel record**, and HR plus the super admins get a completion notice with the bonus to pay on the next payroll. His signature confirms receipt and discussion, not necessarily agreement.

**Scorecards overview (super admins).** **Scorecards** opens on an **Overview** of every quarterly review for the selected quarter — the four branch-manager scorecards and the Sales Director review — each with its status (*Not started*, *In progress*, *Awaiting signature*, *Signed*), score, bonus, and a link to open it, plus the total bonus to pay on signed reviews. The **Branch Managers** and **Sales Director** tabs open the reviews themselves. New-hire 30/60-day reviews stay under **People → Reviews**.

**Access.** A service advisor is anyone with the **Service Advisor** access level (assigned in People). Advisors see their own sales dashboard and goal sheet, Weather, and the everyday self-service pages — Employee Hub, My Profile, HR & Support, My Training, My PTO, Messages, Company Bulletin, Groundwork, the Org Chart, Uniform Guidelines and Ask Canopy. Advisors can also **view** the **Sales Team** hub — the whole advisor team across all four branches: team attainment, team agreements, the leaderboard, and each advisor's funnel and pace (not Other sales, branch sales totals or the customer follow-up list) — and the **Cancellation Center** for their own branch (the same view a branch manager has). Both are read-only. On the Sales Team hub advisors do not see the Sales Director's coaching queue or follow-ups, and they cannot open another advisor's goal sheet (it holds that advisor's private notes to the director); their own name opens their own page. They do **not** see branch KPIs, inventory, fleet or executive reports. The **Sales Director** access level grants the cross-branch hub; a full admin already has it. Assign these on the org chart / employee profile like any other access level.

**Adding a person, their login, and where they sit (People / HR → Org chart → "Edit structure & access").** A super admin manages the whole structure from the org chart:

- **Manager / reporting line.** Each person's **Reports to** selector sets who they report to; their *team* is everyone beneath them on the chart (this is what the team-scoped **Admin** access level can see). You can't create a loop (report to yourself or to someone already on your team).
- **Access level.** For anyone who already has a sign-in account, the **Access** selector sets their level. Only a super admin can change it.
- **Grant a login to a new hire.** A brand-new employee added in People has a profile but **no sign-in account** — their card shows **"No login."** Pick a level under **Grant login** and the portal creates their account at their work email, linked to their profile, and **emails them a one-time link to set their own password** (there is no shared starter password any more). The card then shows their new access level.

**Signing in and passwords (everyone; super admins manage — updated December 28, 2026).**

- **Your password is yours.** Nobody — not IT, not a super admin — ever sees it. It must be at least **10 characters** (a short phrase such as three words and a number works well) and can't be your email name, a common password, or the old shared starter password. Change it any time at **My Account** (footer link).
- **First sign-in.** A new login gets an email titled with a **Set your password** link. Open it on your phone or computer, choose a password, and you're signed straight in. The link works **once, for 72 hours**.
- **Forgot it?** On the sign-in page tap **Forgot password?**, enter your work email, and use the reset link that arrives (also once, 72 hours). Setting a new password signs you out on every other device.
- **Too many wrong tries.** After **5 wrong passwords** in a row the account locks for **15 minutes**. Wait, use **Forgot password?**, or ask a super admin to unlock it.
- **Temporary password.** If a super admin gives you a temporary password, you'll be taken to **My Account** as soon as you sign in and must choose your own before going anywhere else.
- **Super admins (Chris, Julie, April) manage sign-ins** at **Settings & Admin → Users & Access → Sign-ins & passwords**: each person's status (own password · hasn't chosen one yet · still on the old shared password · locked), last sign-in, and any open link. Actions: **Email setup/reset link**, **Copy link** (to text it when email isn't an option), **Unlock**, **Change email**, **Sign out everywhere**, and **Deactivate/Reactivate** (in the list below it). Every current employee profile gets a sign-in automatically (on adding the person, on pre-hire approval, when an email is added to the profile, and in a daily check) — except when the profile has no company email. Anyone left without one is listed under **People without a sign-in** on the same panel: **Create login** saves their company email to the profile, sets their access level and emails their setup link. Anyone still on the old shared password can be sent setup links in bulk, and the shared password can be turned off for all of them at once. A **Recent sign-in activity** log records every link, reset, lock and change. Only super admins can set a temporary password or reset someone else's password — from Users & Access or the employee profile's **Login & password** card. The old Login Audit screen is retired and now opens Users & Access.

> To add the person first, use **People / HR → + Add employee** (name, work email, role/title, branch), then grant their login and set their reporting line on the org chart. Example: a **Customer Service Representative Coordinator** is added with **Admin** access (team-scoped — they see only their own CSR team), reports to the Director of HR/Admin Affairs, and the CSRs report to the Coordinator.

**Birthdays & work anniversaries (and the day-of celebration).** On the employee profile (**People / HR → open a person → Contact → Edit**) the **Birthday** is entered as three dropdowns — **Month / Day / Year**. The **year is optional and HR-only**: it is stored and shown **only on this HR profile** (as the full date, e.g. "Jun 1, 1975"), and never appears on a manager's team view, on the company bulletin, or in any celebration. The month and day feed the company birthday calendar.

On the day itself, CanopyOS celebrates automatically (all timed to Eastern Time):

- A **celebration banner** featuring **Buzz** (our mascot) appears at the top of the person's profile — both the HR profile and a manager's team-member profile — on their birthday and on a work anniversary of one year or more. A small Buzz marker also lights up next to their name on the **org chart** and the **My Team** roster.
- A **shoutout** is auto-posted to the **Company Bulletin** (birthday or "<N> years at Clements"), and it shows on the bulletin calendar.
- The person's **supervisor** (whoever they report to on the org chart) gets a heads-up in **Messages/Inbox** suggesting they take a moment to recognize them.

Each of these fires once per person per year — nothing is duplicated if the daily job runs more than once. All of it runs off the month and day only; the birth year is never used.

**Company Bulletin — posting, photos and removing.** Super admins, admins and anyone granted **Company Bulletin · Post & manage** in Access Rights can post. Open **Company Bulletin** and tap **New post**, or **+ Event** on the calendar for a holiday, closure or company event. Add a title, then tap **Add photos** to choose from your photo library or computer, or **Take photo** to use your phone's camera; on a computer you can also drag photos into the box. You'll see each photo before you post. A post holds up to six photos and the first is the cover (**Make cover** changes it); a calendar event holds one. Photos are resized automatically, and iPhone photos are converted automatically in Safari. If a photo can't be used, the screen tells you why and which types work (JPG, PNG, WebP, GIF; HEIC through Safari). To take something down, tap the trash icon on its tile, **Remove** on its calendar line, or **Remove** at the bottom of the post, then confirm. It disappears for everyone, but the record and everyone's acknowledgments are kept.

## Cancellation Center

**Cancellation Center (`Company → Cancellation Center`; branch managers find it under My Branch).** One place to see which customers cancelled and where the losses cluster. It reads two PestPac reports: the **Gain & Loss Report** (which services cancelled and their value) and the **Service Setup List** (the cancel reason for each).

- **Who sees it.** Super admins, admins and branch managers. A branch manager sees **only their own branch**; admins see all four and can switch.
- **Loading a month (admins).** In PestPac run **Reports → Gain & Loss** for **one calendar month** (month-to-date is fine), **sorted by Branch, Route**, and save it. For reasons, also run the **Service Setup List** with **Start Cancel Date** and **End Cancel Date** set to the same dates. Any sort order and column layout works, as long as it includes Location, Branch, Service, Tech 1 and Cancel Reason; the portal reads the columns by their headings. Upload each the same way — the portal recognizes which report it is. At the bottom of the Cancellation Center, under **Upload a month**, choose the file. The portal shows the date range, the count and dollars by branch, and whether the rows match the report's own totals. Tap **Save this month**. Uploading the same report for the same month again **replaces** that report's month, so you can re-run them as the month fills in. A report that spans more than one month, or is grouped by technician, is refused with instructions to re-run it.
- **Reading it.** Start with the **branch cards** across the top — each shows that branch's lost value and a ring for how it's tracking against its cancellation budget. Tap a branch to focus the whole page on it (branch managers are always on their own branch). Below them, **What stands out** cards (top reason, hardest-hit route, accounts that cancelled more than one service, first-year cancellations) take you straight to those accounts. The charts — lost value by branch or route (colored by division), cancel reasons, top service types, customer tenure and account value — are all clickable: tap a column, color or slice to filter everything else. The **heat map** crosses branches (or a branch's routes) with reason, division, service type, tenure, account value or city; darker squares are bigger losses, and tapping one lists those accounts. Filters show as chips above the **account list** (search, sort, **Download CSV**); tap a chip's × to remove it.
- **Budget vs actual.** Each branch card measures cancellations against that branch's monthly cancellation budget — the same 2026 targets your quarterly scorecard uses. While a month is still open the budget is pro-rated to the report's end date ("pace"); the ring shows actual as a percent of pace and turns red past 100%. Lower is better. Further down, a by-month chart shows the year's cancellations against budget for the branch you're viewing.
- **Check against the MBR.** When that month's Monthly Board Report is in the portal, the page compares its cancellations line to this report branch by branch and shows the variance. A month-to-date report will read low until the month closes.
- **Also cancelled.** Cancelled setups on the Service Setup List that aren't on the Gain & Loss Report (invoice and yearly-renewal setups) are listed separately and are not counted in lost value.
- **What it doesn't have.** Neither report carries the **date** each cancellation happened, so it doesn't appear. "Lost value" is the report's Loss Value for the service; "technician" is whoever holds the route.

## Org Chart & Directory

> **Portal (v1).** The **Org Chart** is a company-wide reporting chart and people
> directory, open to **everyone** from the **Org Chart** button in the top bar
> (`/org`). It draws the real reporting structure as a **family tree** — each
> person's direct reports sit **side by side beneath them**, connected by lines, so
> the chart **branches out across the width of the screen** rather than running
> down a long list. On a phone it stacks into a simple indented list instead.

**Finding someone.** Use the search box to look up a person by **name, route
number, service, or branch** (for example "route 42", "bees Naples", or a name),
and the **branch** and **service** filters to narrow the list. Large teams start
**collapsed** (a "N reports" chip) so the whole company fits on screen; open one
with its chip, or use **Expand all / Collapse all teams**.

**Opening a card.** Each card starts collapsed, showing the person's name, title,
branch, and **route number**. Tap **Expand** to see the saved details — earned
**certifications**, the services they're **approved to do**, their **corporate
role** (*what they do* and *when to go to them for help*), any service notes, their
**scheduling rules**, and their **latest note**.

**Keeping a card current.** **Every staff member can edit cards — except field
technicians**, who see the chart read-only. Expand a card and tap **Edit details**
to set the **route number**, **approved services**, the role's **what-they-do** and
**when-to-go-to-them** lists, **how to reach** them, **service notes**, and the
**service** and **personal scheduling rules**, then **Save** — the change shows
everywhere at once, and you can revise or clear any field the same way. The role
and operational fields also appear on the person's profile (under **Role &
responsibilities** and **Operational profile**); edit them from the org chart.

**Moving people around (super admins only).** Chris, Julie, and April can tap
**Edit structure** above the chart to turn on move mode. Each card then shows who
the person reports to and a **Change supervisor** button: tap it, search for the
new supervisor (or choose **Top of org** for no supervisor), and you'll get a
**confirmation pop-up** before anything saves. Saving updates that person's actual
profile — their **supervisor** and the **team** they're on change right away, shown
on their profile under **Reporting line**. Anyone without a supervisor is flagged
with an amber **No supervisor** tag and a count, so they're easy to find and place.
You can't create a loop (someone on a person's own team won't appear as an option).

**Employee notes.** Each person has an attributed, timestamped **note log** on
their HR profile (**People / HR → the person → Employee notes**). Managers, HR,
and leadership can add notes; every note is stamped with the author and the
date/time and is kept permanently — to correct something, add a new note rather
than editing an old one. The newest note also appears on the person's org-chart
tile, with a link through to the full log.

The HR console's **Org chart** (People / HR → Org chart) shows this same chart,
plus a **Structure & access** tab (super admins only) for setting reporting lines,
assigning access levels, and granting a login — see *Adding a person…*.

## Hiring / Onboarding

> **Portal (v1).** Hiring and onboarding now run in the portal. **Hiring / ATS** lets HR post jobs, move candidates through the pipeline (applied → screening → interviewing → offer → onboarding → hired), and assign interviews with required digital **scorecards**. Every open job now has a **public application link** (a "front door"): each job detail page shows two copyable links — one for the **Indeed** ad and one for the **company website/careers page** — that lead to a clean, branded, no-login apply page for that role. When someone applies, a candidate is created automatically in that job's pipeline (stage **Applied**), their résumé is stored, their **source** is tracked by channel (Indeed vs. Company Website), the applicant gets an automatic confirmation email, and HR plus the job's branch supervisors are notified. A public **careers page** at `/careers` lists all open roles for the company website to link to. When a candidate reaches the offer/onboarding stage, the **online onboarding** portal takes over — the new hire completes paperwork through a personal link, including a typed-signature **acknowledgment of the Employee Handbook**. New hires also receive **30- and 60-day reviews** in the portal. Each review uses a **role-specific form** — Technician, Service Advisor, CSR, Branch Manager, or Corporate Employee — chosen automatically from the new hire's access level, with **Corporate Employee as the catch-all** for anyone who doesn't fit the other roles (coordinators, directors, marketing, chief of staff, and other corporate staff). HR can pre-approve the auto-selected form or change it at any time from a dropdown on the review. When the mark approaches, the portal **auto-assigns the review to the new hire's direct supervisor** (whoever they report to on the org chart) and notifies the supervisor and the employee; if the role or supervisor can't be resolved, it lands in **HR → New-hire reviews** for HR to assign. Supervisor and employee complete it together and both e-sign, then it returns to HR for final approval. **Each person must answer their own questions before they can sign** — the portal disables the Sign button (with a reminder) until the reviewer's questions, or the new hire's questions, are all filled in. If the new hire isn't on-site, they get a **secure emailed link** where they can fill in their own questions and e-sign remotely (no login needed). If HR ever **reopens a review** (clearing the signatures to fix something), the portal **automatically re-invites both the reviewer and the new hire to redo and re-sign** — the reviewer in-app and by email, the new hire through a fresh emailed link — so a reopened review is never left stranded. When a review is **revised after it was signed**, the updated version goes out automatically to **both the employee (to re-sign) and the HR director** (for re-approval). These administrative controls — assign/reassign, **resend the employee their copy to sign**, reopen/revise, recreate, dismiss, and **final approval** — are available to the **HR director and any super admin** (Chris, Julie, April), so review management never waits on one person; the assigned reviewer can also resend an employee their copy. If someone didn't receive their review to sign, open it and use **Resend to employee** (or the Resend action on **HR → New-hire reviews**) to re-send their secure signing link without disturbing any signatures already on file. **Postponing a review:** on **HR → New-hire reviews**, next to *Reassign & notify*, use **Reschedule** to set a new due date for any review — for example when an employee is out on prescheduled leave — so it no longer reads *overdue*. The roadmap and email templates below remain the reference for the human steps.
>
> **Portal — onboarding handoff & notifications.** When a candidate **submits** their onboarding packet, HR is now notified both by email and in the portal **Inbox** (previously the packet just sat in "submitted" with nothing alerting HR). On **Approve & convert**, the new employee is created *and* the **onboarding course set** is auto-assigned to them, so their training checklist is populated from day one. The pre-hire page then offers a one-click **"Grant login & send welcome"** (pick an access level): it creates their login at the shared default password, re-checks the onboarding courses, and sends a welcome by email + Inbox with sign-in details. Note: the drug-screen, background-check, and policy consent steps still carry **placeholder legal language** — HR/counsel must finalize that text before using the packet for a real hire (the portal flags this to HR on the invite screen and to the candidate on the step until the packet is marked final).
>
> **Portal — handbook re-acknowledgment reminders.** On the **Handbook acknowledgments** roster (People / HR), each person who hasn't signed the current version has an **Email reminder** and **Copy link** action, and a **Remind all outstanding** button handles everyone at once: employees with a login get an in-app Inbox nudge to open and sign the handbook; those without a login get a one-time signing link emailed.

> **Portal (v7) — the applicant pipeline.** The job container (**People / HR → Hiring / Jobs → open a job**) now groups every candidate under the stage they're in — **Applied · Screening · Interview · Ranked · Selected · Pre-hire** — with a retained **Excluded** section beneath. HR drives the pipeline across all branches; the supervisor HR assigns to a job works only inside that job.
>
> - **Shortlist & screen.** On an applicant, HR clicks **Shortlist → Screening**. **Request screening call** emails the candidate your Google **Appointment Schedule** booking link (set it once on the Hiring / Jobs page — in Google Calendar, *Create → Appointment schedule*, then paste the public link; no third-party scheduler). HR records **screening notes** and marks the call **complete** on the candidate, then **Advance → Interview**.
> - **Interview handoff.** On the job page, HR picks the **interviewing supervisor** and an **interview deadline**. Every candidate in the Interview stage is handed to that supervisor (who gets container access), and the supervisor is notified with the candidate list and the deadline. The supervisor **logs the confirmed interview time** on each candidate and completes the **standardized interview questionnaire** (the same scorecard: eight competencies, a recommendation, and a summary). If the deadline passes with interviews unlogged, the job is flagged.
> - **No-show / exclude.** Excluding a candidate is **never a delete** — it's a retained, reason-tagged archive. The exclude control shows only the reasons that fit the current stage (application vs. screening vs. interview; the interview set includes **No-show**). "Other" needs a note. Everything cut lands in the job's **Excluded** section and the global **Excluded archive** (Hiring / Jobs → Excluded archive), with the reason, the stage it was cut at, the date, and who did it. HR/admin can **Reactivate** anyone back into a chosen stage if a pick falls through.
> - **Ranking → selection.** After interviews, the supervisor submits a **forced ranking** (top 3 required; no-shows must be excluded first). Submitting notifies HR, the CEO, and the supervisor, and opens a **48-hour selection window**. HR then **selects the finalist** — the other ranked candidates are automatically excluded ("Not selected"), kept **warm**, and sent a warm rejection email inviting them to reconnect about future roles. HR reaches out to the finalist directly, then clicks **Move to pre-hire**, which starts the existing online-onboarding packet (the pre-hire boundary; onboarding paperwork continues as described above).

> **Portal (v8) — the editable Hiring Template Library.** The interview questionnaire and the HR screening-call script are no longer hard-coded — HR/admin build and edit them in the **Hiring Template Library** (**People / HR → Hiring / Jobs → Template Library**). Templates come in two kinds — **Interview** and **Screening call** — and are assignable by role/worker type (Pest Technician, Sales/Service Advisor, Service/Branch Manager, CSR, or a general default).
>
> - **Starts stocked.** The library ships with off-the-shelf, best-practice templates for each role plus a general **default** of each kind, and a categorized **question bank** to browse. These are the starting point — HR edits, adds, duplicates, or deactivates freely (nothing is ever hard-deleted; a retired template just goes **inactive**).
> - **Build a template three ways.** In the template editor, add a question **(1) from the off-the-shelf bank** (browse by category/role and insert), **(2) custom** (type your own; choose the response type — 1–5 rating, yes/no, free text, or a basics Yes/No/Unsure check), or **(3) with the AI assistant** — *Draft with AI* opens a helper where you describe the role and what you want to assess (or paste a rough question) and it returns polished, role-grounded, legally-mindful suggestions to insert and edit. Reorder questions, edit inline, and delete. **AI drafting needs the Anthropic key configured (in Vercel); the off-the-shelf bank and custom questions always work without it.**
> - **Assign to a job.** On the job page, **Hiring templates** lets HR pick the interview + screening template for that job (or leave on **Auto** to use the role-matched template, then the default). The supervisor **interview questionnaire** and the HR **screening call** then render the assigned template's questions. Already-completed scorecards keep rendering exactly as saved.
> - **Who can edit.** Only HR/admin manage templates and use AI drafting. The interviewing supervisor still only **fills** the assigned questionnaire inside their job container — they never edit templates.
> - **Legally mindful.** The AI assistant is instructed to keep questions job-related and behavioral and to **avoid protected-class / ADA-risky wording** (no age, disability/health, family status, etc.); it assesses job requirements by condition ("this role requires lifting ~50 lb… with or without a reasonable accommodation") rather than probing health. HR still reviews every question before saving.

## Hiring and Onboarding Roadmap

Job Listing

- Create the job in **Hiring / ATS** (portal). Each job's detail page generates the **public apply links**.
- Post the ad on Indeed.com, using the job's **Indeed apply link** (`?src=indeed`) as the application URL.
- Point www.clementspestcontrol.com/careers at the portal's public **careers page** (`/careers`), or use a specific role's **website apply link** (`?src=website`).
- Applicants who use these links appear automatically in the job's pipeline (stage **Applied**) with their source tracked — no manual entry. Monitor applications and set up interviews from there.

Hiring - Once a candidate has been selected, gather the following information from the hiring supervisor:

- Pay structure
- Start date
- Contact information
- Copy of the applicants resume, and (or) job application
- Any other relevant information - special requests (pre-arranged PTO)

Once you have created an Employment Agreement from the template on the shared drive, send the following documents to the application and use the preapproved verbiage in the body of the email:

Subject: Welcome to Clements Pest Control - Next Steps

Hi [Applicant Name],

My name is [Your Name], and I am the Director of HR & Administrative Affairs at Clements Pest Control. I spoke with [name of hiring supervisor], and we are excited to extend an offer of employment to you!

Please find attached the necessary documents for your review and completion. At your earliest convenience, kindly fill out and return these forms.

Once we have received your signed documents, I will provide you with additional onboarding details. This will include setting you up in our payroll system, granting access to your company email, and ensuring you're ready to use our software tools.

If you have any questions or concerns, please don’t hesitate to reach out to me via email or phone at (772) 562-6450.

We look forward to welcoming you to the team and are excited about your journey with Clements.

- Employment Agreement & Non-Solicitation Agreement (combined)
- Drug Free Workplace Acknowledgement
- New Hire Qualification Questionnaire

Once the applicant has signed all necessary documentation and confirmed a start date, have the appropriate company representative counter-sign. Then save the executed version of the documents in the applicant's personnel folder on the drive.

Onboarding: At this point, we move from “hiring” to “onbaording”. As part of the onboarding process, you will need to set up the following log in credentials for the new hire:

- Corporate email account & password
- Company issued phone (if needed)
- Pestpac user (set up in Employee Lookup Tables)
- Pestpac Mobile 3 login credentials
- Employee credentials for Paychex Flex

Once these credentials are created, send an email to the new hire’s personal email address with the following

- Information on how to set up the digital accounts listed in the section above
- Fillable_Clements - New Hire Onboarding Form
- Uniform sizing

Two business days prior to the new hire’start date, send a final confirmation email confirming their start date, arrival time, and who they will be training with in the field on their first day. Also mention the fact that they will be responsible for completing their online training. Us the email template below for reference:

Subject: Confirmation of Start Date and Training Details

Hi [Name of New Hire],

I’m following up to confirm your start date: [Day of Week, Date (e.g., Monday, February 3rd)]. Please plan to arrive at our office located at [Branch Address] between 7:45 - 8:00 AM. You will begin your training with [Training Supervisor/Technician's Name].

After your field training, we’d like you to start your daily online training (plan for 30 mins per day). You can access this by opening the email sent to your corporate email address. Online training can be completed on your mobile device. If you prefer working on a larger screen, a laptop can be provided to you.

We recommend completing one session each day before leaving the office. Your progress will be logged and tracked by our team, and upon completing both your online and field training, you will receive a certification of completion.

If you have any questions or need additional information, please don’t hesitate to reach out. We look forward to seeing you soon!

Post Start Date Follow Up

As the Director of HR & Admin Affairs, it is not your responsibility to manage the new hire’s training. That said, we ask that you provide oversight and track the progress of their onboarding efforts.

If you find that they are not completing online training each day/ week, or they fail to set up or monitor digital accounts (pestpac mobile, email, etc), please notify their supervisor and the Director of Field Operations for immediate corrective action.

## Onboarding Process for New Technicians

All new hires, regardless of their branch, will come to home base for 3 days of training. We will have a designated technician (PC and L&O) that the new hire will ride along. This tech will be showing every step of the processes, and filling out a check list that will then be signed off on at the end of each day.

i. Day 1

1. 9:00 AM - Report to Home Base

2. 9:15 AM - HR Orientation

a. I-9

b. FDACS App

c. Employee Handbook/Discussion

d. Digital set up (phone, email, PP)

3. 10:30 AM - Manager Ride Along - Jason

a. Train on specific treatments

b. Show Clements expectations

c. Get familiar with home base

4. 11:45 AM - Lunch (on us)

5. 2:00 PM - 2:30 PM - Arrive back to base

a. Classroom review with manager and Dir of Field Ops - overview of what was discussed in the field

ii. Day 2

1. 8:00 AM - Report to Home Base a. Tech training ride along (goal - practicing the treatment and following treatment checklist)

2. 11:30 PM - 12:00 PM - Lunch (on us)

3. 2:30 PM - 3:00 PM - Arrive back at Home Base

a. Classroom review with Dir of Field Op’s and Training Tech- overview of what was discussed in the field - vehicle and equipment overview/standards

iii. Day 3

1. 8:00 AM - Report to Home Base a. Tech training ride along (goal - practicing the treatment and following treatment checklist)

2. 11:30 PM - 12:00 PM - Lunch (on us)

3. 2:30 PM - 3:00 PM - Arrive back at Home Base

a. Classroom review with Dir of Field Op’s and Training Tech- overview of what was discussed in the field

b. Provide summary of all 3 days

4. 3:30 PM - HR intro to Paychex training portal and any info going back with tech to their branch.

- Ride along goals - training on specific applications, training tech will fill out a training checklist (to be created), vehicle and equipment overview.
- After their time at home base, they will go to their branch for additional training oversight. They will begin their onboarding training once they get back to their branch.
- Once completed with the onboarding training, they will then jump into the monthly training through Paychex.

## Technician Uniform Protocols

As part of the onboarding process, all technicians are given five shirts, five pairs of pants, a belt, a jacket, and your choice between two styles of hats. Each year, every branch is given a designated month where they can place orders for replacing worn out items. Please see your supervisor to find out which month is designated for your branch.

During the annual “ordering period” for your branch, technicians are allowed to replace the following:

- Every year - Up to three shirts, a hat, and a pair of shoes (shoes for lawn techs only)
- Every two years - Belts and up to three pairs of pants
- Every three years - jackets

Wearing a Company Issued Hat

Wearing a hat with our company logo helps to identify you as a member of our team and promotes our brand. If you choose to wear a hat while working, Clements provides you with a choice between a moisture wicking, floppy brim hat that helps protect your skin from the sun, or we also provide trucker style ball caps with netting ventilation. As with all other uniform items, it is not acceptable to wear any other type of hat unless approved by your supervisor. Exceptions may include larger, straw hats that protect from the sun or beanies during unusually low temperatures. That being said, any deviations from company issued attire must be approved by your supervisor.

Tuck in Your Shirt

Your uniform shirt should always be tucked in, regardless of the type of pants you're wearing. You should also wear a belt to hold your shirt and pants in place.

Wearing a Company Issued Belt

Your uniform belt should match the color of your shoes and be the correct size.Once you are issued a gray woven belt by the company, it's important to wear it as it can help to identify you as a member of our team.

Wearing a Company Issued Jacket

In addition to the uniform, a pest control technician may be issued a company jacket for colder weather. It is important to wear the jacket as instructed by the company policy. The jacket should be clean and in good condition. It should also have the company logo or name clearly visible. The jacket should be worn over the uniform, zipped up, and with the hood tucked away when not in use.

Wearing Black Boots/ Sneakers

Footwear is an important part of your uniform. Your shoes should be comfortable, sturdy, and appropriate for the job. Black work boots or black sneakers are acceptable as they are versatile, provide ankle support and are easy to maintain. It is the technicians responsibility to obtain footwear that is approved by the Director of Field Operations.

Non-Company Approved Apparel

It is important to remember that only company-approved apparel should be worn while on the job. Personal clothing items should not be visible while performing pest control services. Wearing non-company-approved apparel may give the impression of an unprofessional image, which could negatively impact the company's reputation. It is important to adhere to the dress code policy and represent the company in a professional manner at all times.

## Rain Day Policy

PurposeTo provide clear guidance on how to manage and reschedule service appointments impacted by inclement weather, ensuring that no services are missed or left unaccounted for.

Policy Overview

When rain or weather conditions prevent you from completing scheduled services, it is your responsibility to promptly reschedule and complete those services in a timely and organized manner.

Rescheduling Guidelines

- Immediate Action
  - Use PestPac Mobile to move affected service orders forward to a future date.
  - Do not leave any jobs on past dates—every missed service must be rescheduled.
- Completion Window
  - All missed services due to weather must be completed within 7 to 10 business days of the originally scheduled date.
- Customer Communication
  - If a customer requires confirmation prior to service, you must contact them directly before rescheduling.
  - If no confirmation is required, reschedule for the next available day you’ll be servicing their area.
- Catch-Up Opportunities You may use end-of-month “extra days” to catch up on missed stops in cases of:
  - Extended rain events
  - Return from Paid Time Off (PTO)
  - Major service disruptions (e.g., hurricanes or other natural events)
- Weekend Work
  - While Saturday work is not required, there may be occasions when you’re asked to work a weekend to help stay on schedule—especially if significantly behind due to weather or other delays.
  - Your flexibility is greatly appreciated in these cases and helps support the team and customers.

### Key Expectations

- No service orders should remain on a past calendar date.
- All missed services should be rescheduled and completed within the same calendar month when possible.
- Maintain clear communication with both customers and supervisors as needed.
- If you need assistance adjusting your route or rescheduling stops, contact your supervisor for support.

Why It Matters

Proactive rescheduling ensures we stay accountable to our customers, prevents service lapses, and helps maintain trust and reliability across all routes.

## Callback Policy

Purpose To ensure timely, consistent, and professional handling of all callbacks in order to maintain high levels of customer satisfaction and service reliability.

### Policy Overview

All callbacks—regardless of whether they are received through the office or directly from a customer—must be responded to by the end of the same business day.

### Procedure for Responding to Callbacks

- Initial Response
  - Attempt to call the customer first.
  - If the customer does not answer, leave a voicemail, send a text message, and follow up with an email.
  - This creates a clear and documented trail of communication efforts.
- Contact Made
  - Once you reach the customer, schedule the callback for a mutually convenient time.
  - Whenever possible, align the appointment with a day you are already scheduled to be in that area.
- Pro Tip: Always review your route and upcoming schedule before contacting the customer so you can offer realistic time slots.
- Scheduling Guidelines
  - Callbacks should ideally be scheduled within 1 to 3 business days of the customer’s initial contact.
  - If the issue is urgent, it should be prioritized and resolved as soon as possible.
  - For routine or non-urgent issues, it is acceptable to schedule several days out, as long as communication remains clear and the customer feels taken care of.

### Communication with the Office

- If a customer contacts you directly (by phone, text, or email), you must notify the office so that an official callback order is created.
- Do not perform any callback unless it can be posted on your mobile app. This ensures all service activity is properly documented, scheduled, and billable if applicable.

### Why Proper Callback Logging Matters:

1. Incomplete Data = Poor DecisionsSome technicians still believe that logging callbacks might be used against them. Let me be clear: that is completely false. Callback data helps us identify trends, evaluate routing capacity, and adjust service protocols. For example, if we’re seeing elevated callbacks for ghost ants during a certain time period, that may signal a need to rotate products or change service strategies.

2. Customer Experience Suffers Without VisibilityIf you perform a callback but don’t notify the office or enter an order in PestPac, we have no record of the service. When the customer calls back frustrated, saying the problem wasn’t resolved or that they haven’t heard from anyone, our office team is caught off guard — and the company looks disorganized.

3. We Have a Follow-Up System That Depends on YouEach week, our operations team follows up with customers who recently received a callback to ensure their issue was resolved. That kind of personal service is what sets us apart from other companies. But we can’t execute on it if the callback was never entered in PestPac.

### Additional Issue: Missed or Ignored Customer Requests

In several cases, we’ve seen the following problematic scenarios:

- A customer calls or texts a technician to request a callback, and the technician doesn’t respond or says they’ll follow up later — but forgets.
- The customer contacts the office instead, and our operations team sends an email to the technician asking them to coordinate a time. The technician never responds to the customer, or makes minimal effort to make contact.

All of these fall short of our customer service expectations.

### Clear Policy Reminders:

- Every callback must be logged as an order in PestPac.If a customer contacts you directly, email technotes@clementspestcontrol.com or call the office and request a callback order be created. This ensures accountability and prevents important follow-ups from slipping through the cracks.
- All emails from the office or customer calls must be acknowledged the same day.Whether it's a customer request, scheduling question, or internal note — your end-of-day checklist should always include reviewing and replying to any outstanding office emails and getting back to customers.

### Non-Compliance Will Result in Disciplinary Action:

Starting now, any technician who:

- Performs callbacks without entering a PestPac order or makes a habit of not communicating with their customers will be subject to the following consequences:
- A written warning issued directly by me
- A mandatory meeting to review the incident with me
- Forfeiture of any monthly completion bonus for six months

## Technician Absence Policy

> **Portal (v1) — call-outs are now logged in Attendance / Call-Outs.** The phone-call
> notification chain below is unchanged (a **call** to the Branch Manager is still required — no
> unconfirmed texts). What changed is Step 4: unplanned absences are now recorded in the portal
> instead of only an HR spreadsheet. On the employee's profile (**People / HR → employee**, or
> **My Team → member** for a branch manager) open **"Attendance / Call-Outs"** and log the
> absence with a **calendar date range** and a **reason** (illness, family illness, family
> emergency, bereavement, physical injury, personal, medical appointment, transportation, no
> call/no show, other). This is **separate from PTO** — there is **no allowance**; it is a
> monitoring record so HR can spot patterns.
>
> - **Branch managers** may log and view call-outs for **their own branch only**. When a branch
>   manager logs one, the portal automatically emails and in-app alerts the **CEO and the HR
>   director** so the office is looped in (this replaces the manual "supervisor calls April" relay,
>   though the courtesy call is still good practice). Admin/HR logging their own do not trigger
>   the alert.
> - **Illness lasting more than 2 days** (employee or family) automatically flags a
>   **medical-note requirement**. The portal tracks only the note **status** — *requested →
>   received / waived* — and **never any diagnosis or medical detail**. Only **HR/admin** can mark
>   a note received or waive it (waive is the FMLA/ADA path). Outstanding notes appear on the
>   profile banner, in **People / HR → Call-out overview**, and as a count badge on the People/HR
>   page.
> - **Physical injury:** choosing that reason requires answering **"Is this related to a
>   workplace accident?"** If **Yes**, link the employee's existing **accident report**; the
>   profile and the accident report then both show an **out-of-work** banner tying the injury to
>   the time off (workers'-comp / OSHA context).
> - **Partial days:** the same card logs a **tardy** (minutes late, optional), **left early** (minutes before the end of the shift, optional) and a **half day** (say which half in the note). Each is a single date with an optional reason and note. Partial days don't count as absent days, need no medical note and send no alert; they show on the profile's attendance history and as amber days on its calendar (call-outs are red).
> - **Corrections:** nothing is ever deleted — edit the call-out to correct it (the record is an
>   HR audit trail).
>
> The **Call-out overview** (People / HR → Call-out overview) is HR's monitoring screen:
> outstanding medical notes, recent call-outs across the company, and a trailing-90-day pattern
> table highlighting frequent call-outs. Step 5 (PestPac schedule follow-up on return) is
> unchanged.

If a technician needs to call out or leave early:

### Defining the Issue

We understand that personal situations arise — illnesses, family obligations, and other unexpected events. That’s part of life. But the issue is not that someone needs a day off. The issue is what happens next, and how poorly it is sometimes handled.

Too often, the operations team only learns a technician is out after a customer calls the office, wondering why no one showed up. This is unacceptable — it makes us look disorganized and unprofessional and damages the trust we work hard to build with our customers.

Step 1: Tech to Notify the Supervisor Immediately

- The technician must notify their Branch Manager (or Assistant Manager if the manager is unavailable).
- No text messages without confirmation. A call is required.

Step 2: The Supervisor Must Ask Two Questions

- Are you able to notify the customers who were expecting you today?
- Can you move your missed work into available dates over the next 5–7 workdays?

If the technician is well enough to make these changes, they are responsible for doing it immediately — not “later,” and definitely not after going back to bed or running errands.

If the situation is an emergency (e.g., sudden illness, family emergency), the operations team will step in to help reassign work and notify customers — but only in those cases.

Step 3: Supervisor to Notify HR Director

- The supervisor (not the technician) must then immediately call the Director of HR & Administrative Affairs (April Williford) to confirm the situation and whether support is needed. If April is unavailable, they are to pass the information to the Ops team, which will notify April, Graham or Chris.
- This ensures that the office is in the loop and can plan accordingly.

Step 4: HR Logging and Broader Team Notification

- The Director of HR & Administrative Affairs will log all such incidents in the technician’s personnel file to maintain accurate records of unplanned absences.
- The Director of HR will then send out an email to all necessary team members, including the COO, DIrector of Field Ops, and the Operations team to ensure all relevant parties are looped in.

Step 5: PestPac Follow-Up

- Upon return, the supervisor must verify that the technician has moved all missed work into future dates within PestPac Mobile.
- If work remains sitting on the technician’s schedule from a missed day, the supervisor will be held accountable.

## Company Vehicles

> **Portal (v1) — vehicle records and logs now live in the Fleet module.** The onboarding checklist, cleaning cadence, maintenance and equipment logs, the inspection form, and the spare-vehicle checklist below are all tracked in **Fleet**: each vehicle has a record, monthly **inspections** are completed and graded in the portal, and **maintenance, fuel, and insurance** are logged against the vehicle. Fleet also has a **document center** (registration, insurance, title) with **expiry reminders**. The procedures below still define the standard; the portal is where the results are recorded.

## GPS / Live Fleet Tracking

> **Portal (v1).** The Fleet module includes GPS tracking that reads from our **Verizon Connect Reveal** telematics account. It shows **near-real-time** vehicle locations — location updates come from each vehicle's most recent Reveal position report, so the map reflects the last reported position rather than a continuous live stream.

- **Live Map** (**Fleet → Live Map**, `/fleet/map`). A map of the fleet with a status-colored pin per tracked vehicle — **moving** (green), **idling** (amber), **stopped** (grey), or **offline** (no report in the last several hours). A summary strip counts each status, and a side list shows every vehicle with its last-seen time, speed, and address; click a vehicle to open its profile. Admins can filter by branch; branch managers see their own branch. The map uses OpenStreetMap.
- **Refresh (admins).** The Live Map's **Refresh** button pulls the latest positions and today's trips from Reveal on demand. (A scheduled sync can also keep it current; positions are stored so the map still loads instantly between syncs.)
- **Per-vehicle location** (on a vehicle's profile, `/fleet/[id]`). A **GPS / Location** panel shows a mini-map of the vehicle's latest position and its trail over the last 24 hours, plus last-seen, speed, ignition, odometer, and **today's trips** (journeys and stops). A link jumps to the Live Map.
- **What it's for.** Dispatch and "where is my crew" questions, confirming a technician is on-site, and reviewing the day's route. It does **not** track what is applied at a stop — chemical usage is never tied to GPS.
- **GPS Analytics** (**Fleet → GPS Analytics**, `/fleet/gps`). *(Portal v2.)* A dashboard of the fleet built from the stored GPS data: a **fleet-status** strip (moving / idling / stopped / offline and the last sync time), **utilization** (active vehicles today, miles today and this week, stop count, average trip length), **exception tiles** for the trailing 7 days (speeding, long idles, after-hours movement, offline devices, out-of-area — each clicks through to the alerts list filtered to that type), and a **per-vehicle rollup** (last seen, today's miles, trips, and any open alert flags). Admins can filter by branch; branch managers see their own branch. An **AI insights** panel gives a short written read of notable patterns when an AI key is configured, and a plain rules-based summary otherwise. Admins have a **Run analysis** button that re-checks the fleet on demand.
- **GPS Alerts** (**Fleet → GPS Alerts**, `/fleet/gps/alerts`). *(Portal v2.)* A dedicated section — **separate from the inventory Alerts page** — for GPS exceptions the portal detects automatically: **speeding** (over ~80 mph), **long idling** (engine on and stationary past ~15 minutes), **after-hours movement** (driving outside 06:00–19:00 Eastern, and on Sundays), **offline** devices (no report in over 24 hours), **out-of-area** trips (more than ~60 miles from the nearest branch), and optional **AI-detected patterns**. The nav item shows a count of open alerts. Each alert shows the vehicle, time, and supporting detail; **admins and branch managers** can **Acknowledge** or **Dismiss** an alert (it moves to the cleared/history view — nothing is ever deleted). Detection runs automatically on every fleet sync and webhook delivery, and only ever uses real telematics data — the sample-data preview never generates alerts.
- **Setup / go-live.** Tracking is **gated on the Verizon credentials** being set in the hosting environment (server-side only — they never reach the browser). Until they're configured, the map, panels, and analytics run on a clearly-labeled **sample data** set so the workflow can be previewed (no alerts are filed from sample data). Reveal position pushes and confirmation handshakes are delivered to the portal by **webhook**. The **rule-based** GPS alerts work with no extra setup; the **AI insights/pattern** layer additionally needs an Anthropic API key (`ANTHROPIC_API_KEY` or `INSIGHTS_ANTHROPIC_API_KEY`) configured in the hosting environment.

## New Vehicle Onboarding Checklist

> **Portal (v1).** Add the vehicle in **Fleet** (`/fleet` → Add vehicle) so it has a record from day one, then file its **registration, title, and insurance** in the vehicle's **document center** (with expiry reminders) rather than only in a physical folder. The physical glove-box copies below are still required for the field; the portal is the durable, searchable record.

- Administrative Documents:
  - Registration: Ensure vehicle registration is complete and stored in the designated folder.
  - Bill of Sale: Include a copy of the bill of sale for record-keeping.
  - Insurance: Verify that the vehicle is fully insured and the insurance documents are filed.
  - License Plate Information: Record the license plate number and ensure it matches the vehicle registration.
  - Financing Documents: Include all financing documents if the vehicle was purchased with financing.
- Vehicle Wrapping/Lettering:
  - Estimate: Ensure the wrapping/lettering estimate is filed in the vehicle’s folder.
  - Design Proof: Include a copy of the design proof for the vehicle wrap/lettering.
  - Receipt/Invoice: Attach the receipt or invoice for the wrapping/lettering services provided.
- Vehicle Safety:
  - Insurance Card & Registration: Place a copy of the insurance card and vehicle registration in the glove box.
  - Vehicle Accident Report Form: Ensure a Vehicle Accident Report Form is available in the vehicle. (see form)
  - Spill Kit: Equip the vehicle with a spill kit, and verify it is properly stored.
  - Toolbox: Equip vehicle with toolbox and locking system

## Company Vehicle Cleaning Procedures

To maintain this high standard, all technicians are required to clean and wash their vehicle every Friday afternoon upon returning to their local office from the field. Supervisors conduct monthly inspections of each vehicle to ensure that you maintain your service vehicle and equipment to the highest standards, as well as checking to make sure you are storing chemicals and equipment properly. Provided below is a detailed checklist of how we expect you to clean your vehicle each week.

The checklist below provides a detailed guide to maintaining the standard that we expect from you each week.

Vehicle Exterior Cleaning:

- Start by rinsing the vehicle with a hose to remove any loose dirt.
- Wash the vehicle with soap and water, making sure to clean all exposed (painted) areas, including the hood, roof, sides, bumpers, and lips of fender wells.
- Wash the windshield, side windows, rear window, and mirrors, including the backside of mirrors where bugs collect.
- Remove grease and brake dust from the hubcaps and lips of fender wells.
- Rinse all soapy areas with a hose to prevent streaking.
- Inspect the headlights and front bumper to ensure all bug splatters are removed.
- Dry the wet exterior with a towel, paying special attention to spots like the roof line just above the windows that could spill excess water later when you move the vehicle.

Toolbox and Bed of Vehicle:

- Organize all aerosol cans.
- Clean the B&G with a damp cloth if necessary, ensuring that there are no leakages in the bottom of the toolbox.
- Check the lock to make sure it closes and locks properly, and ensure that all chemicals are properly labeled and legible.
- Mark all water containers with "H2O," and ensure that MSDS and spill kits are stored and complete.
- Remove any empty cans, containers, or waste from the toolbox and bed of the vehicle.
- Make one final lap around the vehicle to inspect the exterior for missed areas, and open both doors to inspect the interior for any missed areas.

Vehicle Interior Cleaning:

- Remove all trash from inside the vehicle, including papers or materials on the dashboard or in the visors.
- Sweep or vacuum the floorboard.
- Clean the dash, doors and handles, vinyl surfaces, and plastic trim with a damp cloth, ensuring that all grease and oils are removed from the steering wheel and dash buttons.
- Wipe down cup holders and remove any dry liquid stains, and wipe down the center console if applicable.
- Wipe down the white door jams and ensure no dirt is visible.
- Clean the floor mats, if applicable, by shaking them and wiping them down with a damp cloth.
- Move the seats all the way forward and then all the way back to get the nose of the vacuum down in the cracks. Check for any trash behind the seat and tidy any stored equipment while the seats are in the forward position.
- Wipe down the floorboard and hard-to-reach areas under the seat with a damp cloth.
- Do not place hats or cloth materials on the dashboard where they will fade due to sun damage.

## Routine Vehicle Maintenance Log

> **Portal (v1) — the glove-box paper log is retired. Routine maintenance is now logged in Fleet.**

Every service performed on a fleet vehicle is recorded in the portal, not on a paper sheet in the glove box:

- **Log Service** (Fleet → **Log Service**, `/fleet/service`; admin). Record maintenance either by **typing it in** — vendor, invoice #, date, and one or more charge lines (vehicle, service type: oil change / preventive maintenance / repair / tires / inspection / other, cost, mileage, description) — or by **uploading the shop invoice or statement**, which the AI reader parses into line items for you to confirm before saving. A single statement can bill several trucks; each charge is matched to a vehicle (by plate, VIN, or unit number) and you confirm the match before it posts. Saving a service with a higher odometer reading automatically advances that vehicle's mileage.
- The vehicle's full **service history** and running **maintenance cost** (total, year-to-date, and cost-per-mile) appear on its record at Fleet → the vehicle (`/fleet/{id}`). The Fleet overview flags any vehicle **due for service** (within 30 days or 1,000 miles).
- During the **monthly vehicle inspection** (below), Section B — *Next oil change* — the reviewer reads the truck's service sticker and records the next-due oil-change mileage and/or date (at least one). The portal then alerts the branch when that oil change is coming due (within 500 miles or about a month). Tire rotation and other maintenance are captured under *Log Service* above, not on the inspection.

Managers are still responsible for making sure routine maintenance is performed on schedule; the portal is now where it is recorded and where "due for service" is surfaced.

## Routine Small Machinery/ Equipment Maintenance Log

> **Portal (v1) — the wall-mounted paper log is retired for anything tracked as a fleet asset.**

Powered equipment set up as a **fleet asset** (e.g. a truck-mounted rig) is serviced through the same Fleet → **Log Service** flow as vehicles, and its condition is checked on the monthly inspection (toolbox / truck-bed condition and the "equipment working" compliance item).

**Verify / open item:** small warehouse machinery that is *not* a fleet vehicle (backpack sprayers, B&G units, mist blowers, etc.) does not yet have a dedicated maintenance module in the portal. Until one exists, record routine service for these items in the branch's monthly **Warehouse Safety Inspection** notes (My Branch → Warehouse Inspection) and raise anything needing repair with your Director of Field Operations. Confirm with leadership how small-equipment maintenance should be captured going forward.

## Vehicle Inspection Form

> **Portal (v1) — the monthly vehicle inspection is now a digital, graded form.**

Complete each vehicle's monthly inspection in the portal from **My Branch → Vehicle Inspections**, then **Start inspection** on the vehicle (`/fleet/{id}/inspect`). Branch managers see only their own branch's vehicles, and one inspection is saved per vehicle per month. **Only vehicles driven by a technician or a service advisor are listed for inspection** — executives', managers'/directors', pool/spare, and trailer units are excluded automatically, so the list and the quarterly compliance count reflect only the trucks that get a monthly inspection. (If a unit is listed that shouldn't be — or one is missing that should — the override is a quick fix on the vehicle; ask your Director of Field Operations to set it.)

The form scores out of **20 points** and assigns a letter grade (A ≥ 90%, B ≥ 80%, C ≥ 70%, D ≥ 60%, else F):

- **Service advisors' vehicles are graded only on what applies to them.** Advisors and salespeople carry no toolbox, PPE, pesticides, lawn signs, B&G or sprayers, and their vehicles have no truck bed — so when the graded driver is a service advisor, those items are **hidden on the form, shown as N/A on the report, and not scored**, and the truck-bed photo isn't required (three photos). An advisor's vehicle is graded out of **9 points**: outside and inside appearance, ID card, insurance & registration, and oil change. The form switches automatically from the driver you pick.

- **Header — mileage is required.** Enter the current odometer reading; it is pre-filled from file and saving the inspection advances the vehicle's recorded mileage. An odometer-sanity warning flags a reading below file or an implausible jump.
- **Section A — Condition** (12 pts, 3 per area): outside, inside, toolbox, and truck-bed are each rated **Exceeds**, **Meets**, or **Below standards**, with room to note issues to address. **Meeting the standard is full credit** — Meets and Exceeds both earn the full **3 points**; only **Below standards** is penalized (**1 point**). A truck rated Meets everywhere with every compliance check passed scores 20/20 (A). (Inspections filed before this rule — including October 2026 — were re-scored automatically, so the rolling technician grades reflect it.)
- **Section B — Next oil change** (not scored): read the service sticker on the truck and enter the **next-due mileage** and/or the **next-due month** — **at least one is required**. (The form no longer collects tire rotation or other-maintenance dates; log those under *Log Service*.) The portal raises an **oil-change alert** on your branch and fleet command centers when a truck is within **500 miles** of its next-due mileage or within about **a month** of its next-due date.
- **Required photos.** Capture **four photos** before you can submit — **Exterior (front)**, **Exterior (inside the truck bed)**, **Interior (front seat area)**, and **Interior (behind the seats / back seat)**. Use the camera or upload from your phone. The photos are filed to the inspection and included on the record and the emailed copy.
- **Section C — Compliance** (8 pts, 1 each): FDACS employee ID card, pesticides locked, containers labeled, PPE present, vehicle signage, equipment working, insurance & registration on board, and oil current. Several of these are flagged **critical**.

A live score bar shows the grade and any critical failures as you fill it out, and tells you what's still missing before you can submit (mileage, the next oil change, or a photo). **A critical compliance failure raises an alert to leadership automatically**, and the graded technician is emailed their score **with the four photos attached**. Inspection completeness feeds the branch's quarterly scorecard — a quarter counts as complete only when every inspectable vehicle has been inspected in every month.

**Reading inspections by month.** The Vehicle Inspections page (**My Branch → Vehicle Inspections**) opens on the current inspection month and has a **month selector** across the top — tap any month to read that month's reports. The page header and the "by vehicle" list name the month you're viewing, and every truck not yet inspected that month shows a **Pending · {month}** badge. New inspections are always filed to the month shown on that page: start one from the list and it files to that month automatically. The **Technician grades · rolling average** table at the bottom is intentionally **cumulative across every month** (with a *Last inspected* column) because it feeds each technician's quarterly review — one month's grades don't erase the last.

**Spare and catch-up inspections.** When someone inspects a **spare truck** (one with no permanently assigned driver) to help a branch finish its monthly list, that inspection still counts: it appears under **Additional vehicles inspected** on the month it was completed. Spares aren't on the required list, so they never show as "pending" and never change the branch's complete/pending count — they're bonus coverage.

> **October 2026 grace window.** Because October was the portal's first live month, the COO extended the deadline for outstanding October monthly duties — including vehicle inspections — to **end of day Friday, November 6, 2026**. Through that window the Vehicle Inspections page stays on **October**, and **any inspection completed in early November counts toward October**, including spare and catch-up inspections. November's list opens automatically on **Monday, November 9**, completely empty — nothing completed before then counts toward November. (This grace rule is specific to October 2026; in normal months the page simply follows the live calendar month.)

**One inspection per truck per month, under the technician's full name.** Each truck gets one inspection per month. If a truck is inspected twice for the same month, the most recent inspection is the one that counts. The technician is always recorded under their **full name from their company profile** (for example *Renzo Rodriguez*, not *Renzo*), so each person's grades roll up into a single line on the Technician grades table. If the form shows a driver as *(not linked)*, pick the technician from the list before you save.

## Spare Service Vehicle Checklist

Items Stocked in Spare Vehicle

- 1 Gallon - Crosscheck
- 1 Tube - Ant Bait
- 1 Tube - Roach Bait
- 1 Can - CB 80
- 1 Can- Microcare
- 1 Bucket - Rodent Bait
- Water Jugs (empty)
- Door Tags

Items Needed From Your Vehicle

- B&G
- Granular bait (if needed)
- Belt holster for aerosols
- Electric Backpack & Battery
- Fill water jugs before leaving the office
- Bring your phone and charger from your vehicle
- Paperwork - worksheets, invoices, and clear pouch.
- Spill kit from your vehicle (only if the spare vehicle has no spill kit)

NOTE: When you are finished using the spare vehicle, you must notify your supervisor and assist them in restocking the vehicle with the items listed above.

## Workplace Accidents

> **Portal (v1) — the Workplace Accident Report is now filed in the portal.** The on-scene response steps below (evaluate, get medical help, notify your supervisor, preserve the scene) are unchanged. The **report itself** is filed as an **Accident report** personnel record from **My Branch → My Team → the employee** (`/my-branch/team/{id}`): it captures the accident and injury details and the supervisor checklist, auto-captures the **supervisor's certification signature**, collects the **employee's** (and any **witness's**) signature in-app or by signing link, and notifies HR, the Director of Field Operations, the COO, and the Owner automatically. You no longer submit a hardcopy or save a scan to the Management Drive. The paper template is retained below for reference and for on-scene use when a device isn't handy.

## Reporting a Workplace Accident

In the event that you injure yourself while on the job, it is important to report the injury to your supervisor or manager as soon as possible. Here are the steps to follow:

Evaluate Yourself:

If the injury is serious, call 911 or go to the nearest emergency room. If the injury is minor, contact your supervisor and seek treatment from a first aid kit at your office, or seek treatment from a designated medical professional (as directed by management). In the event that the injury is minor, an urgent care facility is recommended for treatment. Never ignore an injury, as it can lead to further complications.

Notify Your Supervisor or Manager:

Regardless of the severity, you must provide details of the incident and the extent of your injuries. Be sure to provide accurate information about the location of the injury, the cause, and any witnesses.

Fill Out a Workplace Accident Report:

Your employer should provide you with a form to report workplace injuries. Complete the form as soon as possible and provide as much detail as possible. Be sure to include any medical documentation, such as doctor's notes or medical bills. These can be found at every Clement office location. Please ask your supervisor if you have trouble locating a copy. (see form)

Follow Up with Your Supervisor & Management to Ensure Workers Comp. Compliancy:

In the event we need to file a workers compensation claim on your behalf, you may need to provide additional information to the insurance company. This would include a drug test immediately following the accident (assuming you are not in any physical danger that would prohibit you from taking a drug test). Following the injury, an insurance adjuster will be assigned to your claim and provide you with further details, including medical options, workplace duty limitations, results of your drug test, etc.

In conclusion, workplace injuries can have serious consequences. By prioritizing safety and reporting injuries promptly, you can help protect yourself and your colleagues from harm. Remember to follow all safety guidelines and take the necessary precautions to ensure a safe working environment.

## Checklist for Workplace Injury Response

- Ensure Immediate Safety:
- Secure the area to prevent further accidents or injuries.
- Provide immediate first aid or call for medical assistance, if required.
- If injury is deemed an emergency, please contact 911. If injury is serious, but not an emergency, accompany the injured employee to seek medical treatment (emergency room or urgent care clinic).
- If injury is serious and requires outside medical treatment, do not let the injured employee operate a company vehicle.
- Inform the injured employee's emergency contact, if necessary.
- IMPORTANT: In the event of a non-emergency, inform the employee that if they plan to seek medical treatment, they must use a provider approved by our workers comp insurance carrier. In the event they need to see a specialist (lower back issues, shoulder issues, etc), direct them to speak with Chris Slade before making further medical arrangements.
- Communicate with Injured Employee & Management:
- **IMPORTANT: Offer medical treatment to the injured employee immediately. This requires asking the employee if they need professional medical treatment. If an employee declines medical assistance, please mark this in the notes of the Workplace Accident Report.
- Notify the appropriate personnel:
  - HR/ Benefits Coordinator: April Williford
  - Director of Field Operations: Graham Foster
  - Chief Operating Officer: Chris Slade
- Preserve the Scene:
- Maintain the accident scene without altering any evidence until the investigation is completed.
- Restrict access to the area if needed.
- Take photographs or record the accident scene, if possible and appropriate.
- Gather Information & Complete Workplace Accident Report:
- If the employee is alert and capable, have them fill out a Workplace Accident Report. (Ensure all sections are properly filled out and signed by the employee).
- Once completed, fill in the remaining Supervisor Notes and Signature line.
- Collect statements from any witnesses present during the incident.
- Attach any supporting documents, such as witness statements or photographs.
- Submit hardcopy of documents to April Williford and save scanned copies on Management Drive (Shared Drive >Management Drive >Workplace Accident Reporting)

## Workplace Accident Report

Date of Accident _________________________

Time of Accident__________________________ (AM / PM)

Location of Accident: ____________________________ City _______________ Zip ________

Employee Involved: ____________________________________________________________

Job Title: _____________________________________

Accident Details:

a. Description of Accident: [Provide a detailed description of the accident, including what happened, how it happened, and any contributing factors.]

____________________________________________________________________________

____________________________________________________________________________

____________________________________________________________________________

____________________________________________________________________________

b. Witnesses: [List the names of any witnesses present at the time of the accident, if applicable.]

____________________________________________________________________________

____________________________________________________________________________

c. Immediate Actions Taken: [Describe the immediate actions taken after the accident, such as administering first aid, calling emergency services, or securing the area.]

____________________________________________________________________________

____________________________________________________________________________

Injury Details:

a. Nature of Injury: [Describe the type and extent of the injury sustained.]

____________________________________________________________________________

____________________________________________________________________________

b. Body Part(s) Injured: [Specify the body part(s) affected by the injury.]

____________________________________________________________________________

____________________________________________________________________________

c. Severity of Injury: [Indicate the severity of the injury on a scale (e.g., minor, moderate, severe).]

____________________________________________________________________________

____________________________________________________________________________

d. Medical Treatment: [Provide details about the medical treatment provided to the injured employee, including whether they were transported to a hospital or received on-site medical attention.]

____________________________________________________________________________

____________________________________________________________________________

Follow-Up:

a. Supervisor's Comments: [Allow supervisor to provide their comments or observations regarding the accident.]

____________________________________________________________________________

____________________________________________________________________________

Employee Signature: __________________________ Date: __________________________

Supervisor Signature: __________________________ Date: __________________________

## Vehicle Accident Procedures

- Immediate Action: If you are involved in an accident, stop your vehicle immediately in a way that does not block traffic or create additional hazards.
- Check for Injuries: Check if anyone is injured, and if so, call 911 for medical assistance. Provide aid to the best of your ability until help arrives.
- Exchange Information: Exchange vehicle and insurance information with the other party involved. Obtain the year, make, model, plate number, and insurance details of all vehicles involved.
- Avoid Discussing Fault: Do not discuss who is at fault or accept responsibility at the scene. Let law enforcement and insurance handle the assessment of fault.
- Take Photos: If possible, take photos of the accident scene and any damages. These should be forwarded to your supervisor along with your accident report.
- Notify the Company: Contact your direct supervisor or the head office at (772) 562-6450 to report the accident.
- Accident Report Form: Every Clements vehicle has an accident report form in the glove box. Complete this form with as much detail as possible and submit it to your supervisor.
- Involving a Minor: If a minor is involved in the accident, notify their parents or guardian immediately. Stay with the minor until a responsible adult arrives.

## Vehicle Accident Report

### VEHICLE ACCIDENT/VEHICLE INCIDENT REPORT

(FOR INTERNAL USE ONLY)

POST ACCIDENT PROCEDURE

- If occupying a motor vehicle, stop the vehicle immediately in a manner that will clear traffic lanes and not present a hazard to moving traffic.
- Determine if there are any injuries and render aid to the best of your ability. Call 911 for qualified medical assistance and local law enforcement.
- Exchange identifying information with all parties. Motor vehicle related losses need vehicle information (year, make, model, plate number and name, address, insurance policy number of registered owner).
- Do not discuss fault, liability, or responsibility for the incident/accident.
- If possible, take photos of any damaged property and forward with incident/accident reports.
- Contact your direct supervisor and (or) head office at (772) 562-6450 to notify the Company of the accident.
- If the accident involves a minor (under 18), notify the parents or guardian immediately or as soon as possible. Remain with the minor until the parents/guardian arrive and obtain as much identifying information as possible.
- Fill out the report below.

POST ACCIDENT REPORT (FOR INTERNAL USE ONLY)

WAS THE ACCIDENT/INCIDENT REPORTED TO:County Sheriff: ☐ Yes ☐No

Highway Patrol: ☐ Yes ☐No

City Police: ☐ Yes ☐No

Name of City/ Municipality: _______________________________________

Officer Name & Badge #: _____________________________________________ REPORT # _______________

IN THE DIAGRAM BELOW, SKETCH THE ACCIDENT TO THE BEST OF YOUR ABILITY

SIGNED BY:_______________________________________________DATE:_______________________

Company Driver

SIGNED BY:_______________________________________________DATE:_______________________

Supervisor of Company Driver

THE ARBITRATION WILL BE ADMINISTERED UNDER THE AUTHORITATIVE RULES OF THE AMERICAN ARBITRATION ASSOCIATION ("AAA"), CONDUCTED BY AAA. IN THE CASE OF AAA ADMINISTRATION, THE CLAIM SHALL BE RESOLVED UNDER THE AAA SUPPLEMENTARY PROCEDURES FOR CONSUMER-RELATED DISPUTES IN CASES WHERE THESE PROCEDURES ARE APPLICABLE. ANY OTHER CONTROVERSIES OR CLAIMS SHALL BE DETERMINED UNDER THE AAA COMMERCIAL ARBITRATION RULES. THE ARBITRATOR'S AUTHORITY TO CONDUCT ANY ARBITRATION PROCEEDING UNDER THIS AGREEMENT WILL BE CONSTRAINED. ARBITRATION PROCEEDINGS WILL NOT BE CONSOLIDATED WITH ANY OTHER ACTIONS OR LEGAL PROCEEDINGS RELATED TO DIFFERENT AGREEMENTS OR PREMISES. MOREOVER, CLASS ACTIONS, PRIVATE ATTORNEY GENERAL ACTIONS, OR SIMILAR REPRESENTATIVE ACTIONS WILL NOT BE PERMITTED. EITHER PARTY HAS THE OPTION TO REQUIRE A PANEL OF THREE (3) ARBITRATORS, WITH THE CUSTOMER BEING RESPONSIBLE FOR THE COST OF THE ADDITIONAL ARBITRATORS IF SUCH A PANEL IS INVOKED. THE AWARD RENDERED BY THE ARBITRATOR(S) WILL BE FINAL AND BINDING ON ALL PARTIES. IF A PARTY WISHES TO APPEAL THE ORIGINAL AWARD WITHIN 30 DAYS, AN ARBITRAL APPEAL MAY BE REQUESTED TO AN APPEAL TRIBUNAL CONSTITUTED IN THE SAME MANNER AS THE INITIAL ARBITRATOR(S). THE APPEALING PARTY WILL BE ACCOUNTABLE FOR FILING FEES, ARBITRATION FEES, AND OTHER ASSOCIATED COSTS, AS DETERMINED BY APPLICABLE LAW. THE APPEAL TRIBUNAL WILL REVIEW QUESTIONS OF LAW AND FACT UNDER A CLEARLY ERRONEOUS STANDARD, WITH ITS AWARD BEING IRREVOCABLE. CUSTOMER AND CLEMENTS ACKNOWLEDGE AND AGREE THAT THIS ARBITRATION PROVISION IS ESTABLISHED IN ACCORDANCE WITH THE FEDERAL ARBITRATION ACT AND PERTAINS TO TRANSACTIONS INVOLVING INTERSTATE COMMERCE. BEFORE RESORTING TO ARBITRATION, CUSTOMER AND CLEMENTS SHALL ENDEAVOR IN GOOD FAITH TO SETTLE ANY CONTROVERSY OR CLAIM THROUGH MEDIATION, AS ADMINISTERED UNDER THE AAA COMMERCIAL MEDIATION RULES. IN THIS CONTEXT, THE CUSTOMER WILL BEAR THE COSTS OF THE MEDIATION PROCESS.

## Drug Free Workplace

PurposeClements Pest Control is committed to providing a safe, healthy, and productive work environment. The use of drugs and alcohol can adversely affect job performance, jeopardize the safety of employees and the public, and undermine the company's operations. This policy aims to protect employees and customers from potential safety issues, to comply with Florida's Drug-Free Workplace Program as outlined in Sections 440.101 and 440.102, Florida Statutes, and to meet the requirements set forth by our workers' compensation insurance providers.

ScopeThis policy applies to all employees and job applicants of Clements Pest Control.

Prohibited ConductThe following behaviors are strictly prohibited:

- Use, possession, sale, solicitation, or distribution of illegal drugs or alcohol on company premises or while conducting company business.
- Being under the influence of illegal drugs or alcohol during work hours.
- Use of prescription drugs without a valid prescription or misuse of prescribed medications.

Drug TestingClements Pest Control will conduct drug testing under the following circumstances:

- Job Applicant Testing: All prospective employees will undergo drug testing after a conditional offer of employment has been made. Employment is contingent upon a negative test result.
- Reasonable Suspicion Testing: Testing will be conducted if there is reasonable suspicion that an employee is under the influence of drugs or alcohol.
- Post-Accident Testing: Employees involved in a work-related accident that require professional medical treatment will be tested for drug or alcohol use.

Testing ProceduresClements Pest Control utilizes in-person oral swab tests for initial drug testing. These tests are administered by trained personnel, and results are maintained in-house. If an employee or job applicant fails an in-house oral swab test, they will be referred to a certified laboratory, such as LabCorp or Quest Diagnostics, for confirmatory testing. All laboratory testing will adhere to stringent chain-of-custody and confidentiality standards.

ConfidentialityAll information related to drug testing and test results will be kept confidential and will only be disclosed to those with a legitimate need to know, in accordance with applicable laws and regulations.

Consequences of Policy ViolationsViolations of this policy, including refusal to submit to a drug test or a positive confirmed test result, may result in disciplinary action up to and including termination of employment. Job applicants who violate this policy will not be hired.

Employee and Supervisor EducationClements Pest Control will provide:

- Employee Education: An annual education program on substance abuse and its impact on the workplace.
- Supervisor Training: Training to help supervisors recognize signs of substance abuse and understand the proper procedures for handling related issues.

Policy DisseminationThis policy will be distributed to all current employees and provided to all job applicants. It will also be conspicuously posted on company premises. Employees will be required to sign an acknowledgment form confirming their understanding and receipt of the policy.

## Sales Center Clean Up Process & Procedure

Purpose

To maintain an accurate and up-to-date pipeline in PestPac's Sales Center by ensuring that all leads are actively managed and appropriately closed. This improves sales reporting, forecasting, and operational efficiency.

Policy Overview

Branch Managers are responsible for the full lifecycle of all leads in their pipeline. This includes follow-up communications, status updates, and ensuring leads are properly closed in a timely manner.

- Leads in Pending status for more than 30 days must be marked as Closed/Lost.
- If a customer decides to proceed after 30 days, a new contract must be generated.
- All leads must be either Closed/Won or Closed/Lost—no long-term pending statuses.
- If a customer brings in a printed contract or refuses digital signing (e.g., Palm Island), Jessica will handle the force signature process to mark the opportunity as Closed/Won.

*Managers are solely responsible for following up with customers regarding contract signatures and payments. The office staff will not follow up on your behalf.*

Procedure: Weekly Sales Center Lead Clean-Up

- Log into PestPac.
- Navigate to Sales Center from the menu on the left of the screen.
- Go to the Open Opportunities tab
  - Apply filters to view:
    - Next Action Date: Set to before *current date*
    - Owner: Yourself
  - Go to the “Age” column and toggle it to show the oldest pending contracts at the top of your list
- For each lead:
  - Follow up with the customer regarding signature and next steps.
  - If there is no progress or decision after 30 days:
    - Click on the name of the customer to get into the lead
    - Change the “opportunity stage” to Closed/Lost.
    - Add a note explaining the reason (e.g., no response, declined service).
- If a customer signs after the 30-day expiration:
  - Create a new proposal.
  - Send it for digital signature via Sales Center.
- For cases requiring force signature (e.g., printed contract returns or refusal to sign digitally):
  - Notify Jessica, who will complete the force sign process in Sales Center and update the lead to Closed/Won.

Weekly Documentation and Accountability

- This clean-up must be completed by Friday of each week.
- Managers must email confirmation of completion to the Sales Coordinator or Director of Operations each Friday.
- Random checks will be conducted to ensure compliance and pipeline accuracy.
- As a secondary check, you should conduct an end of month review of all your leads to ensure they are cleaned up.

## Inventory Process & Procedure

> **Portal update (v1).** Inventory is now tracked in the Clements Command & Control portal — not in a spreadsheet or the PestPac Inventory Module. The portal is the system of record for on-hand stock at every branch. This replaces the previous PestPac-based weekly process described in earlier versions of this manual.

### How stock is tracked

Every stock change is a **movement**. On-hand for a product at a warehouse is the running **sum of its movements** — check-ins add, check-outs subtract, and reconciliation adjustments go either way. On-hand is never edited directly, and movements are never deleted; corrections are made with offsetting **adjustments and reversals** so the full audit trail stays intact.

### Check-IN (receiving from a distributor)

- Go to **Check-In** and upload the distributor invoice (or start a manual check-in and enter products by hand).
- The **AI invoice reader** extracts the line items (product, quantity, unit, price), plus the invoice's sales tax and freight.
- **The warehouse comes from the invoice.** The reader reads the distributor's **local branch** printed on the invoice (for SiteOne, the store number, e.g. #549 Vero Beach, #470 Stuart, #407 Port St. Lucie and #494 Jupiter → Stuart, #15 Orlando, #10 Kissimmee and #516 Winter Park → Orlando, #26 Naples), or else the ship-to city, and sets the warehouse to match; a note under the Warehouse box says what it went on. If the invoice doesn't show a branch, the portal uses your own warehouse and asks you to check it, or, if you have no home warehouse, leaves it blank until you pick one. It never assumes a branch, so always glance at the Warehouse before you confirm.
- Review the extracted lines. Each line's product is picked from a **searchable product picker** — start typing to filter the catalog, or choose **Create new product** — so you aren't scrolling one long list. **Pack items — always issued one at a time:** the gel-bait 4-packs (Advion Ant Gel, Advion Evolution, Alpine roach gel, Optigard Ant Gel, Optigard Cockroach Gel) and Lutz Perfect Spike 5-packs are stocked as **single tubes / spikes**, and Vector 960 Fruit Fly Traps (box of 12) and Victor M9 Rat Traps (case of 12) as **single traps** (check-in asks for **Boxes / Cases received**). At Check-In the line asks for **Packs received** and shows what goes on hand ("1 pack × 4 = 4 prepackaged tubes"), priced per tube (pack price ÷ 4); at Check-Out they can only be issued as single tubes / spikes. (As of November 18, 2026, existing stock of these items was converted to single units — e.g. 1 pack on hand became 4 tubes — with the dollar value unchanged. Earlier check-outs of these items — single tubes that had been taken off as whole packs — were corrected the same day with a "Check-out correction" entry per branch in Inventory History; check-outs before a branch's last stock count, and old log rows recorded as whole boxes, were left as they were. A recount of these items at each branch is still a good idea.) **Case items:** otherwise, nothing is assumed to come in a case. A super admin marks a product as a case on its profile (**Edit → Packaging → Comes in a case / pack**, with the units per case — e.g. a 4-pack of bait tubes). For those products the line asks for **Cases received** and shows what goes on hand ("1 case × 4 = 4 tubes"); Check-Out still takes **one unit at a time**, so a technician checks out a single tube.
- If anything is off, you can **fix it in plain English** using the **Ask the assistant to fix this invoice** panel on the review screen — tell it things like "the 3rd line is Termidor SC, qty is 4 cases not 48 units," "drop the freight line," or "put this in the Stuart warehouse," and it revises the draft and re-matches products for you. The assistant only edits the draft; **nothing is received until you press Confirm.**
- **Every line with a quantity is received.** If a line has a quantity but no product picked, the portal warns you before Confirm. If you confirm anyway, that line is still **received and counted on hand** at the warehouse, as a new product named from the invoice line, and sent to a super admin to approve or **merge** into the right catalog item (merging moves the stock with it). To avoid a duplicate, pick the matching product when it's on the catalog. Received stock never silently drops off.
- **Duplicate-invoice guard.** If you try to confirm an invoice whose **distributor + invoice # + warehouse** was already checked in, the portal stops and shows when the earlier one was posted. Choose **Cancel** (it's the same invoice — don't double it), **Post anyway** (only if it's genuinely a separate receipt), or jump to **Reconcile** to review the existing one.
- Review the lines and **confirm**. Confirmed lines post as positive stock movements into the receiving warehouse.
- Any new or unrecognized product is brought in **off-catalog** and lands in the **Catalog Review** screen (Inventory Administration → Catalog Review). It **also sends an approval request to the super admins** (Chris, Julie, April) — email, Inbox, and a dashboard banner — so an unknown product checked in prompts them to **create, merge, or decline** it in **Inventory Administration → Requests** (the same decision as a request raised at Check-Out). Your check-in receipt shows an **"Approval required"** notice listing the new products; the stock is still recorded, but off-catalog products are **blocked from check-out** until a **super admin** approves them, so a mis-read or brand-new item can never be dispensed before it has been vetted. **Catalog management is super-admin-only** — the Products catalog, Catalog Review, Stock Import, and product photos are edited only by the super admins; branch managers and other admins no longer add or edit catalog products directly (they check in stock, dispense at Check-Out, and use **Request new product** for anything not yet cataloged). Catalog Review has these tabs: **Approve / Reject** (the approval queue — every item still needing a decision; approve it onto the catalog or reject it), **Duplicates** (look-alike products grouped together — keep one and merge the rest, or "Keep all" when they're genuinely different, e.g. a liquid vs. a granular), **Off-catalog** (active products not yet approved — Approve, Merge, or Discard each), **New products** (the auto-added confirm queue), and **Rejected** (discarded items you can **Restore** if something was rejected by mistake). Merging moves the other product's on-hand and history onto the one you keep, so the catalog collapses to one row per real product. The **Products** screen itself defaults to the **Approved catalog** (your single source of truth), with a filter to view off-catalog items.
- **Received stock is never hidden.** If stock is received on an invoice (an in-app Check-In or a PestPac transfer receipt) for a product that had been taken **off the catalog** — for example one **Discarded** in Catalog Review — the portal **turns that product back on** under its full product description and sends it to the super admins for a decision. A product that is on the approved catalog list goes to **Catalog Review → New products** to be confirmed; anything else gets an approval **Request** (Inventory Administration → Requests), and the super admins get an Inbox/email notice either way. From that moment the product shows in the **Check-Out** product search (with its on-hand at the branch that received it; at other branches it's marked **Not cataloged · request**) and in the **Products** catalog; **received stock is on hand and can be dispensed right away at the warehouse that received it**, while the approval runs. Elsewhere, it can be dispensed once a super admin confirms or approves it. If it really should stay off the catalog, **Merge** it into the right product (its stock moves with it) rather than discarding it again.
- **The approved catalog is the source of truth.** It is the PestPac product list, shown under each product's **full product description** (e.g. "LESCO 20-20-20 AM Ornamental and Turfgrass Soluble Fertilizer 25 lb. Pail", not the PestPac nickname "20-20-20 Sprayable Fertilizer"), plus anything a **super admin** has approved since (a new-product request, or **Approve** in Catalog Review). PestPac reports that still use the short names are matched to the right product automatically. Only a super admin's **Approve** puts a product on the catalog: clearing a queue never approves anything, and products added by a catalog **CSV import** arrive **off-catalog** until someone approves them. Items in **Off-catalog** are real stock that is not on the catalog — each needs an **Approve**, **Merge** (into the catalog product it duplicates — its stock and history move over), or **Discard** decision, and stays blocked from check-out until then. PestPac's **"Miscellaneous Chemical" and "Miscellaneous Fertilizer"** catch-all categories are **no longer used** — they are not on the catalog and are skipped on any report or import. The Duplicates tab surfaces look-alikes (a short name next to its full description, or two sizes of the same item) so you can merge them.
- **Technician picked it up at the distributor? Check it out from the receipt.** After you confirm, the receipt screen has **Check out to a technician now**. Pick the technician (your branch's technicians are listed first), adjust any quantity (set it to 0 to leave that product in the warehouse), and tap **Check out**. The stock is received into the warehouse first, so the purchase is on the books, and then it's checked out to the technician in the same sitting, so on hand only keeps what stayed on the shelf. It's an ordinary check-out with the same **15-minute undo**. You can always hand out up to what that invoice brought in, even if the warehouse's books were short on that product before the receipt (fix those in Reconcile); you can't hand out more than the invoice received. Products still waiting for catalog approval can be handed out too, because they were received at this warehouse.
- **Undo a check-in.** The receipt screen has **Undo this check-in**. For **15 minutes** after posting, the person who checked it in (or an admin) can undo it; after that only an admin can, and a reason is required. Undo never deletes anything — it writes offsetting **adjustments** that return on-hand to where it was, and the whole trail stays visible in **Reconcile** (there's a **View in Reconcile** link on the receipt).
- You can also start a check-in from **Document Intake**: drop a distributor invoice there and route it to **Inventory check-in**, and the portal reads the invoice and opens Check-In with the lines already staged for you to review, adjust (including with the assistant), and Confirm. Sending an invoice to Check-In never posts stock on its own — the Confirm step is still yours.

### Check-OUT (dispensing to a technician)

**Portal (v6) — one Check-Out, powered by scanning.** There is now a **single Check-Out screen** at **Inventory → Check-Out**. It is phone-friendly and built for one-handed use in the warehouse — the separate "Scan Checkout" screen was folded into it, so there is one place to dispense stock. (The old `Scan Checkout` link now just opens Check-Out.)

- **Pick the warehouse and technician.** The warehouse defaults to **your branch**, and you can switch it if you're issuing from another warehouse (the on-hand figures follow the selected warehouse). The technician list shows **every active technician and everyone else active on the org chart**, grouped into "This warehouse" (the selected warehouse's people, first) and "Other warehouses," and each name carries the person's **PestPac tech number** — for example **Brian Lasneski · 28** — so you can find people the way PestPac lists them ("28 BRIAN L"). Coverage happens, so **any manager can check out from any warehouse to any technician or person** on the list — tap the technician box and type a name or route number to search. If someone you need isn't a technician yet (a new hire, or a person whose profile isn't marked technician), they're still listed — pick them and the portal adds them to the technician list when you submit. (The old sample-data names, such as "Danny Cooper," were never real employees and have been removed.)
- **Someone missing from the list?** Everyone with a PestPac tech number on the company phone list (or on their employee profile) is put on the check-out list automatically at their branch, and a field employee HR adds in the portal is added too. Terminated employees come off automatically. If a technician still doesn't appear, ask an admin to add or reactivate them under **Inventory Administration → Technicians**.
- **Scan the product.** Tap **Scan a product** and point the camera at the product's **barcode** or its **shelf QR label** — a known code goes straight to a confirm card.
  - **New barcode?** A barcode that isn't linked yet prompts **"which product is this?"** — search by name or SKU, pick the product once, and the barcode is **linked for next time** (so the same bottle just scans in on the next check-out). The same physical barcode is matched **across formats** (a leading zero, a check digit, or a 12- vs 13-digit printing no longer causes a miss). If it isn't a catalog product at all, tap **"Not on the catalog — request a new product."**
  - **No barcode or an unreadable one?** Use **Take photo instead** and the portal's **AI** proposes the most likely catalog matches (you pick the right one — it never guesses on its own). You can also **Search catalog instead** to find it by name or SKU, or, if it's genuinely not cataloged, **request it as a new product** from the same screen. *(Photo matching uses the AI vision service; if that key isn't configured the portal says so and falls back to name/SKU search — it won't invent a match.)*
- **Confirm the product.** A card shows the product, its unit, and **On hand at your branch: N**. The quantity is capped at that on-hand. A product's on-hand counts as established at your branch once it was in the **10/30/2026 go-live count**, has been **received on an invoice** there, or has been **counted** on Stock Count. Only a product with none of those shows a **"Not yet counted"** badge, and its quantity is capped at **40** until you count it (see below). Choose the quantity and **Add to cart**.
- **Build the cart**, editing quantities or removing lines as needed.
- **Date taken.** Under the technician there is a **Date taken** field. It starts on **today** — leave it alone for a normal check-out. If you're entering a check-out late, change it to the **day the product actually left** (up to **30 days** back; it can't be a future date, and anything older is a Reconcile job). The check-out is then dated that day in Dispersals, technician usage and the other reports, while History shows both the day taken and when you entered it. If a **shelf count** was recorded for one of those products after the date taken, the success screen warns you — that count may already reflect the product leaving, so check it in **Reconcile** (or undo the check-out) so it doesn't come off twice. **The 12/23/2026 inventory reset is the exception that's handled for you:** a check-out dated **on or before 12/23/2026** is already reflected in the managers' 12/23 count, so the portal records it (for the technician's usage) and automatically posts an offsetting entry so it doesn't come off the shelf again. The same applies when you void, undo, reverse or correct an entry dated on or before 12/23.
- **Review & submit.** Review the lines and optionally capture the **technician's signature** on the signature pad, then **Submit**. Each line posts a negative **check-out** movement — a governed, auditable stock movement; on-hand totals stay reliable across branches instead of being hand-keyed into a spreadsheet.
- **Undo window.** Right after submitting you can **Undo** the whole checkout for **15 minutes** (the person who issued it, or an admin). After 15 minutes only an admin can void it, and a reason is required. An undo/void never deletes anything — it writes an offsetting adjustment so stock comes back and the audit trail stays intact. Past checkouts (with their photos, status, and Undo/Void where allowed) live under **Inventory → History**, linked from the success screen.

### Over-dispense hard stop

If a check-out would drive on-hand **negative**, the portal **blocks it** with a pop-up. **No one can override the block by dispensing into the negative.** The pop-up explains the next steps: recount the shelf, re-log what was actually taken, or reconcile the discrepancy. The attempt is also **automatically flagged to the inventory approvers** (Julie and the other super admins): a dashboard alert and an Inbox/email note tell them a manager tried to dispense more than is on hand, prompting them to **reconcile what's been logged coming in versus going out** for that product — you don't have to do anything for that to happen. From the block you can additionally add a note and start a **one-click escalation group chat** to senior management — the **Chief of Staff** (Julie Glanville), the **Director of Field Operations** (Graham Foster), and the **COO** (Chris Slade) — so a real shortage is surfaced immediately instead of being papered over. The same **"properly cataloged" hard stop** also applies — **nothing can be checked out unless it is on the approved catalog, confirmed, and active.** A brand-new, unvetted, off-catalog, or retired product is blocked, and in the product search it shows a **"Not cataloged · request"** tag instead of an on-hand figure. (A product that has never been counted is the one exception to the negative-stock block — its on-hand isn't trustworthy yet, so it uses the 40-unit cap instead.)

### Requesting a new product (samples / off-catalog items)

If you need to dispense something that isn't on the approved catalog yet — a **rep sample**, or anything that never came in on an invoice — you can't check it out directly (the cataloged hard stop above), and you can't add it to the catalog yourself (that's super-admin-only). Instead, use **Request new product**. Open it from the **Request new product** button on the **Check-Out** screen, or tap **Request approval** on a blocked item in the product search / block pop-up.

- **Photograph it.** Add up to **three photos** — the product, its barcode, and its label — with the device camera or an upload.
- **Let the AI pre-fill the details.** Tap **Fill details from photos** and the portal reads the label to suggest the name, manufacturer, SKU, unit, line-of-service, and a short description. **Correct anything** that's off (if AI isn't available, just type the fields in).
- **Say how many you have on hand** at your branch right now.
- **Send it.** The request goes to **all of the super admins (Chris, Julie, April)** as an **email and a "Needs attention" alert on their dashboard**.

A super admin (**Chris, Julie, or April**) reviews it in **Inventory Administration → Requests**, where your photos and the AI-filled fields appear in an editable form. They have **three choices**:

- **Create new product** — catalogs it (approved, confirmed, active) from the reviewed fields, **attaches your photos**, and posts your **on-hand count as a stock adjustment** at your branch, so it's ready to dispense with the right starting count.
- **Merge into an existing product** — when what you requested is really the same as something already on the catalog (a renamed or look-alike item). The request folds into that product instead of creating a duplicate: any stock already logged against the requested item moves onto the existing product, its **barcode is remembered** so the next scan recognizes it automatically, and you're told to dispense it under the existing product's name. This is how the system **learns the products we use** over time.
- **Reject** — declines it with a reason.

You're notified the moment it's approved (or merged), or told why if it's rejected. The pending count also shows as a banner on both the **Company dashboard** and the **Inventory dashboard**, so an approver sees it wherever they are.

### Product photos (catalog recognition)

Product reference photos make Check-Out smarter: when you photograph a product at check-out, the AI compares your shot against each product's **stored reference photos** (not just its name/SKU), so a good photo on file means a more reliable match. A product can hold up to **3** photos, each tagged **Product**, **Label**, or **Barcode**.

- **Anyone who works inventory can VIEW a product's profile; only super admins can edit it.** The product profile is a **read-only product view** — its primary photo, all saved details, linked barcodes, on-hand, and recent movement. Branch managers and admins can open it read-only (no cost figures, no editing controls). **Only super admins** see the **Edit** button and reach the **Edit** screen, where the photo manager lives: two buttons — **Take photo** (device camera) and **Upload image** — add a photo (up to 3); the AI auto-tags its kind (Product / Label / Barcode) with a manual override, and each tile can be made **primary**, **replaced**, or **deleted**. The Edit screen is also where a super admin changes the product's fields and **links its barcode** (see below). The super-admin **Products** list (Inventory Administration → Products) has **no inline Edit** action — all editing is done from a product's profile → **Edit**. (Branch managers don't edit catalog photos; the quickest way to add a photo is to include it when you **Request new product** — those photos attach to the product on approval.)
- **Link a product's barcode on the Edit screen** instead of needing a barcode photo. Under **Edit**, tap **Scan barcode** and point the camera at the code — or type it in manually — and it is linked to this product; linked codes are listed with a **Remove** control. A barcode linked here resolves the product instantly at **Check-Out** (you can still photo-identify a product too; both paths are unchanged). **Already linked to the wrong product?** If the code is already attached to a different product (common with look-alike names — e.g. *LESCO Cross Check Plus* liquid vs *Cross Check 007* granular), you'll get a prompt that names that product and offers **Move barcode to this product** — choose it to take the code off the other product and attach it here. Past check-out history isn't changed; the code just resolves to the corrected product from now on.
- **Super admins can also grow the reference set straight from good check-out scans** on **Inventory Administration → Scan Intelligence** (*Promote scans*). It surfaces confirmed check-out photos for products that still have room (fewer than 3 photos, products with none shown first); **Add as reference** files the scan onto the product (AI-tagged kind, becomes primary if it's the first), and **Dismiss** clears it from the queue. The same page's *Accuracy* tab tracks how often the AI's top pick was confirmed, so leadership can see identify improving as the reference library grows. Super-admin-only.
- **12/23/2026 inventory reset (super admins).** The managers' physical count of 12/23/2026 is the starting point for on-hand at all four warehouses. It was posted as physical-count adjustments labelled **"12/23/2026 inventory reset"**, dated the end of 12/23, that set every product to the counted quantity (blank or unlisted = 0); purchases, invoices, check-ins, check-outs and history were not changed, and activity after 12/23 still counts. **Inventory Administration → Data Review → 12/23 count** shows the result and checks, a download of every balance from before the reset, and a **Reverse the reset** button (super admins; it posts equal-and-opposite entries, never deletes).
- **Inventory Data Review (super admins).** **Inventory Administration → Data Review** is a **read-only** check of the live inventory records that lists what needs a human look before anything is corrected: balances below zero, look-alike products, products whose history mixes units, invoices or receipts that may have been entered twice, entries recorded long after they happened, check-outs that may have come off twice (or were voided but still deduct), and products awaiting approval that already hold stock. Nothing on the screen changes stock, products, invoices or history; **Download all records (CSV)** gives the full list. Julie decides what to clean up, and any correction is made afterwards as a reversal or adjustment — never by editing or deleting history.
- **Inventory → Photo Catalog** still lets any manager **capture** a label photo and see the AI's suggested match, but **assigning** a captured photo to a product is a super-admin action (it's a catalog edit).

The portal stays **human-in-the-loop**: the AI only suggests a kind or a match; a person decides, and any photo can be re-tagged, replaced, or deleted, so a mistake is always a quick fix.

**Stock count.** A product shows "Not yet counted" only when your branch has no count, go-live count or received invoice for it. A physical count fixes that. From **Inventory → Stock Count**, enter the counted quantity for each product and save; the portal writes the **adjustment** needed to match and marks the product counted (after that its check-out quantity is capped at the real on-hand, not 40). The screen shows the **whole shelf** — it lists every product (paged, with a "Showing X–Y of N" footer and a tally of how many have never been counted at your branch), so nothing is hidden. **Scan to jump** lets you scan a product's barcode to jump straight to its row. If you switch branch or leave with **unsaved counts**, the portal warns you first. Current on-hand by product is on **Inventory → Stock**.

### Month-end physical reconciliation

Physical counts are reconciled on the **Reconcile** screen. You enter the counted quantity for each product and the portal writes the **adjustment (or reversal)** needed to bring recorded on-hand in line with the physical count. A **New adjustment** defaults to **your own branch** so a correction can't land on the wrong warehouse by mistake, and every adjust / reverse / correct dialog shows the **current on-hand** for that product and warehouse plus the **resulting on-hand** after your change (with a warning if it would go negative) — so you're always correcting against the real figure. Nothing is overwritten — every reconciliation entry is an attributed movement with a **"logged by"** note showing who made it, so the audit trail is complete.

**Fixing an entry with Edit (no re-upload needed).** On any line in Reconcile, **Edit** lets you change the **quantity**, the **warehouse**, and — for a check-out — the **technician** it went to. For example, stock checked into Naples that belonged in Orlando: open the line, pick **Orlando**, give a reason, and save. If the line came from an invoice, tick **Move the whole invoice** to move every line on it at once (the invoice is re-filed under the new warehouse). For a check-out handed to the wrong person — Spreader Sticker issued to Mike that went to Logan — pick **Logan** under Technician. Behind the scenes the original is reversed and a corrected entry is posted, so both show in the history and the dispersal reports credit the right technician (reversed and voided check-outs no longer count toward anyone's totals). As the weekly/monthly process states: if something looks wrong, investigate before adjusting.

A full **company-wide physical count** is trued up the same way: on-hand for every product at every branch is set to the counted quantity by writing dated **adjustment** movements (counted − recorded), so nothing is edited directly and the audit trail is preserved. The first such count (dated **July 27, 2026**, all four branches) was loaded this way; future dated counts are applied identically.

### Approved-product catalog, units & divisions

The portal maintains the CEO's **approved-product catalog** with governed units and case **pack sizes**. Every product is classified by **line-of-service division** — **GHP** (General Household Pest), **L&O** (Lawn & Ornamental), **Mosquito**, **Termite**, **Rodent**, or **Other** — so purchasing and usage can be read by division. **Only super admins (Chris, Julie, April) add, edit, or remove catalog products** (including photos, units, divisions, and bulk imports); everyone else works through check-in, check-out, and the Request-new-product flow.

### Alerts

The **Alerts** screen watches your inventory automatically (checks run on each check-in and on demand via "Run checks now"):

- **Low stock / reorder** — flags only chemicals, fertilizers, baits and rodent supplies your technicians actually use. Equipment, tools, PPE and engine oil (sprayers, backpacks, snips, gloves, 2-stroke oil) never appear. An item is flagged only when it is **out of stock or down to about two weeks of supply** at its real pace, and only if technicians drew it on at least 3 days in the last 90 and your branch has bought it at least twice in the last year. Items you buy for a specific job and hand straight out on arrival are not flagged, because zero on hand is normal for them. Each night Canopy has Claude review the list against your branch's real buying and usage history, removes weak suggestions and adds a one-line reason (it never adds items). If an item still isn't needed, tap **Not needed here** on the dashboard's Reorder / low stock card: it is hidden at that warehouse for 90 days, and your note teaches the review. Hidden items are listed under the card with **Undo**.
- **Price increase** — flags a distributor's unit price rising above its trailing average by more than the configurable threshold (default 10%).
- **Duplicate invoice** — catches a repeated distributor invoice number, or a matching date + total.
- **Negative stock** — flags any product showing below zero on hand.
- **Quantity spike** — flags a check-out far larger than a product's norm.
- **Cost-saving opportunity** — surfaces a cheaper equivalent product or the same product cheaper from another distributor.

Acknowledge, dismiss, or **Discuss** (open a thread) any alert. This is how purchasing patterns are spotted and how reordering is driven day to day.

### Inventory dashboard date range

The **Inventory dashboard**'s spend figures (branch spend vs. budget, top spend by category, top products by spend, technician spend) follow the **Spend range** buttons: **Last 30 days · This month · Last month · This quarter · YTD · Last year**, or **Custom range…** to pick any From and To dates in the past. The budget is pro-rated to the months the range covers. On-hand figures are always today's. The **YTD / budget** line on each branch card is always year to date.

### Reports & analysis

> **Portal.** **Inventory → Reports** is a tabbed hub. Each tab has its own filters (with quick **This month / Last month / Last 3 months / Year to date** presets and custom From/To dates) and its own **Export CSV** button that downloads exactly what's on screen — the rows plus the subtotals and totals. A branch-locked manager sees only their own branch; admins and senior leadership see every branch and can filter by branch.

- **Overview.** The at-a-glance picture: purchased vs. dispersed vs. on-hand by warehouse (dollars across all products, units when you pick one product), the per-branch warehouse summary you can expand to products, and the on-hand-by-product table.
- **Purchases.** Everything bought from distributors (your check-ins) in one report. (The separate **Spend** tab was folded in here so there's one set of purchase numbers.) From the top:
  - **Totals:** products, tax and freight, the total, and the number of invoices.
  - A **monthly purchases** chart.
  - Spend **by distributor** and **by chemical category** (Insecticide, Herbicide, Termite and so on, with each category's share). **Unmatched** means invoice lines not yet linked to a catalog product.
  - Totals **by branch**.
  - Every **invoice**, line by line: Product, Category, Qty, Unit, Unit cost and Line total, with the products subtotal.

  It defaults to **this month**. You can filter by branch, distributor, chemical category or product.

  **Include tax & freight:** tick the box to add each invoice's sales tax and freight to the invoice, distributor, month, branch and grand totals (they show as their own column and a **Tax & freight** row). Leave it unticked for product cost only. Tax and freight are charged per invoice, not per product, so they're left out while a category or product filter is on. They come from the invoice footer as the invoice reader reads it at Check-In (or the invoice's total minus its subtotal on older invoices).

  A receipt that was **reversed in Reconcile** no longer counts here (a partly reversed line shows only what stayed in stock), so Purchases always matches what actually went into On-hand.
- **Dispersals.** What went out to technicians (your check-outs), shown as positive units. A **by-technician rollup** (lines, units, estimated value) sits above the full line-item list (Date, Branch, Technician, Product, Qty, Unit, Est. value at product cost). Defaults to **last month**; filter by branch, technician, or product.
- **On-hand.** A point-in-time snapshot of current stock with dollar value — per product, per branch, with unit cost, total value, per-branch value subtotals, and a grand total value. Set an **"As of" date** to see what was on hand on any past date (on-hand as of a date is the sum of every movement up to and including that day). Filter by branch, category (the categories products are actually tagged with), or product. **Update it right there:** on today's view, managers (their own branch) and admins (any branch) can tap a branch's number, enter what's actually on the shelf, add an optional note, and save — no trip to Reconcile. The portal records it as a physical count (the difference posts as an adjustment with your name, and the product shows as counted at that branch); nothing is overwritten. **See why a number is what it is:** in the same dialog, tap **How this number was built** for the full history behind that branch's figure — totals for what was received, checked out, the 10/30 go-live baseline, shelf counts and any reversals or adjustments, then every movement in date order (invoice #, technician, or reason) with a running total. On-hand always follows the flow: everything checked in on an invoice adds to it, and everything dispersed comes off it. **Update on-hand for another product** covers items that aren't on the list because nothing is on hand yet. Past dates are read-only.

## Training Center

> **Portal.** **Training Center** (formerly Training) is where HR assigns and tracks all internal training in one place. It brings together the monthly **Courses** (CEU/onboarding) and the internal **certification program**. Assigning is **HR-driven**: April picks a person and a situation, and the system builds the right course list automatically. The link appears for **admins, HR, and senior leadership**.

The Training Center is organized as **Program → Module → Course**, and a **Certification** is awarded once a group of courses is finished:

- **Program** — *why* training is assigned (Onboarding, Current-Employee Certification, Service Expansion, Sales Advancement, Management Advancement).
- **Module** — a locked, pre-mapped package of courses for one role or move (e.g. *ONB-GHP*, *SVC-PC*, *ADV-SLS*). HR assigns the module; the courses inside it and their order are fixed.
- **Course** — a single training unit with a code (CW-01, PC-05, SLS-08). The last course in a service group is the **field sign-off**.
- **Certification** — the award (CW, FC, the six service certs PC/LAWN/TERM/RX/MOS/WL, CSR, SLS), earned when every course in its group is complete **and** its field sign-off is approved.

**Assigning training (the Assign tab).** Choose the employee, then either **Assign a module** (pick the situation — "New hire, GHP technician," "Technician adding a service," "Moving into Sales," etc. — and the system selects the module) or **Assign a single course**. Before you confirm, a **preview** shows exactly what will happen:

- the courses to complete, in order;
- courses the person already finished, marked **Credited** with their original dates (never reassigned);
- any **prerequisite courses added automatically** with the reason — e.g. a CSR moving into the field gets **Field Core** added ahead of the service courses;
- the certifications this will earn; and
- the earliest start date under the pacing rule.

Confirm, and the person's course list is created. You never build a module or work out what someone has already done — the system does that.

**Guardrails the system enforces for you:**

- **Automatic credit.** Completion is tracked per person per course code across everything, so a lawn tech assigned the GHP module only picks up the GHP courses — the shared Clements Way and Field Core courses show as Credited.
- **Prerequisite guard.** Service modules automatically add Field Core first when it's missing, with a notice.
- **One module per month.** A person can start **one module per calendar month** (an admin setting on the Reports tab; on by default) so written work isn't crammed and field training isn't rushed. Single-course assignments are exempt.
- **Advancement runs in steps.** Sales and Management advancement assign the next module automatically as each is finished, skipping anything already complete — you assign the program once.
- **Certifications are gated on the field sign-off.** A certification is awarded only after every written course **and** the approved field sign-off are in.

**Other tabs.** **Courses** is the monthly CEU/onboarding course admin (unchanged). The **employee record** (open a person from Assign or Reports) shows certifications held, the current assignment with per-course progress, field hours and sign-offs, and full history. **Reports** gives HR assignments in progress by branch and module, stalled courses, field sign-offs waiting on a supervisor, and certifications awarded by month. **Certifications** is the read-only catalog of groups, programs, and modules.

*Course content itself (the lessons inside each code) is being built separately and dropped into these shells over time.*

## Paid Time Off (PTO)

> **Portal (v1).** PTO is requested and approved in the portal.

Time off is handled through the portal rather than by email or spreadsheet:

- **Requesting.** An employee submits a date range and type from their **Time Off** screen. The request goes to their branch supervisor for approval. The form shows their **remaining balance** inline and a **non-blocking warning** if the request runs over that balance (they can still submit — you decide how to handle the overage, e.g. unpaid), and on submit it tells the employee **who it routed to** (branch supervisor or Director of HR).
- **Manager PTO routes to HR.** If the person requesting is a **branch manager or above** (anyone with manager, admin, or super-admin access), the request is **automatically directed to the Director of HR** for approval — not to a branch supervisor. So when *you* (a manager) request time off, it goes to HR; and a manager-level request never lands in your branch queue or reminders. HR approves these from the company-wide **PTO** queue.
- **Approval.** The branch supervisor approves or denies their team's requests from the **PTO** queue (HR/admin can approve any). Manager-level requests are HR/admin-only. Approved days count against the employee's annual PTO allotment; business days (Mon–Fri) in the range are counted automatically.
- **Notifications (email + Inbox).** Both ends of the request are now notified **in the portal Inbox as well as by email**, so nothing is missed if email isn't configured: when a request comes in, the approver gets an Inbox message; when you approve or deny it, the employee gets one.
- **Calendar & balances.** Approved time off appears on the **team and company time-off calendar** so the branch can see who is out, and each employee's balance and history are shown on their time-off screen.

The eligibility, allotment, timing, rollover, and payout **rules** are set by the Employee Handbook's Paid Time Off policies; the portal applies those rules — it does not change them.

## Extra Days Policy

Our service schedule follows a 28-day cycle. Any days beyond the 28th of the month are considered "extra days." This memo helps outline what your responsibilities are on these days.

Technician Responsibilities on Extra Days:

Single Extra Day (i.e., the 29th of the Month):When there is only one extra day in the month, technicians are required to be on-call. On this day, technicians can either:

  - Complete any necessary work, including unserviced jobs due to weather, scheduling
  - Complete any call backs that come in that day, or reschedule the call backs for the next business day (only with the customer’s consent) If there is an emergency that requires immediate treatment, you need to take care of it that day.

Multiple Extra Days (i.e., the 29th, 30th, and 31st of the Month):In months with multiple extra days, technicians will rotate as the designated “on-call” technician. The on-call technician will cover the routes of other technicians who are off during these days, unless the other technicians choose to work (i.e. catching up on missed work due to weather or rescheduling). .

  - Technicians not on-call may use these extra days for vacation or time off, as long as all of their other work has been completed and they have no outstanding unserviced work orders.

Responsibilities if you are the “Covering Technician”:

- You are responsible for extra services until 3 PM. Call backs that come in after 3PM will be scheduled for the following business day.

Scheduling and Handling:

- Only the office is authorized to schedule extra days.
- If a customer requests an extra service and it falls into a gray area, it should be completed as requested.
- For accounts that specifically request their regular technician, the extra service will be handled by the technician on their first day back at work.

Conduct and Procedures:

- Extra days are considered working days; do not make personal plans for these days if you are covering.
- You cannot postpone extra services until the regular technician returns unless the customer requests it through the office.
- Treat extra days with the same priority and attention as your regular route.

Communication:

- The office does not need to be informed of every extra service you are handling; they have other responsibilities to take care of.
- Please respond to your email and schedule with the customer promptly. Services should be scheduled or completed within 24 hours.

Handling Changes:

- If a technician leaves and no replacement is immediately available, the next person in line will take over the extra duties.

## Hurricane Preparedness Guidelines

1. Monitoring and Communication

- Leadership will begin monitoring storms as soon as a system is identified with potential Florida impact.
- Updates and alerts will be communicated via text, email, and the company website.
- A determination on office closures or modified operations will be made at least 24–48 hours prior to expected landfall, depending on severity.

2. Employee & Field Safety

- No technicians or field staff are to operate during tropical storm or hurricane warnings.
- All company vehicles must be secured:
  - Filled with fuel
  - Parked in a safe location away from trees or flood-prone areas
  - Keys secured at the branch if possible
- Employees should ensure personal hurricane preparation is complete and communicate any evacuation plans to their direct manager.

3. Branch Responsibilities (Managers)

Managers at each location are responsible for the following preparation and shutdown tasks:

#### Pre-Storm (When a Watch is Issued):

- Ensure computers and sensitive electronics are unplugged and elevated.
- Secure all exterior items (signs, garbage cans, loose materials).
- Check to ensure the emergency contact list is updated for all team members.

#### Day Before Anticipated Impact:

- Finalize decision with leadership regarding office closure.
- Ensure team is notified of:
  - Branch closure timing
  - Return-to-work expectations
  - Check-in procedures post-storm

### 4. During the Storm

- All operations are suspended.
- Employees should not attempt to access branch offices, customer properties, or use company equipment until all-clear is given.
- Managers will serve as main communication points for their team.

5. Post-Storm Procedures

Branch Managers:

- As soon as safely possible, assess the branch and report the following to Chris, Tim and the Director of Field Operations:
  - Any structural damage
  - Flooding
  - Inventory loss or equipment damage
- Do not resume operations until cleared by leadership.

Technicians:

- Await communication from your manager before returning to the field.
- Report any unsafe conditions, road closures, or damages on your route.

Office Staff:

- Coordinate with managers to reschedule customers and prioritize services impacted by the storm.
- Use customer notes to flag any properties with damage or in inaccessible areas.

6. Customer Communication

- All branches will coordinate to ensure outgoing messaging is consistent.
- If closures are necessary:
  - A notice will be posted to the company website and social media.
  - CSRs will be provided a temporary call script to inform customers of delays.

7. Supplies and Planning

Each branch should have on hand:

- Flashlights & batteries
- Basic first aid supplies
- Copies of emergency procedures
- Plastic sheeting/tarps to cover sensitive equipment
- Fire extinguisher (checked and current)
- Updated printed contact list for employees in case of power/internet loss

## FDACS On-site Document Management

> **Portal (v1).** The on-site documents required by Chapter 482 are tracked in the portal's **Branch Hub** — operator/business licenses and other branch documents are stored with **expiry reminders**, alongside the branch's key vendor and service contacts. Fleet, insurance, and personnel documents live in their own document centers. The list below remains the compliance standard for what must be kept on site.

In accordance with Chapter 482 of the Florida Statutes, pest control branch offices are required to maintain specific documents on-site to ensure compliance with state regulations. The essential documents include:​

- Pest Control Business License: A current and valid license issued by the Florida Department of Agriculture and Consumer Services (FDACS) authorizing the branch to operate.​Florida Senate+1Florida Dept of Ag & Consumer Services+1
- Certified Operator Certificate: Each branch must have a certified operator in charge, holding a valid certificate for the specific category of pest control services provided at that location.​Florida Senate+1Florida Senate+1
- Employee Identification Cards: All employees performing pest control services must possess identification cards issued by FDACS, which should be readily available for inspection. ​Florida Dept of Ag & Consumer Services+6Florida Dept of Ag & Consumer Services+6Florida Dept of Ag & Consumer Services+6
- Training Records: Comprehensive records of training sessions attended by employees, detailing dates, topics covered, and trainer information, to demonstrate compliance with mandatory training requirements. ​
- Pesticide Usage Records: Detailed logs of all pesticides applied, including the product name, amount used, target pests, application sites, dates, and the names of the applicators.​
- Safety Data Sheets (SDS): Accessible SDS for each pesticide and chemical used, providing critical safety and handling information.​
- Equipment Maintenance Logs: Documentation of regular maintenance and calibration of application equipment to ensure proper functioning and accurate pesticide application.​
- Emergency Contact Information: A readily available list of emergency contacts, including local poison control centers, emergency medical services, and FDACS representatives.​
- Insurance Documentation: Proof of current insurance coverage meeting state-mandated minimums for bodily injury and property damage.
- Inspection Reports and Compliance Records: Copies of any inspection reports, compliance notices, or correspondence with regulatory agencies regarding the branch's operations.

It is imperative that all documents above are properly recorded, stored and organized on site in an easy to access manner. These documents should be stored in a filing cabinet. Outside of the cabinet should be labeled.

## Warehouse Safety

> **Portal (v1).** The monthly warehouse safety inspection is completed in the portal (**My Branch → Warehouse Inspection**), which scores each branch and feeds the quarterly scorecard. Supporting branch documents and licenses live in the **Branch Hub** document center with expiry reminders.

In accordance with Florida Statute 482 and associated administrative rules, the warehouse manager or designated safety officer completes this inspection **monthly**. It confirms compliance with chemical storage, safety-equipment availability, and overall cleanliness and organization. Any deficiencies must be corrected promptly, and the record is retained in the portal for inspection by the Florida Department of Agriculture and Consumer Services (FDACS).

Complete it at **My Branch → Warehouse Inspection** (`/my-branch/warehouse` → **Start inspection**). The digital form covers three sections — chemical storage & handling, safety equipment & PPE, and facility & emergency readiness — each answered **Yes or No**. On any **No**, a **Notes** field opens — describe what's wrong, what's needed, or the corrective action you're taking. One inspection is saved per branch per month.

**Take the guided photos.** The form asks for a short set of compliance photos — the chemical storage room (locked + ventilated), the SDS binder, the spill kit, a fire extinguisher close enough to read its current monthly tag, the first-aid kit, the eyewash station, the posted emergency procedures, and a wide shot of the warehouse. Capture or upload each; they're stored with the inspection as proof the branch was actually checked (and they help in an FDACS or OSHA review).

**Create an alert when you need help.** When a No is something the branch can't fix on its own — a missing fire extinguisher, a broken chem-room lock, an empty first-aid kit — write what's needed in the Notes and check **"Create alert — notify supervisor."** On save, that note is sent automatically to the **supervisor**, highlighted on the report, and tracked as **open** on the Warehouse page until it's marked **resolved**. This is the right way to raise a compliance gap you can't close yourself — don't just leave it unaddressed.

**Sign it.** Finish with the **Inspector attestation** — type your name to certify the inspection is accurate as of the date. Your signature is stored on the record (FL 482 / FDACS / OSHA).

**Repeat findings are flagged.** If an item fails two inspections in a row it's marked **repeat** on the form and report, so chronic issues get attention instead of resetting each month.

**Weekly emergency-equipment check.** Separate from the monthly inspection, the Warehouse page has a quick **weekly** check — OSHA expects the **eyewash station to be activated/flushed weekly**. Confirm eyewash, spill kit, exits, and extinguishers each week with **Log this week**.

**Print or save a PDF.** Open any completed inspection from the **History** list to see the read-only report, then use **Print / Save PDF** to print it or save a PDF for FDACS/OSHA or your files.

The inspector and date are captured automatically from your sign-in; there is no paper form to sign — your submission is the attested record. The form is scored and letter-graded, a **critical failure raises an alert to leadership automatically**, and the result feeds the branch's quarterly scorecard.

## Disciplinary / Termination

## Employee Disciplinary Action Procedure

> **Portal (v1) — write-ups are now filed in the portal, not as an editable PDF on the drive.** File a disciplinary record from **My Branch → My Team**, open the team member, and add a **Write-up** record (`/my-branch/team/{id}`). The form carries the Disciplinary Action Form fields (type: verbal / written / suspension / termination, incident details, policy violated, action plan). Your **supervisor e-signature is captured automatically** when you file it, and the record is routed to HR (and, for write-ups, to the Director of Field Operations, the COO, and the Owner) automatically. Collect the **employee's** and **HR's** signatures in-app or by sending a one-time signing link. The procedure below still governs *when* and *how* discipline is applied; the portal is where the record and signatures live. **Who can file:** a branch manager on their own branch's team; any supervisor on the people under them in the org chart, at any branch; the **Sales Director** on every service advisor (from **My Team** in the director's menu); and HR and admins on anyone. The same people can log call-outs, tardies and reminders on that profile. Nobody files on their own profile.

To ensure consistency and fairness in addressing employee conduct and performance issues, the following disciplinary action procedure shall be followed across all departments.

#### 1. Verbal Warnings (For Minor Incidents)

For non-serious or first-time minor violations (e.g., tardiness, minor procedural lapses), a verbal warning may be issued by the immediate supervisor or manager. While a formal write-up is not required at this stage, the incident must still be documented:

- The manager should send a follow-up email summarizing the conversation to the employee and CC their direct supervisor or department head.
- This email serves as a record of the verbal warning and may be referenced in the event of repeated issues.

#### 2. Written Disciplinary Actions (For Serious or Repeated Violations)

Any serious or significant violations (e.g., safety violations, insubordination, misconduct, repeated offenses, or policy breaches) must be documented using the company’s Disciplinary Action Form. This includes incidents that may result in probation, suspension, demotion, or termination.

- The Disciplinary Action Form editable PDF must be completed in full and can be accessed at the following location on the company drive:
  - Management Drive - Write Up Procedures
- Both the manager and the employee must review the form together, and sign it to acknowledge the content and discussion.
- Once signed, the completed form must be submitted to the Director of HR for review and formal placement in the employee’s personnel file.

3. Escalation and Follow-Up

- Repeat infractions or lack of improvement following disciplinary actions may result in further disciplinary measures, up to and including termination.
- The Director of HR will maintain a log of all formal disciplinary actions and track repeat occurrences.
- Managers are responsible for monitoring performance following disciplinary steps and for coordinating with HR on next steps if necessary.

## Employee Disciplinary Action Form

Employee Information:

- Employee Name: __________________________________________
- Employee ID: __________________________________________
- Department: __________________________________________
- Position: __________________________________________
- Supervisor: __________________________________________
- Date of Incident: __________________________________________

Type of Disciplinary Action:

- Verbal Warning
- Written Warning
- Suspension
- Termination
- Other (Specify): __________________________________________

Details of Incident:

- Description of Incident: (Include date, time, location, and specific details of the behavior or performance issue)
- Policy/Procedure Violated: (Specify the company policy or procedure that was violated)

Prior Disciplinary Actions:

- Previous Warnings or Disciplinary Actions: (Include dates and descriptions of any prior issues)

Action Plan:

- Corrective Action Required: (Specify actions the employee must take to improve behavior or performance)
- Deadline for Improvement: __________________________________________

Consequences of Non-Compliance:

- (Specify potential consequences if the employee fails to meet the corrective actions or improve performance)

Employee Statement:

- Employee Comments: (Optional – Employee may provide their perspective or comments regarding the incident)

Signatures:

- Employee Signature: ___________________________ Date: ___________________
- Supervisor Signature: __________________________ Date: ___________________
- HR Representative Signature: __________________________ Date: ___________________

Acknowledgment: By signing this form, I acknowledge that I have discussed the contents with my supervisor and understand the details of the incident, the corrective actions required, and the consequences of non-compliance.

## Termination Policy

> **Portal (v1) — the separation is recorded in the portal.** After the meeting, HR records the departure on the employee's profile in **People / HR** (`/management/people/{id}` → Offboarding): separation type (voluntary / involuntary / layoff / other), reason, last day, and rehire eligibility. Filing it moves the employee to **inactive**, **disables their portal login automatically**, and opens an **exit interview** (which HR completes, or marks as bypassed). Rehire re-activates the profile and login. **Filing an offboarding also sends an automatic coverage-gap alert** to the departing person's supervisor, HR, and the CSR Coordinator: it reads their org-chart "Approved to do" services and flags any that would be left with no (or only one) backup in their branch — e.g. "Bees — no other approved Naples tech" — so interim coverage is arranged before their last day. Keeping each tech's approved services current on the Org Chart is what makes that alert accurate. The in-person meeting and documentation steps below still stand; the portal is the record.

#### Termination Process & Procedure

#### Initiation of Termination Process

#### Who: Branch Manager

  - Notify the COO, Director of HR and Director of Field Operations of the need for termination in writing.
  - Work with HR to gather all supporting documentation (e.g., write-ups, incident reports)

#### Scheduling the Termination Meeting

- Who: Branch Manager
  - Coordinate with the Director of Field Operations and the to be terminated employee to schedule an in person meeting.
  - Notify the COO and HR when the meeting is taking place.
  - Ensure the meeting is conducted in person, unless extraordinary circumstances prevent it.

#### Conducting the Termination Meeting

- Who: Manager and Director of Field Operations
  - Meet with the employee to deliver the termination notice.
  - Explain the decision using the prepared termination letter.
  - Collect the employee’s signature on the termination letter and any related documentation.
  - Retrieve all company-issued items (See termination checklist)
  - Document any items not returned or damaged for further action.
  - Provide any information regarding last pay check, benefits, etc.

## Marketing

## Outbound Marketing Strategy

As we look ahead to the next phase of growth, I want each of you to sharpen your focus on outbound marketing and local relationship-building efforts. These strategies are some of the most effective ways to generate organic sales, expand our reputation in the communities we serve, and deepen the value we bring to existing customers.

We’ve built something special at Clements. People know us for our reliability, responsiveness, and results. Now it’s time to take that presence beyond the service call and into the field — proactively, consistently, and with purpose.

### 1. Industry Networking & Events

Active participation in industry associations and events opens doors that cold leads never will. These are high-leverage environments where trust is built faster because you’re face-to-face with professionals who often need exactly what we offer — they just haven’t met the right pest control partner yet.

- NARPM (National Association of Residential Property Managers): Make it a point to attend local chapter meetings and get involved. Property managers are a high-value audience with long-term contract potential.
- Condo & HOA Expo Attendance: These expos draw decision-makers. Show up informed, approachable, and ready to build relationships.
- Networking Events (5 per year minimum): This can include trade shows, local chamber events, or regional builder/developer meetings. Don’t underestimate the ripple effect of just being in the room with the right people.

Pro Tip: You don’t have to "sell" at these events. Just show up, be sharp, talk shop, and let your follow-through do the selling.

### 2. Office Drop-Offs (5 per month minimum)

These are simple, repeatable, and impactful. A monthly rhythm of dropping off branded materials at key offices helps keep us top of mind — and it signals that we’re a company that shows up.

What to include in each drop-off kit:

- Embroidered canvas tote (reusable and high-quality — it leaves an impression)
- Branded cups, pens, and pet toys (fun, usable, memorable)
- Service catalog that clearly explains all we do

These drop-offs are more than just swag delivery — they’re an opportunity to introduce yourself, check in, and build name recognition. Even a 2-minute interaction can lead to a referral down the road. Also, we will time these around various holidays, and we can rotate the list of offices that you drop off at.

When thinking about where to network, drop off materials, or initiate outreach, keep these groups top of mind:

- Property Managers
- Real Estate Brokers
- Landscaping Companies
- Building Inspectors
- Builders & Developers (e.g., GHO, Lennar, Maronda)

### 3. Networking Lunches (2 per month)

Lunch meetings with existing contacts (or new relationships that you build while networking) are a low-pressure, high-value way to strengthen relationships. These should be casual, personal, and not promotional. No branded materials. No sales pitch. Just real conversation.

Use this time to:

- Learn what’s happening in their business
- Ask about pain points
- Share any quick service wins or stories from the field
- Stay top of mind so when they do need something, we’re the call they make

### 4. Cross-Selling & Upselling Existing Customers

We have thousands of customers who already trust us with one service — but many of them don’t even realize we offer more. That’s a missed opportunity.

Here’s how we change that:

- Each region will receive a list of customers who use one service but are not currently signed up for others (e.g., they use us for General Pest but not Lawn).
- Visit at least 3-5 of these customers each week under the banner of a quality control follow-up. Your goal is to make sure they’re happy — and then educate them about how they can bundle additional services to save money and simplify their life.

These face-to-face visits can be incredibly effective. They show we care, build trust, and open the door to more revenue from customers who already like and trust us.

### 5. Optional Courtesy Calls

### If you or your team members are ahead of schedule or need something extra to do, we can provide outbound calling lists. Use the same script and approach as the in-person visits — start with courtesy, lead with service, and close with value.

This is especially helpful in weeks with bad weather or downtime. It’s proactive, productive, and keeps the flywheel of organic growth spinning.

### Monthly Outbound Marketing Checklist

To help you stay consistent and accountable, follow this monthly checklist:

Let’s lead by example, stay consistent, and approach every outreach effort with a service mindset. When we show up prepared, professional, and genuinely invested in helping people, it pays off — in referrals, in trust, and in long-term business.

---

## Groundwork — your work home

**Groundwork** is where your work lives in the portal. It is the same home for everyone
at Clements, and you reach it from the **Groundwork** button in the top bar on any
screen. It keeps four simple things in one calm place — no separate apps, no clutter:

- **My Work** — everything on your plate.
- **Huddles** — your meetings, with a live agenda and follow-ups.
- **The Greenhouse** — ideas you want to keep but not act on yet.
- **Projects** — work that is bigger than one task, shared with people.

### My Work (your default view)

My Work opens first. It shows every open **To-Do** you own or that was assigned to you
(including follow-ups handed to you in a Huddle), grouped **Overdue · Today · This week ·
Upcoming** and sorted so the most important thing is on top. Priority is shown as a quiet
chip — only **High** and **Urgent** stand out, so the list stays calm.

- **Add a To-Do** with the box at the top: a title is all you need. Open the extra fields
  to set a **due date**, **priority**, a **horizon** (Now / This week / Someday), and — if
  you manage people — who it is **for**.
- **Check it off** with the circle on the left. When you clear everything **due today**,
  Buzz drops by to celebrate — a small, earned moment.
- You create your own To-Dos freely. **Assigning work to someone else** is scoped: a branch
  manager can assign within their own branch team; senior leadership and HR can assign to
  anyone. When you assign a To-Do to another person, they are notified in their Inbox.

### The Greenhouse (so good ideas don't get lost)

Not every idea is ready to be a task. Capture it in **The Greenhouse** and it waits there,
out of your daily list, until you are ready. When the time comes, **grow** it into a To-Do
(give it a horizon and a due date) or into a **Project** when it is bigger than one task.

### Huddles (meetings that actually drive action)

A **Huddle** is a meeting with an agenda, live notes, and follow-ups that go straight onto
people's plates.

1. **Create one** from the Huddles section: give it a name and kind, **draw down an agenda
   template** (Sales Director Weekly, Marketing, Branch / Ops, 1:1) so you are not starting
   from a blank page, and add attendees.
2. **Pick a time.** Choose a length and a starting day and the portal **suggests times**. If
   Google Calendar is connected, it reads everyone's free/busy and offers conflict-free slots;
   if it is not connected yet, it suggests sensible business-hour times. The screen always
   tells you honestly which mode you are in.
3. **Scheduling the Huddle books it on Google.** When Google Calendar is connected, saving a
   Huddle with a start and end time **creates a real event on your (the organizer's) Google
   Calendar, invites the Clements attendees — Google sends the invite emails — and attaches a
   Google Meet link automatically.** The Huddle screen then shows **"Synced to Google Calendar"**
   with a **Join Meet** button, and editing the time/title or adding and removing attendees
   keeps the Google event in step (cancelling the Huddle cancels the event). Only
   `@clementspestcontrol.com` people are invited. If Google is not connected (or the organizer
   is not a company mailbox), the Huddle still saves and the screen offers an **.ics file /
   "Add to Google Calendar"** link so you can place it on a calendar manually.
4. **Run it.** In the Huddle, check off agenda items as you cover them, keep **live notes** as
   a running log, and assign **follow-ups** — each one goes to an attendee with a due date and
   **appears on their My Work immediately** (and notifies them). When the last follow-up is
   closed out, Buzz celebrates.

**Everyone gets a Canopy notice.** When you schedule a Huddle, Canopy sends its own
notification — an **in-app Inbox message and (when email is turned on) an email** — to **every
attendee, including you, the organizer**. (Google only emails the people you invite, never you,
so this makes sure the person who booked it hears about it too.) The notice carries the title,
the date and time (Eastern), the Meet link or location, and a link straight to the Huddle. The
same notice goes out again when you **move the Huddle to a new time** or **add new attendees**
(only the people newly added are notified). Private notes are never included.

**Moving or removing a Huddle.** On the Huddle page you (the organizer, or an admin /
leadership) can:

- **Reschedule** — pick a new time (including **"Find a new time"**, the same conflict-free
  suggestions as when you created it). The Google event updates and everyone is re-notified.
- **Cancel** — the softer option: the Huddle is marked cancelled and the calendar invite is
  withdrawn, but the Huddle and its record are kept.
- **Delete** — for a Huddle that **didn't happen**. This removes it and cancels the calendar
  invite. If the Huddle already has **notes or follow-ups**, delete is blocked — use **Cancel**
  instead so the record stays intact. A confirmation dialog guards the delete.

Former employees no longer appear in the attendee picker, the Add-someone list, or the
suggested-times availability — once a person is marked a former employee they drop off those
lists automatically.

A completed Huddle keeps its notes and each person's follow-ups, so you can look back at what
was decided and who owns what.

### Projects (group work and send it to people)

Use a **Project** when work is bigger than a single To-Do. A project has an owner, members, a
due date, its tasks, and a simple **progress bar**. **"Send to people"** adds a member and
assigns their tasks in one step — they are notified and see the project in their own
Groundwork. Projects stay lightweight on purpose: tasks, people, and progress, not Gantt
charts.

> Work with a record is kept, never deleted — To-Dos are completed or archived, a Huddle that
> actually happened is completed or cancelled (not deleted), and notes and comments are
> append-only, so there is always a trail of what happened. The one exception is a Huddle that
> **never took place**: with no notes or follow-ups it can be deleted outright (and its calendar
> invite withdrawn), since there is no record to preserve.
