import { test } from "node:test";
import assert from "node:assert/strict";
import { computeRouteProductionFromOrders, techRouteResolver, fillGainLossRoutes, type OrderStop } from "./branch-production-orders";

const stop = (o: Partial<OrderStop>): OrderStop => ({ order: "", account: "1", route: "28", techName: "BRIAN L", date: "2026-12-10", dollars: 50, done: true, ...o });

test("completion counts service lines; open orders split into left behind vs remaining", () => {
  const [r] = computeRouteProductionFromOrders({
    today: "2026-12-28",
    stops: [
      stop({ order: "1", service: "PC" }), stop({ order: "1", service: "RODENT" }), // 2-service order = 2 stops
      stop({ order: "2", done: false, date: "2026-12-20", dollars: 80, customer: "Smith" }), // past due → left behind with $
      stop({ order: "3", done: false, date: "2026-12-28" }), // today → remaining
      stop({ order: "4", done: false, date: "2026-12-30" }), // future → remaining
      stop({ order: "1", done: false, date: "2026-12-29" }), // already completed elsewhere → not double-counted
    ],
  });
  assert.equal(r.scheduledCount, 5);
  assert.equal(r.completedCount, 2);
  assert.equal(r.completionPct, 40);
  assert.equal(r.remainingCount, 2);
  assert.equal(r.leftBehindCount, 1);
  assert.equal(r.openPastDue[0].dollars, 80);
  assert.equal(r.openPastDue[0].customer, "Smith");
});

test("technician names resolve to route numbers from the phone list, then the PestPac codes", () => {
  const resolve = techRouteResolver(["28 BRIAN L", "17 BRIAN", "315 RENZO", "33 INVOICE"], [
    { name: "Brian Lasneski", techNumber: "28" }, { name: "Brian Krause", techNumber: "17" },
  ]);
  assert.equal(resolve("Lasneski, Brian"), "28");
  assert.equal(resolve("Krause, Brian"), "17");
  assert.equal(resolve("Rodriguez, Renzo"), "315");
  assert.equal(resolve("Unknown, Person"), null);
});

test("Gain & Loss rows without headings take routes from facts only", () => {
  const rows = [
    { account: "10", service: "PC", route: "" }, // headed run
    { account: "11", service: "PC", route: "" }, // schedule account+service
    { account: "12", service: "GR", route: "" }, // schedule account (one route)
    { account: "13", service: "PC", route: "" }, // two routes → unrouted
    { account: "14", service: "PC", route: "" }, // unknown → unrouted
  ];
  const { rows: ok, unrouted } = fillGainLossRoutes(rows, [{ account: "10", service: "PC", route: "205" }], [
    { account: "11", service: "PC", route: "26" }, { account: "12", service: "PC", route: "303" },
    { account: "13", service: "PC", route: "01" }, { account: "13", service: "PC", route: "02" },
  ]);
  assert.deepEqual(ok.map((r) => r.route), ["205", "26", "303"]);
  assert.deepEqual(unrouted.map((r) => r.account), ["13", "14"]);
});
