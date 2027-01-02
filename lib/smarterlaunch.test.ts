// SmarterLaunch proposal → lead mapping, against the LIVE payload shape (diagnostics
// sample, COO 2026-11-30). Synthetic values — no real customer data.
// Run: npx tsx --conditions=react-server --test lib/smarterlaunch.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeProposal, mapStage, mapBranch, etMonthKey } from "./smarterlaunch";
import { wonMonth, sentMonth, firstYear } from "./smarterlaunch-rollup";

const SENT = {
  uuid: "p-1",
  created_at: "2026-11-28 17:30:04",
  updated_at: "2026-11-28 17:33:52",
  created_by: "Pat Seller",
  user_uuid: "u-1",
  team_name: "Vero",
  customer_account_name: "Test Customer",
  customer_uuid: "c-1",
  customer_address_address1: "1 Main St",
  customer_address_address2: "",
  customer_address_city: "Vero Beach",
  customer_address_postal_code: "32968-3935",
  status: { status_code: "PROPOSAL_SENT", display_name: "Sent" },
  company_location_name: "Vero Beach",
  company_location_uuid: "loc-1",
  initial_billing_amount: "0.00",
  first_year_revenue: "0.00",
  annual_revenue: "0.00",
  first_sent_at: "2026-11-28T17:33:50.640432Z",
  latest_version: {
    is_accepted_signed: false,
    signed_at: null,
    expire_at: "2027-01-27 00:00:00",
    declined_initial_billing_amount: "169.00",
  },
};

test("a sent proposal: status, seller, branch, address, quote value", () => {
  const n = normalizeProposal(SENT)!;
  assert.equal(n.proposalStatus, "Sent");
  assert.equal(n.stage, "proposal");
  assert.equal(n.sellerName, "Pat Seller");
  assert.equal(n.sellerUserUuid, "u-1");
  assert.equal(n.customerName, "Test Customer");
  assert.equal(n.locationName, "Vero Beach");
  assert.equal(mapBranch(n.locationUuid ?? undefined, n.locationName ?? undefined), "vero");
  assert.equal(n.address, "1 Main St");
  assert.equal(n.city, "Vero Beach");
  assert.equal(n.zip, "32968");
  assert.equal(n.firstYearValue, 0);
  assert.equal(n.quotedValue, 169); // offered but not yet selected
  assert.equal(n.sentAt?.toISOString().slice(0, 10), "2026-11-28");
  assert.equal(n.expiresAt?.getUTCFullYear(), 2027);
  assert.equal(n.wonAt, null);
});

test("a signed agreement: closed, signed date, both revenue columns", () => {
  const n = normalizeProposal({
    ...SENT,
    status: { status_code: "PROPOSAL_ACCEPTED", display_name: "Accepted" },
    first_year_revenue: "1,240.00",
    annual_revenue: "900.00",
    initial_billing_amount: "340.00",
    latest_version: { is_accepted_signed: true, signed_at: "2026-12-01 14:05:00" },
  })!;
  assert.equal(n.stage, "closed");
  assert.equal(n.firstYearValue, 1240);
  assert.equal(n.value, 1240);
  assert.equal(n.recurringAnnualValue, 900);
  assert.equal(n.oneTimeValue, 340);
  assert.equal(n.wonAt?.toISOString().slice(0, 10), "2026-12-01");
});

test("the signed flag wins even if the status label is unfamiliar", () => {
  const n = normalizeProposal({ ...SENT, status: { status_code: "PROPOSAL_CUSTOM", display_name: "Custom" }, latest_version: { is_accepted_signed: true } })!;
  assert.equal(n.stage, "closed");
});

test("status codes", () => {
  assert.equal(mapStage("Draft", "PROPOSAL_DRAFT"), "lead"); // "PROPOSAL_" must not read as "proposal"
  assert.equal(mapStage("Sent", "PROPOSAL_SENT"), "proposal");
  assert.equal(mapStage("Viewed", "PROPOSAL_VIEWED"), "proposal");
  assert.equal(mapStage("Accepted", "PROPOSAL_ACCEPTED"), "closed");
  assert.equal(mapStage("Declined", "PROPOSAL_DECLINED"), "lost");
  assert.equal(mapStage("Expired", "PROPOSAL_EXPIRED"), "lost");
});

