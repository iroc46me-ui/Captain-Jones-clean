// Offline tests: inspect the route's actual parameterized statements, not a
// live database or carrier. The SQL predicates must also be exercised on a
// disposable Postgres database before release.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const state = { userId: "admin-1", queries: [], results: [] };
globalThis.__deliveryReviewTest = state;
const stubs = new Map([
  ["next/server", "export const NextResponse = { json: (value, init) => Response.json(value, init) };"],
  ["@clerk/nextjs/server", "export async function auth() { return { userId: globalThis.__deliveryReviewTest.userId }; }"],
  ["@neondatabase/serverless", `export function neon() { return async (strings, ...values) => {
    const s = globalThis.__deliveryReviewTest;
    s.queries.push({ sql: strings.join("?"), values });
    if (!s.results.length) throw new Error("Unexpected SQL");
    return s.results.shift();
  }; }`],
]);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (stubs.has(specifier)) return { url: "data:text/javascript," + encodeURIComponent(stubs.get(specifier)), shortCircuit: true };
    if (specifier === "./harbor-shipping-quotes" || specifier.startsWith("../../../../lib/")) return nextResolve(specifier + ".ts", context);
    return nextResolve(specifier, context);
  },
});
const { GET, POST } = await import("../app/api/admin/order-delivery/route.ts");
const { parseDeliveryReview, INSPECTION_HOURS } = await import("../lib/harbor-delivery.ts");
hooks.deregister();

