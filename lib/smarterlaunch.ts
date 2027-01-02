import "server-only";
import { prisma } from "@/lib/prisma";
import { BRANCHES } from "@/lib/management";
import { LEAD_CHANNELS } from "@/lib/sales-leads";
import { leadBranch } from "@/lib/sales-branch-fix";

/**
 * SmarterLaunch API connector (v1) — server-side.
 *
 * SmarterLaunch is the sales CRM. In SmarterLaunch there are no "leads": a lead =
 * a customer + a proposal. We map each PROPOSAL into one `SalesLead` row
 * (`origin="smarterlaunch"`, `externalId` = the proposal uuid) so the existing
 * Sales-Team heat map / lead-source board read it unchanged.
 *
 * DESIGN: webhook-first + one modest daily backfill. There is a HARD BUDGET of
 * 250 API calls/day per company, so we NEVER call the API from a page render; the
 * live feed is the outbound webhook, and the backfill is a small, quota-aware
 * safety net. Quota is read from the per-response headers and persisted so
 * diagnostics can show it.
 *
 * Docs facts baked in here:
 *   - Base `https://api.smarterlaunch.com/api/v1`.
 *   - Auth header is `X-API-Key` (key prefix `sl_live_`). `Authorization: Bearer`
 *     is REJECTED — we never send it.
 *   - Every response is an envelope `{status, code, msg, version, data}`; list
 *     endpoints paginate with `page`/`page_size` and return `current_page`,
 *     `per_page`, `total`.
 *   - Quota headers on every response: `X-Company-Api-Limit` /
 *     `X-Company-Api-Remaining` / `X-Company-Api-Reset`.
 *   - `429` with body `rate_limit.scope` = `company` | `api_key` → STOP until
 *     reset. A route-throttle `429` carries `Retry-After` — honor it (one retry).
 *
 * SECURITY: the API key + webhook secret come from env ONLY (never hardcoded,
 * never sent to the browser, never logged — only booleans/prefixes are logged).
 * This module imports "server-only" so it can never be client-bundled.
 */

const API_KEY = process.env.SMARTERLAUNCH_API_KEY ?? "";
const WEBHOOK_SECRET = process.env.SMARTERLAUNCH_WEBHOOK_SECRET ?? "";
const COMPANY_UUID = process.env.SMARTERLAUNCH_COMPANY_UUID ?? "";
const BASE = (process.env.SMARTERLAUNCH_API_BASE || "https://api.smarterlaunch.com/api/v1").replace(/\/+$/, "");

// include_fields string for the proposal list/detail so one call carries the
// customer, pricing, referral source, assigned user and location inline (keeps us
// far under the daily budget). Unknown fields are ignored server-side, so a
// superset is harmless; override via env if SmarterLaunch names them differently.
// SmarterLaunch /proposals only accepts a fixed enum of include_fields (a 400
// "must be one of the following types" lists them). Valid set discovered live:
//   company, description, expire_at, first_year_revenue, annual_revenue, form,
//   forms_table, has_service_plans_updated, initial_billing_amount,
//   declined_initial_billing_amount, integrations, is_accepted_signed,
//   proposalServicePlans, proposalVersions, proposal_template_data,
//   proposal_values, saved_service_plans, service_plan, settings,
//   signature_photo_url, signed_at, signed_by_ip_address
// We request the ones useful for the lead board (company = customer/company incl.
// location, the revenue/billing amounts, the service plans, and acceptance state).
// Override via env if needed. (customer/referral/advisor are inline on the base
// proposal, not includes — confirmed from the raw sample.)
// COO 2026-11-30: the live sample showed status, seller (`created_by`), location,
// address, the revenue amounts and `first_sent_at` all arrive on the BASE proposal;
// acceptance/expiry ride on `latest_version`. The old superset (forms, drawings,
// service plans, settings) made each proposal ~100 KB, so request only the money +
// acceptance fields now.
const INCLUDE_FIELDS =
  process.env.SMARTERLAUNCH_INCLUDE_FIELDS ||
  "first_year_revenue,annual_revenue,initial_billing_amount,declined_initial_billing_amount,is_accepted_signed,signed_at,expire_at,service_plan";
// service_plan added COO 2026-12-26 (Howard: what services are sold / who bundles).
// Only the plan itself — not forms, drawings, settings or proposalVersions, which
// were what made the old superset ~100 KB a proposal.
// SmarterLaunch validates include_fields as an ARRAY (400 "The include fields must
// be an array." otherwise), so we send it as repeated include_fields[] params.
const INCLUDE_FIELDS_ARR = INCLUDE_FIELDS.split(",").map((s) => s.trim()).filter(Boolean);

// Listing /proposals without a customer_uuid REQUIRES a date range (400 otherwise),
// so the list/backfill/diagnostics pull always sends one. Default lookback window
// (days) + which timestamp to range on; both env-overridable without a code change.
const DEFAULT_RANGE_DAYS = Number(process.env.SMARTERLAUNCH_RANGE_DAYS || "365") || 365;
const DEFAULT_RANGE_TYPE = process.env.SMARTERLAUNCH_RANGE_TYPE || "created_at";
const ymd = (d: Date) => d.toISOString().slice(0, 10); // YYYY-MM-DD

const FETCH_TIMEOUT_MS = 20 * 1000;
const QUOTA_SETTING_KEY = "smarterlaunch:quota";
/** Setting holding the ISO time of the last successful daily backfill. */
export const SL_LAST_BACKFILL_KEY = "smarterlaunch:last_backfill_ok";
// Stop a backfill well short of the 250/day ceiling: never dip remaining below this.
const BUDGET_FLOOR = 40;

/** Live only when all three secrets are present (mirrors WorkWave/Coast gates). */
export function smarterLaunchConfigured(): boolean {
  return Boolean(API_KEY && WEBHOOK_SECRET && COMPANY_UUID);
}

/** The raw webhook secret (server-only; callers compare it constant-time). */
export function webhookSecretConfigured(): boolean {
  return Boolean(WEBHOOK_SECRET);
}
export function getWebhookSecret(): string {
  return WEBHOOK_SECRET;
}

export class SmarterLaunchError extends Error {
  status: number;
  body?: string;
  constructor(message: string, status: number, body?: string) {
    super(message);
    this.name = "SmarterLaunchError";
    this.status = status;
    this.body = body;
  }
}

/** Thrown when the API says to STOP until reset (company/api_key scoped 429). */
export class SmarterLaunchRateLimitError extends SmarterLaunchError {
  scope: string;
  resetAt: string | null;
  constructor(scope: string, resetAt: string | null, body?: string) {
    super(`SmarterLaunch rate limit hit (scope=${scope})`, 429, body);
    this.name = "SmarterLaunchRateLimitError";
    this.scope = scope;
    this.resetAt = resetAt;
  }
}

// ---- Quota tracking --------------------------------------------------------

