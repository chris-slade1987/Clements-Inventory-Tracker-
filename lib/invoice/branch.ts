// Which warehouse an invoice is received into — from the invoice itself.
// Julie 2026-12-09: "When reading the invoices, use the 'local branch' to choose
// which warehouse the products are being logged into. Do not auto assume they are
// being logged to Naples." (Check-In used to default to the first warehouse
// alphabetically — Naples — for anyone without a home warehouse.)
//
// Order: the distributor's LOCAL BRANCH printed on the invoice (store # or city,
// mapped through the supplier-store table), then the SHIP-TO city. No match → no
// guess: the person picks the warehouse. Pure (client-safe, tested).

export type SupplierStoreRow = { vendor: string; storeLocation: string; branch: string };

/** Known distributor stores → Clements branch (the inventory-reset map). The DB
 *  table (SupplierStore) is merged over this. */
export const DEFAULT_SUPPLIER_STORES: SupplierStoreRow[] = [
  { vendor: "SiteOne", storeLocation: "Vero Beach FL #549", branch: "Vero Beach" },
  { vendor: "SiteOne", storeLocation: "Stuart FL #470", branch: "Stuart" },
  { vendor: "SiteOne", storeLocation: "Port St. Lucie FL #407", branch: "Stuart" },
  { vendor: "SiteOne", storeLocation: "Jupiter FL #494", branch: "Stuart" },
  { vendor: "Helena", storeLocation: "Delray Beach T&O (Boynton Beach FL)", branch: "Stuart" },
  { vendor: "SiteOne", storeLocation: "Orlando FL #15", branch: "Orlando" },
  { vendor: "SiteOne", storeLocation: "Kissimmee FL #10", branch: "Orlando" },
  { vendor: "SiteOne", storeLocation: "Winter Park FL #516", branch: "Orlando" },
  { vendor: "SiteOne", storeLocation: "Naples FL #26", branch: "Naples" },
];

/** Cities that name a branch outright (local branch or ship-to). */
const CITY_BRANCH: [RegExp, string][] = [
  [/\bvero\s*beach\b/, "Vero Beach"],
  [/\bstuart\b/, "Stuart"],
  [/\bport\s*st\.?\s*lucie\b/, "Stuart"],
  [/\bjupiter\b/, "Stuart"],
  [/\b(delray|boynton)\b/, "Stuart"],
  [/\borlando\b/, "Orlando"],
  [/\bkissimmee\b/, "Orlando"],
  [/\bwinter\s*park\b/, "Orlando"],
  [/\bnaples\b/, "Naples"],
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const storeNo = (s: string) => /#\s*(\d+)/.exec(s)?.[1] ?? null;
const sameVendor = (a: string, b: string) => {
  const x = norm(a).replace(/[^a-z]/g, ""), y = norm(b).replace(/[^a-z]/g, "");
  return !!x && !!y && (x.includes(y) || y.includes(x));
};

function branchFromStore(text: string, vendor: string | null, stores: SupplierStoreRow[]): string | null {
  const t = norm(text);
  const no = storeNo(text);
  const pool = vendor ? stores.filter((s) => sameVendor(s.vendor, vendor)) : stores;
  for (const list of [pool, stores]) {
    if (no) {
      const hit = list.find((s) => storeNo(s.storeLocation) === no);
      if (hit) return hit.branch;
    }
    const hit = list.find((s) => t.includes(norm(s.storeLocation).replace(/\s*#\s*\d+$/, "")));
    if (hit) return hit.branch;
  }
  return null;
}

function branchFromCity(text: string): string | null {
  const t = norm(text);
  return CITY_BRANCH.find(([re]) => re.test(t))?.[1] ?? null;
}

export type WarehouseChoice = { warehouseId: string; warehouseName: string; branch: string; reason: string };

export function resolveInvoiceWarehouse(
  inv: { distributor?: string | null; localBranch?: string | null; shipTo?: string | null },
  warehouses: { id: string; name: string }[],
  stores: SupplierStoreRow[] = DEFAULT_SUPPLIER_STORES,
): WarehouseChoice | null {
  const toWh = (branch: string) => warehouses.find((w) => norm(w.name).startsWith(norm(branch)));
  const tries: [string | null | undefined, (s: string) => string | null, string][] = [
    [inv.localBranch, (s) => branchFromStore(s, inv.distributor ?? null, stores) ?? branchFromCity(s), "local branch"],
    [inv.shipTo, branchFromCity, "ship-to"],
  ];
  for (const [text, fn, label] of tries) {
    if (!text || !text.trim()) continue;
    const branch = fn(text);
    const wh = branch ? toWh(branch) : undefined;
    if (branch && wh) return { warehouseId: wh.id, warehouseName: wh.name, branch, reason: `${label} on the invoice: ${text.trim()}` };
  }
  return null;
}