test("months are Eastern time; a sale counts in the month it was signed", () => {
  assert.equal(etMonthKey(new Date("2026-12-01T03:00:00Z")), "2026-11"); // 10 PM Nov 30 ET
  const base = { createdAt: new Date("2026-11-20T15:00:00Z"), sourceUpdatedAt: null, sentAt: null };
  assert.equal(wonMonth({ ...base, stage: "closed", wonAt: new Date("2026-12-02T15:00:00Z") }), "2026-12");
  assert.equal(wonMonth({ ...base, stage: "proposal", wonAt: null }), null);
  assert.equal(sentMonth({ ...base, stage: "proposal" }), "2026-11"); // past draft but no sent date → created month
  assert.equal(sentMonth({ ...base, stage: "lead" }), null);
  assert.equal(firstYear({ firstYearValue: null, value: 500 }), 500);
});

// Howard 2026-12-26: referral source arriving as a plain string, and services.
test("a plain-string referral source is kept (it used to fall into Other)", () => {
  const n = normalizeProposal({ ...SENT, referral_source: "Google Search" })!;
  assert.equal(n.referralSource, "Google Search");
  assert.equal(n.channel, "google");
  const o = normalizeProposal({ ...SENT, referral_source: { name: "Customer Referral" } })!;
  assert.equal(o.referralSource, "Customer Referral");
  assert.equal(o.channel, "referral");
  assert.equal(normalizeProposal({ ...SENT })!.referralSource, null);
});

test("services come from the service_plan include; unselected plans are skipped; none = null", () => {
  const n = normalizeProposal({ ...SENT, service_plan: [{ name: "Quarterly Pest Control" }, { service_plan: { name: "Lawn Care Program" } }, { name: "Mosquito", is_selected: false }] })!;
  assert.deepEqual(n.services, ["Quarterly Pest Control", "Lawn Care Program"]);
  const one = normalizeProposal({ ...SENT, service_plan: { title: "Termite Bait System" } })!;
  assert.deepEqual(one.services, ["Termite Bait System"]);
  assert.deepEqual(normalizeProposal({ ...SENT, tags: ["Pest", "pest", "Lawn"] })!.services, ["Pest", "Lawn"]);
  assert.equal(normalizeProposal({ ...SENT })!.services, null);
});

// Howard 2027-01-01 (goal sheet split by service): deleted proposals and per-service prices.
test("a deleted proposal is lost and reads Deleted, whatever its last status said", () => {
  const a = normalizeProposal({ ...SENT, deleted_at: "2026-12-20 10:00:00" })!;
  assert.equal(a.stage, "lost"); assert.equal(a.proposalStatus, "Deleted"); assert.equal(a.deleted, true);
  const b = normalizeProposal({ ...SENT, status: { status_code: "PROPOSAL_DRAFT", display_name: "Draft" }, is_deleted: true })!;
  assert.equal(b.stage, "lost");
  const c = normalizeProposal({ ...SENT, status: { status_code: "PROPOSAL_DELETED", display_name: "Deleted" } })!;
  assert.equal(c.stage, "lost"); assert.equal(c.proposalStatus, "Deleted");
  assert.equal(normalizeProposal({ ...SENT })!.deleted, false);
});

test("per-service prices are kept when the service_plan include carries them; unpriced items are null", () => {
  const n = normalizeProposal({
    ...SENT,
    service_plan: [
      { name: "Quarterly Pest Control", initial_price: "129.00", annual_revenue: "480.00", frequency: "Quarterly" },
      { service_plan: { name: "Termite Bait System" }, first_year_revenue: "1,200.00" },
      { name: "Flea Clean-out", initial_billing_amount: "199", is_recurring: false },
      { name: "Lawn Care Program" },
      { name: "Mosquito", is_selected: false, first_year_revenue: "500" },
    ],
  })!;
  assert.deepEqual(n.serviceDetail, [
    { name: "Quarterly Pest Control", amount: 609, oneTime: false },
    { name: "Termite Bait System", amount: 1200, oneTime: null },
    { name: "Flea Clean-out", amount: 199, oneTime: true },
    { name: "Lawn Care Program", amount: null, oneTime: null },
  ]);
  assert.equal(normalizeProposal({ ...SENT })!.serviceDetail, null);
});