const url = "https://example.invalid/api/admin/order-delivery";
const origin = "https://example.invalid";
const proof = {
  orderId: "order-1", shippingCarrier: "USPS", trackingNumber: "tracking-1",
  deliveredAt: "2026-12-27T18:00:00Z", carrierEvidence: "Carrier record 12345",
  destinationEvidence: "Harbor order record 12345", carrierConfirmed: true, destinationMatched: true,
};
function reset(userId = "admin-1", results = []) {
  Object.assign(state, { userId, queries: [], results: [...results] });
}
function post(body = proof, requestOrigin = origin, contentType = "application/json") {
  return POST(new Request(url, { method: "POST", body: JSON.stringify(body), headers: { origin: requestOrigin, "content-type": contentType } }));
}
test("manual review requires complete evidence and one atomic, administrator-only update", async t => {
  const original = { DATABASE_URL: process.env.DATABASE_URL, HARBOR_ADMIN_CLERK_USER_IDS: process.env.HARBOR_ADMIN_CLERK_USER_IDS };
  Object.assign(process.env, { DATABASE_URL: "offline-only", HARBOR_ADMIN_CLERK_USER_IDS: "admin-1, admin-2" });
  try {
    await t.test("anonymous and seller cannot read or alter delivery records", async () => {
      for (const user of [null, "seller-1", "admin-11"]) {
        reset(user);
        assert.equal((await GET(new Request(url))).status, 403);
        assert.equal((await post()).status, 403);
        assert.equal(state.queries.length, 0);
      }
    });
    await t.test("missing administrator allowlist fails closed", async () => {
      delete process.env.HARBOR_ADMIN_CLERK_USER_IDS;
      reset();
      assert.equal((await post()).status, 403);
      assert.equal(state.queries.length, 0);
      process.env.HARBOR_ADMIN_CLERK_USER_IDS = "admin-1, admin-2";
    });
    await t.test("cross-origin and non-JSON writes rejected", async () => {
      reset();
      assert.equal((await post(proof, "https://other.invalid")).status, 403);
      assert.equal((await post(proof, origin, "text/plain")).status, 415);
      assert.equal(state.queries.length, 0);
    });
    await t.test("both distinct attestations and evidence references are mandatory", async () => {
      reset();
      for (const bad of [
        { carrierConfirmed: false }, { destinationMatched: false }, { destinationMatched: "true" },
        { carrierEvidence: "" }, { destinationEvidence: "  " }, { destinationEvidence: "a".repeat(301) },
        { trackingNumber: "" }, { orderId: "" }, { carrierEvidence: "proof\nother" },
      ]) {
        assert.equal(parseDeliveryReview({ ...proof, ...bad }), null);
        assert.equal((await post({ ...proof, ...bad })).status, 400);
      }
      assert.equal(state.queries.length, 0);
    });
    await t.test("must be a valid exact UTC delivery timestamp", async () => {
      for (const deliveredAt of ["2026-12-27", "2026-12-27T18:00:00", "2026-02-30T18:00:00Z", "2026-12-27T24:00:00Z", "not a date"]) {
        assert.equal(parseDeliveryReview({ ...proof, deliveredAt }), null);
      }
      assert.equal(parseDeliveryReview(proof).deliveredAt, "2026-12-27T18:00:00.000Z");
      assert.equal(INSPECTION_HOURS, 72);
    });
    await t.test("review queue is private, bounded, and requires paid shipped untransferred orders", async () => {
      reset("admin-1", [[]]);
      const response = await GET(new Request(url));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      const q = state.queries[0].sql;
      assert.match(q, /"paymentStatus" = 'PAID'/);
      assert.match(q, /"shippingStatus" = 'SHIPPED'/);
      assert.match(q, /"sellerTransferStatus" IN \('PENDING', 'ON_HOLD', 'DIRECT_STRIPE'\)/);
      assert.match(q, /"stripeTransferId" IS NULL/);
      assert.match(q, /"inspectionEndsAt" IS NULL/);
      assert.match(q, /LIMIT 100/);
      assert.doesNotMatch(q, /buyerEmail|buyerName|guestOrderTokenHash/);
    });
    await t.test("exact order lookup is parameterized and can retrieve recorded audit", async () => {
      reset("admin-1", [[]]);
      assert.equal((await GET(new Request(url + "?orderId=order-1"))).status, 200);
      assert.ok(state.queries[0].values.includes("order-1"));
      assert.match(state.queries[0].sql, /"deliveryVerifiedAt" IS NOT NULL/);
      assert.match(state.queries[0].sql, /"deliveryVerifiedByClerkId"/);
    });
    await t.test("admin queue omits private destination and exact authorized lookup reveals it", async () => {
      const destination = { name: "Test Buyer", line1: "123 Example Avenue", line2: null, city: "Example", state: "AZ", postalCode: "85001", country: "US" };
      reset("admin-1", [[{ id: "order-1", shippingDestination: destination }]]);
      const queue = await (await GET(new Request(url))).json();
      assert.equal(queue.orders[0].shippingDestination, null);
      const query = state.queries[0].sql;
      assert.match(query, /CASE WHEN o\."id" = \?/);
      assert.match(query, /o\."shippingDestinationSource" = \?/);
      assert.match(query, /'DESTINATION_REVIEW'/);
      reset("admin-1", [[{ id: "order-1", shippingDestination: destination }]]);
      const exact = await (await GET(new Request(url + "?orderId=order-1"))).json();
      assert.deepEqual(exact.orders[0].shippingDestination, destination);
    });
    await t.test("verification stores reviewer and both references; clock and held status are server controlled", async () => {
      const row = { id: proof.orderId, deliveredAt: proof.deliveredAt, deliveryVerifiedAt: "2026-12-28T10:00:00Z", inspectionEndsAt: "2026-12-31T10:00:00Z", sellerTransferStatus: "ON_HOLD" };
      reset("admin-2", [[row]]);
      const response = await post({ ...proof, inspectionEndsAt: "2026-01-01", sellerTransferStatus: "RELEASED", userId: "spoofed" });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).order, row);
      assert.equal(state.queries.length, 1);
      const { sql, values } = state.queries[0];
      assert.match(sql, /UPDATE "Order"/);
      assert.match(sql, /"shippingStatus" = 'DELIVERED'/);
      assert.match(sql, /"inspectionEndsAt" = CASE\s+WHEN "stripeCheckoutAccountId" IS NOT NULL\s+THEN \(statement_timestamp\(\) AT TIME ZONE 'UTC'\)\s+ELSE \(statement_timestamp\(\) AT TIME ZONE 'UTC'\) \+ make_interval\(hours => \?::int\)\s+END/);
      assert.match(sql, /"shippingCarrier" = \?/);
      assert.match(sql, /"trackingNumber" = \?/);
      assert.match(sql, /"shippingDestinationSource" = \?/);
      assert.match(sql, /"shippingDestination" IS NOT NULL/);
      assert.match(sql, />= "shippedAt"/);
      assert.match(sql, /<= \(statement_timestamp\(\) AT TIME ZONE 'UTC'\)/);
      assert.match(sql, /"deliveredAt" IS NULL AND "deliveryVerifiedAt" IS NULL/);
      assert.match(sql, /"inspectionEndsAt" IS NULL/);
      assert.match(sql, /"stripeTransferId" IS NULL AND "sellerTransferredAt" IS NULL/);
      assert.match(sql, /"paymentStatus" = 'PAID' AND "shippingStatus" = 'SHIPPED'/);
      assert.match(sql, /"sellerTransferStatus" IN \('PENDING', 'ON_HOLD', 'DIRECT_STRIPE'\)/);
      const assignments = sql.split("WHERE")[0];
      assert.doesNotMatch(assignments, /"sellerTransferStatus"\s*=|"buyerReportedProblemAt"\s*=|"stripeTransferId"\s*=|"sellerTransferredAt"\s*=/);
      for (const value of [72, "admin-2", proof.carrierEvidence, proof.destinationEvidence, proof.trackingNumber, proof.orderId]) assert.ok(values.includes(value));
      for (const value of ["spoofed", "RELEASED", "2026-01-01"]) assert.ok(!values.includes(value));
    });
    await t.test("no eligible matching row yields conflict without alternate write", async () => {
      reset("admin-1", [[]]);
      const response = await post();
      assert.equal(response.status, 409);
      assert.equal(state.queries.length, 1);
    });
    await t.test("database unavailability and query failure do not simulate success", async () => {
      delete process.env.DATABASE_URL;
      reset();
      assert.equal((await post()).status, 503);
      assert.equal(state.queries.length, 0);
      process.env.DATABASE_URL = "offline-only";
      assert.equal((await post()).status, 500);
    });
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