export type SmarterLaunchQuota = {
  limit: number | null;
  remaining: number | null;
  reset: string | null; // raw header value (epoch or ISO, as sent)
  at: string; // when we recorded it
};

function parseHeaderNum(v: string | null): number | null {
  if (v == null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Persist the last-seen quota headers so diagnostics can show the budget. */
async function recordQuota(headers: Headers): Promise<void> {
  const limit = parseHeaderNum(headers.get("x-company-api-limit"));
  const remaining = parseHeaderNum(headers.get("x-company-api-remaining"));
  const reset = headers.get("x-company-api-reset");
  if (limit == null && remaining == null && !reset) return; // nothing useful
  const quota: SmarterLaunchQuota = { limit, remaining, reset: reset || null, at: new Date().toISOString() };
  await prisma.setting
    .upsert({ where: { key: QUOTA_SETTING_KEY }, create: { key: QUOTA_SETTING_KEY, value: JSON.stringify(quota) }, update: { value: JSON.stringify(quota) } })
    .catch(() => {});
}

/** The last-seen quota (null if we've never made a call). */
export async function getStoredQuota(): Promise<SmarterLaunchQuota | null> {
  const row = await prisma.setting.findUnique({ where: { key: QUOTA_SETTING_KEY } }).catch(() => null);
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as SmarterLaunchQuota;
  } catch {
    return null;
  }
}

/**
 * Best-effort pre-call budget check: refuse a call only when the stored quota
 * clearly shows we're at/below the safety floor AND the reset is still in the
 * future. Optimistic otherwise (a bad/absent reading never blocks the webhook).
 */
export async function hasBudget(floor = BUDGET_FLOOR): Promise<boolean> {
  const q = await getStoredQuota();
  if (!q || q.remaining == null) return true;
  if (q.remaining > floor) return true;
  // remaining is low — only block if the window hasn't reset yet.
  if (q.reset) {
    const resetMs = /^\d+$/.test(q.reset) ? Number(q.reset) * 1000 : Date.parse(q.reset);
    if (Number.isFinite(resetMs) && resetMs < Date.now()) return true; // window already reset
  }
  return false;
}

// ---- Core request ----------------------------------------------------------

function authHeaders(): Record<string, string> {
  // X-API-Key ONLY. Authorization: Bearer is rejected by SmarterLaunch.
  return { Accept: "application/json", "X-API-Key": API_KEY };
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) };
  try {
    return await fetch(url, { cache: "no-store", ...init, headers, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new SmarterLaunchError(`SmarterLaunch request timed out after ${timeoutMs}ms`, 504);
    }
    throw new SmarterLaunchError(`SmarterLaunch request failed: ${err instanceof Error ? err.message : "network error"}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

type Envelope<T> = { status?: unknown; code?: unknown; msg?: unknown; version?: unknown; data?: T };

/**
 * GET a path and return the unwrapped `data`. Records quota from every response.
 * Handles 429: a company/api_key-scoped limit throws SmarterLaunchRateLimitError
 * (caller STOPS until reset); a route throttle honors `Retry-After` and retries
 * once. Never sends `Authorization: Bearer`.
 */
async function apiGet<T = unknown>(path: string, query?: Record<string, string | number | string[] | undefined>): Promise<T> {
  if (!API_KEY) throw new SmarterLaunchError("SmarterLaunch API key is not configured", 0, path);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === "") continue;
    // Arrays go out as repeated `key[]=value` params (SmarterLaunch/Laravel array).
    if (Array.isArray(v)) {
      for (const item of v) if (item !== undefined && item !== "") qs.append(`${k}[]`, String(item));
    } else {
      qs.set(k, String(v));
    }
  }
  const url = `${BASE}${path}${qs.toString() ? `?${qs.toString()}` : ""}`;

  let res = await fetchWithTimeout(url);
  await recordQuota(res.headers);

  if (res.status === 429) {
    const bodyText = (await res.text().catch(() => "")).slice(0, 500);
    const scope = parseRateLimitScope(bodyText);
    if (scope === "company" || scope === "api_key") {
      throw new SmarterLaunchRateLimitError(scope, res.headers.get("x-company-api-reset"), bodyText);
    }
    // Route throttle: honor Retry-After, one retry.
    const ra = Number(res.headers.get("retry-after"));
    await new Promise((r) => setTimeout(r, Number.isFinite(ra) && ra > 0 ? Math.min(ra, 10) * 1000 : 2000));
    res = await fetchWithTimeout(url);
    await recordQuota(res.headers);
  }

  if (!res.ok) {
    // Capture enough of the body to show full validation detail (e.g. the allowed
    // include_fields enum), surfaced in diagnostics.pull.rawBody.
    const body = (await res.text().catch(() => "")).slice(0, 4000);
    throw new SmarterLaunchError(`SmarterLaunch GET ${path} failed (${res.status})`, res.status, body);
  }
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as Envelope<T>;
  // Unwrap the standard envelope; tolerate a bare body just in case.
  return (json && typeof json === "object" && "data" in json ? (json.data as T) : (json as unknown as T));
}

function parseRateLimitScope(body: string): string | null {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    const rl = (j.rate_limit ?? (j.data as Record<string, unknown> | undefined)?.rate_limit) as Record<string, unknown> | undefined;
    const scope = rl?.scope;
    return typeof scope === "string" ? scope : null;
  } catch {
    return null;
  }
}

// ---- Typed-ish endpoint wrappers (shapes are tolerant) ---------------------

export type ProposalListResult = { items: Record<string, unknown>[]; page: number; perPage: number; total: number };

/** One page of proposals. `data` may be a bare array or `{items|data|proposals|results, current_page, per_page, total}`. */
export async function fetchProposalsPage(opts: {
  page?: number;
  pageSize?: number;
  dateRangeStart?: string;
  dateRangeEnd?: string;
  dateRangeType?: string;
  sortBy?: string;
  includeFields?: string[];
}): Promise<ProposalListResult> {
  // SmarterLaunch requires a date range unless a customer_uuid is given, so always
  // send one — default to the last DEFAULT_RANGE_DAYS on DEFAULT_RANGE_TYPE.
  const end = opts.dateRangeEnd ?? ymd(new Date());
  const start = opts.dateRangeStart ?? ymd(new Date(Date.now() - DEFAULT_RANGE_DAYS * 864e5));
  const params = {
    page: opts.page ?? 1,
    page_size: opts.pageSize ?? 50,
    date_range_start: start,
    date_range_end: end,
    date_range_type: opts.dateRangeType ?? DEFAULT_RANGE_TYPE,
    sort_by: opts.sortBy ?? "created_at",
  };
  const include = opts.includeFields ?? INCLUDE_FIELDS_ARR;
  let data: unknown;
  try {
    data = await apiGet<unknown>("/proposals", { ...params, include_fields: include });
  } catch (e) {
    // Service plans make each proposal bigger (added 2026-12-26). If a page with them
    // fails for any reason other than a rate limit, fetch it once without them, so the
    // sync never stalls on the extra detail (those proposals just have no services yet).
    if (e instanceof SmarterLaunchRateLimitError || !include.includes("service_plan")) throw e;
    console.warn("[smarterlaunch] page with service_plan failed; retrying without it");
    data = await apiGet<unknown>("/proposals", { ...params, include_fields: include.filter((f) => f !== "service_plan") });
  }
  return normalizeList(data, opts.page ?? 1, opts.pageSize ?? 50);
}

function normalizeList(data: unknown, page: number, pageSize: number): ProposalListResult {
  if (Array.isArray(data)) return { items: data as Record<string, unknown>[], page, perPage: pageSize, total: data.length };
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    let items: Record<string, unknown>[] = [];
    for (const k of ["items", "data", "proposals", "results", "records", "content"]) {
      if (Array.isArray(o[k])) {
        items = o[k] as Record<string, unknown>[];
        break;
      }
    }
    return {
      items,
      page: pickNum(o, ["current_page", "page"]) || page,
      perPage: pickNum(o, ["per_page", "page_size"]) || pageSize,
      // 0 = the envelope carried no total. (It used to fall back to items.length,
      // which made the backfill think page 1 was the last page.)
      total: pickNum(o, ["total", "total_count", "count"]),
    };
  }
  return { items: [], page, perPage: pageSize, total: 0 };
}

export async function fetchProposal(uuid: string): Promise<Record<string, unknown> | null> {
  const data = await apiGet<unknown>(`/proposals/${encodeURIComponent(uuid)}`, { include_fields: INCLUDE_FIELDS_ARR });
  return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
}

export async function fetchCustomer(uuid: string): Promise<Record<string, unknown> | null> {
  const data = await apiGet<unknown>(`/customers/${encodeURIComponent(uuid)}`);
  return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
}

export async function fetchCustomerAddresses(uuid: string): Promise<Record<string, unknown>[]> {
  const data = await apiGet<unknown>(`/customers/${encodeURIComponent(uuid)}/customer-addresses`);
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    for (const k of ["items", "data", "addresses", "results"]) if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[];
  }
  return [];
}

// ---- Lenient field pickers (response shapes vary; parse defensively) --------

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function pickStr(o: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!o) return undefined;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim() !== "") return v;
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}
function pickNum(o: Record<string, unknown> | null, keys: string[]): number {
  if (!o) return 0;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
      const n = Number(v.replace(/[$,]/g, ""));
      if (Number.isFinite(n) && v.trim() !== "") return n;
    }
  }
  return 0;
}
function pickBool(o: Record<string, unknown> | null, keys: string[]): boolean | undefined {
  if (!o) return undefined;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "boolean") return v;
    if (v === 1 || v === "1" || v === "true") return true;
    if (v === 0 || v === "0" || v === "false") return false;
  }
  return undefined;
}
function pickArr(o: Record<string, unknown> | null, keys: string[]): Record<string, unknown>[] {
  if (!o) return [];
  for (const k of keys) if (Array.isArray(o[k])) return (o[k] as unknown[]).filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  return [];
}

// ---- Mapping SmarterLaunch -> our SalesLead --------------------------------

/**
 * Proposal status -> our funnel stage.
 *   Draft / Pending Review -> "lead"
 *   Sent                   -> "proposal"
 *   Accepted (= won)       -> "closed"
 *   Declined / Archived    -> "lost"
 * Lenient keyword match so renamed/custom statuses still land somewhere sane.
 */
export function mapStage(statusName: string | undefined, statusCode?: string | undefined): string {
  // Live payload: status = { status_code: "PROPOSAL_SENT", display_name: "Sent" }.
  // Strip the "PROPOSAL_" prefix so a draft code can't read as "proposal".
  const t = `${statusName ?? ""} ${(statusCode ?? "").replace(/^PROPOSAL_/i, "")}`.toLowerCase().replace(/_/g, " ");
  if (/accept|won|sold|signed|closed.?won|complete/.test(t)) return "closed";
  if (/declin|archiv|lost|reject|cancel|dead|expire|void|delet|trash/.test(t)) return "lost";
  if (/draft|review/.test(t)) return "lead";
  if (/sent|view|open|propos|deliver|pending/.test(t)) return "proposal";
  return "lead"; // unknown
}

const CHANNEL_KEYS = new Set<string>(LEAD_CHANNELS.map((c) => c.key));

/**
 * Referral-source name -> our marketing channel (bni|referral|google|web|other).
 * A small, easily-tweaked keyword mapper; unknown sources fall through to "other".
 */
export function mapChannel(sourceName: string | undefined): string {
  const t = (sourceName ?? "").toLowerCase();
  if (/\bbni\b|networking/.test(t)) return "bni";
  if (/google|adwords|ppc|\bsem\b|paid.?search|bing|yelp.?ad/.test(t)) return "google";
  if (/web|site|online|internet|form|chat|landing/.test(t)) return "web";
  if (/referr|word.?of.?mouth|friend|neighbor|customer|repeat|existing/.test(t)) return "referral";
  return "other";
}

/**
 * company-provided vs advisor self-generated.
 * Heuristic (best-effort, easily tweaked): inbound / Google / web / company /
 * marketing / call-center sources are company-PROVIDED; a personal referral, BNI,
 * or self-sourced lead is NOT. Defaults to the channel's own `provided` flag, then
 * false.
 */
export function inferProvided(channel: string, sourceName: string | undefined): boolean {
  const t = (sourceName ?? "").toLowerCase();
  if (/company|house|inbound|marketing|call.?center|\bcsr\b|office|front.?desk/.test(t)) return true;
  if (channel === "google" || channel === "web") return true;
  if (channel === "bni" || channel === "referral") return false;
  return LEAD_CHANNELS.find((c) => c.key === channel)?.provided ?? false;
}

// Optional company_location_uuid -> branch key map, supplied via env as JSON
// (e.g. {"<uuid>":"vero"}). Parsed once. Also falls back to a name keyword match.
let LOCATION_MAP: Record<string, string> | null = null;
function locationMap(): Record<string, string> {
  if (LOCATION_MAP) return LOCATION_MAP;
  try {
    const parsed = JSON.parse(process.env.SMARTERLAUNCH_LOCATION_MAP || "{}");
    LOCATION_MAP = parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    LOCATION_MAP = {};
  }
  return LOCATION_MAP;
}

/** Resolve a SmarterLaunch location (uuid and/or name) to one of our branch keys, else null. */
export function mapBranch(locationUuid: string | undefined, locationName: string | undefined): string | null {
  if (locationUuid) {
    const mapped = locationMap()[locationUuid];
    if (mapped && BRANCHES.some((b) => b.key === mapped)) return mapped;
  }
  const t = (locationName ?? "").toLowerCase();
  for (const b of BRANCHES) {
    if (t.includes(b.key) || t.includes(b.label.toLowerCase())) return b.key;
  }
  // Common FL city aliases that identify a branch.
  if (/sebastian|indian river/.test(t)) return "vero";
  if (/jensen|palm city|port salerno|martin county/.test(t)) return "stuart";
  if (/winter park|lake nona|orange county/.test(t)) return "orlando";
  if (/collier|bonita|marco/.test(t)) return "naples";
  return null;
}

/** Sum initial_price + recurring_price across line items / service plans; 0 if none. */
export function sumProposalValue(proposal: Record<string, unknown> | null): number {
  if (!proposal) return 0;
  // Prefer an explicit rolled-up total if the API provides one.
  const explicit = pickNum(proposal, ["total", "total_price", "total_value", "initial_revenue", "amount", "grand_total"]);
  let sum = explicit;
  for (const key of ["line_items", "service_plans", "items", "plans", "services"]) {
    for (const li of pickArr(proposal, [key])) {
      sum += pickNum(li, ["initial_price", "initialPrice"]) + pickNum(li, ["recurring_price", "recurringPrice"]);
    }
  }
  return Math.max(0, Math.round(sum * 100) / 100);
}

type SellerRef = { id: string; name: string; branch: string | null; isAdvisor: boolean };
export type AdvisorMaps = {
  byEmail: Map<string, SellerRef>;
  byName: Map<string, SellerRef>;
  /** Super-admin assignments: SmarterLaunch seller name (normalized) → employee id. */
  overrides: Record<string, string>;
  byId: Map<string, SellerRef>;
};

/** Setting holding super-admin seller assignments ({ "<normalized SL name>": employeeId }). */
export const SL_SELLER_MAP_KEY = "smarterlaunch:seller_map";
export const slNameKey = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Every active employee (not just advisors), so a sale by a technician, manager or
 * leader is attributed too. `isAdvisor` mirrors listServiceAdvisors (Employee.role
 * contains "Advisor" or the login's access level is `sales`).
 */
export async function loadAdvisorMaps(): Promise<AdvisorMaps> {
  const [emps, setting] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "active" },
      select: { id: true, name: true, nickname: true, email: true, branch: true, role: true, user: { select: { accessLevel: true } } },
    }),
    prisma.setting.findUnique({ where: { key: SL_SELLER_MAP_KEY } }).catch(() => null),
  ]);
  const byEmail = new Map<string, SellerRef>();
  const byName = new Map<string, SellerRef>();
  const byId = new Map<string, SellerRef>();
  for (const e of emps) {
    const ref: SellerRef = { id: e.id, name: e.name, branch: e.branch, isAdvisor: /advisor/i.test(e.role ?? "") || e.user?.accessLevel === "sales" };
    byId.set(e.id, ref);
    if (e.email) byEmail.set(e.email.trim().toLowerCase(), ref);
    byName.set(slNameKey(e.name), ref);
    if (e.nickname) {
      const last = e.name.trim().split(/\s+/).slice(-1)[0];
      const k = slNameKey(`${e.nickname} ${last}`);
      if (!byName.has(k)) byName.set(k, ref);
    }
  }
  let overrides: Record<string, string> = {};
  try { overrides = setting?.value ? JSON.parse(setting.value) : {}; } catch { overrides = {}; }
  return { byEmail, byName, overrides, byId };
}

export function matchAdvisor(maps: AdvisorMaps, email?: string, name?: string): SellerRef | null {
  if (name) {
    const o = maps.overrides[slNameKey(name)];
    if (o && maps.byId.has(o)) return maps.byId.get(o)!;
  }
  return (email ? maps.byEmail.get(email.trim().toLowerCase()) : undefined) || (name ? maps.byName.get(slNameKey(name)) : undefined) || null;
}

/** The normalized lead fields we derive from a proposal (+ its resolved context). */
export type NormalizedLead = {
  externalId: string;
  customerUuid: string | null;
  proposalStatus: string | null;
  referralSource: string | null;
  advisorEmail: string | null;
  advisorName: string | null;
  locationUuid: string | null;
  locationName: string | null;
  address: string | null;
  city: string | null;
  zip: string | null;
  lat: number | null;
  lng: number | null;
  stage: string;
  channel: string;
  provided: boolean;
  value: number;
  createdAt: Date | null;
  // Deal-level fields for the weekly Sales Director agenda. null = the payload
  // didn't carry it (left untouched on upsert; shown as "Not tracked").
  wonAt: Date | null; // signed_at / accepted_at
  sourceUpdatedAt: Date | null; // updated_at (dates a loss / status change)
  expiresAt: Date | null; // expire_at
  oneTimeValue: number | null; // initial_billing_amount
  recurringAnnualValue: number | null; // annual_revenue (annualized recurring)
  // Seller + agreement detail (COO 2026-11-30).
  sellerName: string | null; // created_by
  sellerUserUuid: string | null; // user_uuid
  customerName: string | null; // customer_account_name
  sentAt: Date | null; // first_sent_at
  firstYearValue: number | null; // first_year_revenue
  quotedValue: number | null; // open quote $ (first-year if priced, else initial + not-yet-selected)
  services: string[] | null; // service / plan names on the proposal (null = payload carried none)
  serviceDetail: ServiceItemOut[] | null; // per-service prices when the service_plan include carries them
  deleted: boolean; // SmarterLaunch marks the proposal deleted (deleted_at / is_deleted / status)
};

/** A date field, or null when absent/unparseable. */
function pickDate(o: Record<string, unknown> | null, keys: string[]): Date | null {
  const raw = pickStr(o, keys);
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** A money field that may legitimately be 0 — null only when the key is absent. */
function pickMoneyOrNull(o: Record<string, unknown> | null, keys: string[]): number | null {
  if (!o) return null;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return Math.round(v * 100) / 100;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v.replace(/[$,]/g, ""));
      if (Number.isFinite(n)) return Math.round(n * 100) / 100;
    }
    const nested = asObj(v);
    if (nested) {
      const n = pickMoneyOrNull(nested, ["amount", "value", "total"]);
      if (n != null) return n;
    }
  }
  return null;
}

/**
 * Build normalized lead fields from a proposal object plus optional resolved
 * customer / addresses. Everything is defensive: a missing piece just leaves the
 * field null. `extra` lets the webhook pass pieces it already resolved.
 */
export function normalizeProposal(
  proposal: Record<string, unknown>,
  extra: { customer?: Record<string, unknown> | null; addresses?: Record<string, unknown>[] } = {},
): NormalizedLead | null {
  const externalId = pickStr(proposal, ["uuid", "id", "proposal_uuid", "proposalId", "proposal_id"]);
  if (!externalId) return null;

  const customer = extra.customer ?? asObj(proposal["customer"]) ?? asObj(proposal["customer_detail"]);
  const customerUuid =
    pickStr(proposal, ["customer_uuid", "customerUuid", "customer_id"]) ?? pickStr(customer, ["uuid", "id"]) ?? null;

  // Status: { status_code, display_name } (live), an object {name}, or a plain string.
  const statusObj = asObj(proposal["status"]);
  const proposalStatus = pickStr(statusObj, ["display_name", "name", "label"]) ?? pickStr(proposal, ["status", "status_name"]) ?? null;
  const statusCode = pickStr(statusObj, ["status_code", "code"]) ?? null;
  // Acceptance / expiry / signed date live on the latest version in the live payload.
  const latest = asObj(proposal["latest_version"]);
  const both = (keys: string[]) => pickStr(proposal, keys) ?? pickStr(latest, keys);
  const accepted = pickBool(proposal, ["is_accepted_signed"]) ?? pickBool(latest, ["is_accepted_signed"]);

  // Referral source -> channel.
  // The source can arrive as an object ({name}) or a plain string, on the proposal or
  // its customer (COO 2026-12-26: a plain-string referral_source was being dropped, so
  // every lead fell into "Other").
  const refObj = asObj(proposal["referral_source"]) ?? asObj(customer?.["referral_source"] ?? null) ?? asObj(proposal["lead_source"]);
  const referralSource =
    pickStr(refObj, ["name", "label", "description", "display_name", "title"]) ??
    pickStr(proposal, ["referral_source", "referral_source_name", "referralSource", "lead_source", "lead_source_name", "customer_referral_source", "source_name"]) ??
    pickStr(customer, ["referral_source", "referral_source_name", "lead_source"]) ??
    null;

  // Assigned user (advisor) -> email/name.
  const user = asObj(proposal["assigned_user"]) ?? asObj(proposal["referral_user"]) ?? asObj(proposal["user"]);
  const advisorEmail = pickStr(user, ["email"]) ?? pickStr(proposal, ["assigned_user_email"]) ?? null;
  const first = pickStr(user, ["first_name", "firstName"]);
  const last = pickStr(user, ["last_name", "lastName"]);
  const advisorName = [first, last].filter(Boolean).join(" ") || pickStr(user, ["name", "full_name"]) || pickStr(proposal, ["assigned_user_name"]) || null;
  // Live payload: the seller is the plain-string `created_by` ("Graham Foster") + `user_uuid`.
  const createdBy = pickStr(proposal, ["created_by", "created_by_name", "user_name"]);
  const sellerName = createdBy ?? advisorName ?? null;
  const sellerUserUuid = pickStr(proposal, ["user_uuid", "created_by_uuid"]) ?? pickStr(user, ["uuid"]) ?? null;

  // Location -> branch.
  const loc = asObj(proposal["company_location"]) ?? asObj(customer?.["company_location"] ?? null);
  const locationUuid = pickStr(proposal, ["company_location_uuid", "companyLocationUuid"]) ?? pickStr(loc, ["uuid", "id"]) ?? null;
  const locationName = pickStr(loc, ["name", "label"]) ?? pickStr(proposal, ["company_location_name"]) ?? null;

  // Address: the customer's primary customer-address (is_primary), else the first.
  const addrs = extra.addresses ?? pickArr(customer, ["customer_addresses", "addresses"]) ?? [];
  const primary = addrs.find((a) => pickBool(a, ["is_primary", "isPrimary", "primary"])) ?? addrs[0] ?? null;
  // Live payload: the proposal address is flat on the proposal (customer_address_*).
  const line1 = pickStr(primary, ["address1", "address_1", "line1", "street"]) ?? pickStr(proposal, ["customer_address_address1"]);
  const line2 = pickStr(primary, ["address2", "address_2", "line2"]) ?? pickStr(proposal, ["customer_address_address2"]);
  const address = [line1, line2].filter(Boolean).join(", ") || null;
  const city = pickStr(primary, ["city"]) ?? pickStr(proposal, ["customer_address_city"]) ?? null;
  const zipRaw = pickStr(primary, ["postal_code", "postalCode", "zip", "zip_code"]) ?? pickStr(proposal, ["customer_address_postal_code"]) ?? null;
  const zip = zipRaw ? zipRaw.slice(0, 5) : null;
  const lat = primary ? pickNumOrNull(primary, ["latitude", "lat"]) : null;
  const lng = primary ? pickNumOrNull(primary, ["longitude", "lng", "lon", "long"]) : null;

  const channel = mapChannel(referralSource ?? undefined);
  const money = (keys: string[]) => pickMoneyOrNull(proposal, keys) ?? pickMoneyOrNull(latest, keys);
  const firstYearValue = money(["first_year_revenue", "firstYearRevenue"]);
  const oneTime = money(["initial_billing_amount", "initialBillingAmount", "initial_revenue"]);
  const declined = money(["declined_initial_billing_amount"]);
  const annual = money(["annual_revenue", "annualRevenue", "annual_recurring_revenue"]);
  // An open quote's value: first-year revenue once priced; before the customer picks
  // options SmarterLaunch reports 0 there and parks the offered amount in
  // declined_initial_billing_amount — use selected + offered initial (verify).
  const quotedValue = firstYearValue && firstYearValue > 0 ? firstYearValue : (oneTime ?? 0) + (declined ?? 0) || null;
  // Deleted proposals (lead logs, Dec 28: 23 deleted proposals still read Sent/Draft).
  // If the payload says so, the proposal is lost and its status reads "Deleted".
  const deleted =
    Boolean(pickStr(proposal, ["deleted_at", "deletedAt", "trashed_at"])) ||
    pickBool(proposal, ["is_deleted", "deleted", "isDeleted", "is_trashed"]) === true ||
    /delet|trash/i.test(`${statusCode ?? ""} ${proposalStatus ?? ""}`);
  const stage = deleted ? "lost" : accepted === true ? "closed" : mapStage(proposalStatus ?? undefined, statusCode ?? undefined);
  const sentRaw = pickStr(proposal, ["first_sent_at", "sent_at"]);
  const sentAt = sentRaw ? new Date(sentRaw) : null;
  const createdRaw = pickStr(proposal, ["created_at", "createdAt", "created", "date_created"]);
  const created = createdRaw ? new Date(createdRaw) : null;

  return {
    externalId,
    customerUuid,
    proposalStatus: deleted && !/delet|trash/i.test(proposalStatus ?? "") ? "Deleted" : proposalStatus,
    referralSource,
    advisorEmail,
    advisorName,
    locationUuid,
    locationName,
    address,
    city,
    zip,
    lat,
    lng,
    stage,
    channel: CHANNEL_KEYS.has(channel) ? channel : "other",
    provided: inferProvided(channel, referralSource ?? undefined),
    value: firstYearValue ?? sumProposalValue(proposal),
    createdAt: created && !Number.isNaN(created.getTime()) ? created : null,
    wonAt: pickDate(proposal, ["signed_at", "signedAt", "accepted_at", "acceptedAt", "won_at"]) ?? pickDate(latest, ["signed_at", "accepted_at"]),
    sourceUpdatedAt: pickDate(proposal, ["updated_at", "updatedAt", "status_updated_at"]),
    expiresAt: (() => { const r = both(["expire_at", "expires_at", "expireAt", "expiration_date"]); const d = r ? new Date(r) : null; return d && !Number.isNaN(d.getTime()) ? d : null; })(),
    oneTimeValue: oneTime,
    recurringAnnualValue: annual,
    sellerName,
    sellerUserUuid,
    customerName: pickStr(proposal, ["customer_account_name", "customer_primary_contact"]) ?? pickStr(customer, ["name", "account_name"]) ?? null,
    sentAt: sentAt && !Number.isNaN(sentAt.getTime()) ? sentAt : null,
    firstYearValue,
    quotedValue,
    services: extractServices(proposal),
    serviceDetail: extractServiceItems(proposal),
    deleted,
  };
}

export type ServiceItemOut = { name: string; amount: number | null; oneTime: boolean | null };
// Price keys a service_plan item might carry. The include's shape has not been seen on a
// live payload yet (verify with Data Connections → SmarterLaunch → sample); only explicit
// per-item totals are used — never a per-visit price, which can't be compared to a total.
const ITEM_TOTAL_KEYS = ["first_year_revenue", "firstYearRevenue", "total_price", "total", "total_amount", "annual_total", "plan_total"];
const ITEM_INITIAL_KEYS = ["initial_billing_amount", "initial_price", "initialPrice", "initial_amount", "initial_revenue"];
const ITEM_ANNUAL_KEYS = ["annual_revenue", "annualRevenue", "annual_price", "annual_amount", "annual_recurring_revenue"];
/**
 * Service items with their own price, from the same includes extractServices reads.
 * amount = the item's first-year/total $, else initial + annual when either is present,
 * else null (unpriced). oneTime = the item's own frequency flag when present. Returns
 * null when no item carried a name.
 */
export function extractServiceItems(proposal: Record<string, unknown>): ServiceItemOut[] | null {
  const latest = asObj(proposal["latest_version"]);
  const sources = ["service_plan", "service_plans", "proposalServicePlans", "proposal_service_plans", "saved_service_plans"];
  const out: ServiceItemOut[] = [];
  const money = (o: Record<string, unknown>, keys: string[]) => pickMoneyOrNull(o, keys);
  const walk = (v: unknown, depth: number, inherited: Record<string, unknown> | null) => {
    if (depth > 3 || v == null) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1, inherited); return; }
    const o = asObj(v);
    if (!o) return;
    if (o["is_selected"] === false || o["selected"] === false) return;
    const name = pickStr(o, SERVICE_NAME_KEYS);
    if (!name) { for (const k of ["service_plan", "service", "plan"]) if (k in o) walk(o[k], depth + 1, o); return; }
    const src = [o, inherited].filter(Boolean) as Record<string, unknown>[];
    const first = (keys: string[]) => { for (const x of src) { const m = money(x, keys); if (m != null && m > 0) return m; } return null; };
    const total = first(ITEM_TOTAL_KEYS);
    const initial = first(ITEM_INITIAL_KEYS);
    const annual = first(ITEM_ANNUAL_KEYS);
    const amount = total ?? (initial != null || annual != null ? (initial ?? 0) + (annual ?? 0) : null);
    const freq = src.map((x) => pickStr(x, ["frequency", "billing_frequency", "service_frequency", "frequency_name", "billing_type"])).find(Boolean) ?? "";
    const recurringFlag = src.map((x) => pickBool(x, ["is_recurring", "recurring"])).find((b) => b !== undefined);
    const oneTime = /one[\s_-]?time|once|single/i.test(freq) ? true : recurringFlag === false ? true : recurringFlag === true || freq ? false : null;
    out.push({ name: name.replace(/\s+/g, " ").trim(), amount, oneTime });
  };
  for (const src of [proposal, latest]) {
    if (!src) continue;
    for (const k of sources) if (k in src) walk(src[k], 0, null);
  }
  return out.length ? out : null;
}

const SERVICE_NAME_KEYS = ["name", "title", "service_name", "plan_name", "display_name", "label", "service_plan_name"];
/**
 * Service / plan names on a proposal: the `service_plan` include (object or array),
 * `proposalServicePlans` / `saved_service_plans` if present, and any `tags`. Each item
 * may be a string, an object with a name, or wrap a nested `service_plan` / `service`.
 * Returns a de-duplicated list, or null when the payload carried none of these keys.
 */
export function extractServices(proposal: Record<string, unknown>): string[] | null {
  const latest = asObj(proposal["latest_version"]);
  const sources = ["service_plan", "service_plans", "proposalServicePlans", "proposal_service_plans", "saved_service_plans", "services", "tags"];
  let sawKey = false;
  const out: string[] = [];
  const add = (v: string) => {
    const t = v.replace(/\s+/g, " ").trim();
    if (t && t.length <= 120 && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  };
  const walk = (v: unknown, depth: number) => {
    if (depth > 3 || v == null) return;
    if (typeof v === "string") { add(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    const o = asObj(v);
    if (!o) return;
    // Skip plans the customer did not select, when the payload says so.
    if (o["is_selected"] === false || o["selected"] === false) return;
    const name = pickStr(o, SERVICE_NAME_KEYS);
    if (name) add(name);
    else for (const k of ["service_plan", "service", "plan", "items", "service_plans"]) if (k in o) walk(o[k], depth + 1);
  };
  for (const src of [proposal, latest]) {
    if (!src) continue;
    for (const k of sources) {
      if (!(k in src)) continue;
      sawKey = true;
      walk(src[k], 0);
    }
  }
  return sawKey ? out : null;
}

function pickNumOrNull(o: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v) && v !== 0) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      if (Number.isFinite(n) && n !== 0) return n;
    }
  }
  return null;
}

/**
 * Idempotent upsert of one normalized lead into `SalesLead` (origin
 * "smarterlaunch", keyed on externalId = proposal uuid). Matches the advisor by
 * email then name, snapshots the name, resolves the branch. Returns the row id.
 */
export async function upsertLead(norm: NormalizedLead, maps: AdvisorMaps): Promise<string> {
  const seller = matchAdvisor(maps, norm.advisorEmail ?? undefined, norm.sellerName ?? norm.advisorName ?? undefined);
  const sellerKind = seller ? (seller.isAdvisor ? "advisor" : "other") : "unmatched";
  // A service advisor's sale counts for the advisor's own branch (where their goal is
  // counted); others by SmarterLaunch location, else the seller's branch (COO 2026-12-26).
  const branch = leadBranch(seller ?? null, mapBranch(norm.locationUuid ?? undefined, norm.locationName ?? undefined));
  const neighborhood = norm.city || (norm.zip ? `ZIP ${norm.zip}` : null);

  const data = {
    // Only a SERVICE ADVISOR is the lead's advisor — everyone else's sale stays off the
    // advisor boards (and away from advisors), attributed via sellerEmployeeId.
    advisorEmployeeId: seller?.isAdvisor ? seller.id : null,
    advisorName: seller?.name ?? norm.sellerName ?? norm.advisorName ?? null,
    sellerKind,
    sellerEmployeeId: seller?.id ?? null,
    sellerName: norm.sellerName ?? norm.advisorName ?? null,
    sellerUserUuid: norm.sellerUserUuid,
    customerName: norm.customerName,
    branch,
    address: norm.address,
    city: norm.city,
    zip: norm.zip,
    neighborhood,
    lat: norm.lat,
    lng: norm.lng,
    stage: norm.stage,
    value: norm.value,
    customerUuid: norm.customerUuid,
    proposalStatus: norm.proposalStatus,
    origin: "smarterlaunch",
    // Referral source (and the channel / provided flag derived from it) is written only
    // when this payload carries one, so an update without it never wipes a source
    // already captured (COO 2026-12-26). A new lead without one keeps the defaults.
    ...(norm.referralSource ? { referralSource: norm.referralSource, channel: norm.channel, provided: norm.provided } : {}),
    // Only write deal fields the payload actually carried, so a partial webhook
    // never blanks a value captured earlier.
    ...(norm.wonAt ? { wonAt: norm.wonAt } : {}),
    ...(norm.sourceUpdatedAt ? { sourceUpdatedAt: norm.sourceUpdatedAt } : {}),
    ...(norm.expiresAt ? { expiresAt: norm.expiresAt } : {}),
    ...(norm.sentAt ? { sentAt: norm.sentAt } : {}),
    ...(norm.oneTimeValue != null ? { oneTimeValue: norm.oneTimeValue } : {}),
    ...(norm.recurringAnnualValue != null ? { recurringAnnualValue: norm.recurringAnnualValue } : {}),
    ...(norm.firstYearValue != null ? { firstYearValue: norm.firstYearValue } : {}),
    ...(norm.quotedValue != null ? { quotedValue: norm.quotedValue } : {}),
    ...(norm.services ? { services: JSON.stringify(norm.services) } : {}),
    ...(norm.serviceDetail ? { serviceDetail: JSON.stringify(norm.serviceDetail) } : {}),
  };

  const row = await prisma.salesLead.upsert({
    where: { externalId: norm.externalId },
    create: { externalId: norm.externalId, ...data, ...(norm.createdAt ? { createdAt: norm.createdAt } : {}) },
    update: data,
  });
  return row.id;
}

/** Re-attribute stored SmarterLaunch (and hardcoded Sales Center) rows after a super admin assigns a seller name. */
export async function reattributeSeller(sellerName: string): Promise<number> {
  const maps = await loadAdvisorMaps();
  const seller = matchAdvisor(maps, undefined, sellerName);
  const rows = await prisma.salesLead.findMany({ where: { origin: { in: ["smarterlaunch", "salescenter"] }, sellerName }, select: { id: true } });
  if (!rows.length) return 0;
  await prisma.salesLead.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: seller
      ? { sellerKind: seller.isAdvisor ? "advisor" : "other", sellerEmployeeId: seller.id, advisorEmployeeId: seller.isAdvisor ? seller.id : null, advisorName: seller.name }
      : { sellerKind: "unmatched", sellerEmployeeId: null, advisorEmployeeId: null },
  });
  return rows.length;
}

// ---- Daily backfill --------------------------------------------------------

export type SmarterLaunchSyncResult = {
  ok: boolean;
  configured: boolean;
  ranAt: string;
  pages: number;
  fetched: number;
  upserted: number;
  enriched: number;
  historyPages?: number;
  historyDone?: boolean;
  rolledUp?: string[];
  stoppedReason: string | null;
  error?: string;
};

/** Setting tracking the one-time history pull: { start, end, nextPage, done }. */
// v2 (COO 2026-11-30, "values look really light"): ranges on UPDATED date, not
// created — a proposal created in October and signed in November is November
// business, and a created-date pull never saw it.
export const SL_HISTORY_KEY = "smarterlaunch:history_pull_v6"; // v6 (2027-01-02): re-pull once to capture per-service prices + deleted flags (goal sheet split by service); v5: services + plain-string referral sources
/** How far back the one-time history pull reaches (proposal created date). */
// SmarterLaunch went live in November 2026 (COO 2026-11-30) — nothing earlier to pull.
const HISTORY_START = process.env.SMARTERLAUNCH_HISTORY_START || "2026-11-01";

type PullStats = { pages: number; fetched: number; upserted: number; months: Set<string> };

/** Pull pages of one date window until a short page (or the page cap / budget floor). */
async function pullWindow(
  maps: AdvisorMaps,
  win: { start: string; end: string; type: string; firstPage: number; maxPages: number; pageSize: number },
  stats: PullStats,
): Promise<{ nextPage: number; done: boolean; budgetStop: boolean }> {
  let page = win.firstPage;
  let prevFirst: string | null = null;
  for (let n = 0; n < win.maxPages; n++, page++) {
    if (!(await hasBudget())) return { nextPage: page, done: false, budgetStop: true };
    const result = await fetchProposalsPage({ page, pageSize: win.pageSize, dateRangeStart: win.start, dateRangeEnd: win.end, dateRangeType: win.type, sortBy: "created_at" });
    stats.pages++;
    // Done on an empty page, or if the API ignored `page` and repeated the last one.
    const first = (result.items[0]?.uuid as string | undefined) ?? null;
    if (result.items.length === 0 || (first && first === prevFirst)) return { nextPage: page, done: true, budgetStop: false };
    prevFirst = first;
    for (const p of result.items) {
      stats.fetched++;
      const norm = normalizeProposal(p);
      if (!norm) continue;
      await upsertLead(norm, maps);
      stats.upserted++;
      for (const d of [norm.createdAt, norm.sentAt, norm.wonAt, norm.sourceUpdatedAt]) if (d) stats.months.add(etMonthKey(d));
    }
    // Keep paging until an EMPTY page. Never trust the envelope's `total`: the live
    // API sends the PAGE's row count there (100 for a page of 100), which made every
    // pull stop after page 1 (COO 2026-11-30 diagnostics: 27 signed on page 1 alone,
    // 9 stored).
  }
  return { nextPage: page, done: false, budgetStop: false };
}

/** "YYYY-MM" of a date in Eastern time (the business's month). */
export function etMonthKey(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

/**
 * Quota-aware sync (hourly, Vercel Cron). Each run:
 *   1. re-pulls proposals UPDATED in the last `lookbackDays` (all pages — the old
 *      run stopped after page 1), so status changes and signatures land;
 *   2. continues the ONE-TIME history pull (proposals UPDATED since HISTORY_START)
 *      a few pages per run until done (cursor in Setting SL_HISTORY_KEY);
 *   3. rebuilds the monthly funnel numbers for every month it touched
 *      (rollupSmarterLaunch).
 * Stays above the budget floor (250 calls/day/company), bails on a company/api_key
 * rate limit, and is a no-op when not configured. Never throws.
 */
export async function syncSmarterLaunchBackfill(opts: { maxPages?: number; lookbackDays?: number; pageSize?: number; historyPages?: number } = {}): Promise<SmarterLaunchSyncResult> {
  const ranAt = new Date().toISOString();
  const base: SmarterLaunchSyncResult = { ok: false, configured: smarterLaunchConfigured(), ranAt, pages: 0, fetched: 0, upserted: 0, enriched: 0, stoppedReason: null };
  if (!smarterLaunchConfigured()) return { ...base, ok: true, stoppedReason: "not_configured" };

  const maxPages = Math.max(1, Math.min(opts.maxPages ?? 6, 20));
  const pageSize = Math.max(1, Math.min(opts.pageSize ?? 100, 100));
  const lookbackDays = opts.lookbackDays ?? 3;
  const today = new Date().toISOString().slice(0, 10);
  const stats: PullStats = { pages: 0, fetched: 0, upserted: 0, months: new Set() };
  let historyPages = 0;
  let historyDone: boolean | undefined;
  let stoppedReason: string | null = null;

  try {
    if (!(await hasBudget())) return { ...base, ok: true, stoppedReason: "budget_floor" };
    const maps = await loadAdvisorMaps();

    // 1. Recently updated.
    const start = new Date(Date.now() - lookbackDays * 864e5).toISOString().slice(0, 10);
    const recent = await pullWindow(maps, { start, end: today, type: "updated_at", firstPage: 1, maxPages, pageSize }, stats);
    if (recent.budgetStop) stoppedReason = "budget_floor";

    // 2. One-time history pull, a few pages per run.
    const hs = await prisma.setting.findUnique({ where: { key: SL_HISTORY_KEY } }).catch(() => null);
    let cursor: { start: string; end: string; nextPage: number; done: boolean } | null = null;
    try { cursor = hs?.value ? JSON.parse(hs.value) : null; } catch { cursor = null; }
    // (Re)start when there is no cursor, or an unfinished one began before the go-live date.
    if (!cursor || (!cursor.done && cursor.start < HISTORY_START)) cursor = { start: HISTORY_START, end: today, nextPage: 1, done: false };
    if (!cursor.done && !stoppedReason) {
      const before = stats.pages;
      const h = await pullWindow(maps, { start: cursor.start, end: cursor.end, type: "updated_at", firstPage: cursor.nextPage, maxPages: opts.historyPages ?? 8, pageSize }, stats);
      historyPages = stats.pages - before;
      cursor = { ...cursor, nextPage: h.nextPage, done: h.done };
      if (h.budgetStop) stoppedReason = "budget_floor";
      await prisma.setting.upsert({ where: { key: SL_HISTORY_KEY }, update: { value: JSON.stringify(cursor) }, create: { key: SL_HISTORY_KEY, value: JSON.stringify(cursor) } }).catch(() => {});
    }
    historyDone = cursor.done;

    // Leftovers from the pre-fix load (no status/seller) that the November pull didn't
    // return: look each one up directly (≤25 per run, budget-aware). Found → re-mapped;
    // gone in SmarterLaunch (404) → origin "smarterlaunch_removed", which no view reads.
    if (cursor.done && !stoppedReason) {
      const stale = await prisma.salesLead.findMany({ where: { origin: "smarterlaunch", proposalStatus: null }, select: { id: true, externalId: true }, take: 25 });
      for (const r of stale) {
        if (!r.externalId || !(await hasBudget())) break;
        try {
          const detail = await fetchProposal(r.externalId);
          const norm = detail ? normalizeProposal(detail) : null;
          if (norm) {
            await upsertLead(norm, maps);
            for (const d of [norm.createdAt, norm.sentAt, norm.wonAt, norm.sourceUpdatedAt]) if (d) stats.months.add(etMonthKey(d));
          }
        } catch (e) {
          if (e instanceof SmarterLaunchRateLimitError) throw e;
          if (e instanceof SmarterLaunchError && e.status === 404) await prisma.salesLead.update({ where: { id: r.id }, data: { origin: "smarterlaunch_removed" } });
        }
      }
    }

    // 3. Monthly numbers for every month this run touched (and the current month).
    stats.months.add(etMonthKey(new Date()));
    const { rollupSmarterLaunch } = await import("@/lib/smarterlaunch-rollup");
    const rolledUp = await rollupSmarterLaunch([...stats.months]);

    // Record the last SUCCESSFUL backfill so the weekly agenda can show "latest
    // successful sync" (a failed run never moves this).
    await prisma.setting
      .upsert({ where: { key: SL_LAST_BACKFILL_KEY }, update: { value: ranAt }, create: { key: SL_LAST_BACKFILL_KEY, value: ranAt } })
      .catch(() => {});
    return { ...base, ok: true, pages: stats.pages, fetched: stats.fetched, upserted: stats.upserted, historyPages, historyDone, rolledUp, stoppedReason };
  } catch (e) {
    if (e instanceof SmarterLaunchRateLimitError) {
      return { ...base, ok: true, pages: stats.pages, fetched: stats.fetched, upserted: stats.upserted, historyPages, stoppedReason: `rate_limit:${e.scope}`, error: e.message };
    }
    return { ...base, ok: false, pages: stats.pages, fetched: stats.fetched, upserted: stats.upserted, error: e instanceof Error ? e.message : "SmarterLaunch sync failed" };
  }
}

// ---- Status (for diagnostics; no secrets) ----------------------------------

export type SmarterLaunchStatus = {
  configured: boolean;
  base: string;
  authScheme: string;
  companyUuid: string | null;
  env: { apiKey: boolean; webhookSecret: boolean; companyUuid: boolean; apiKeyPrefix: string | null };
};

export function smarterLaunchStatus(): SmarterLaunchStatus {
  return {
    configured: smarterLaunchConfigured(),
    base: BASE,
    authScheme: "X-API-Key: <key>",
    companyUuid: COMPANY_UUID || null,
    env: {
      apiKey: Boolean(API_KEY),
      webhookSecret: Boolean(WEBHOOK_SECRET),
      companyUuid: Boolean(COMPANY_UUID),
      // Log/show only the non-secret prefix, never the key itself.
      apiKeyPrefix: API_KEY ? API_KEY.slice(0, 7) : null,
    },
  };
}
