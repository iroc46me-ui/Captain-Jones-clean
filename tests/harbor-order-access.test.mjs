// Offline lifecycle regression checks. All Clerk, Neon, and Stripe calls are
// replaced with in-memory stubs. No payment keys or database are accessed.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const state = { userId: null, results: [], queries: [], stripeCalls: [], event: undefined, session: undefined };
globalThis.__djjtOrderTestState = state;
const stubs = new Map([
  ["next/server", `export const NextResponse = { json(value, init) {
    const response = Response.json(value, init);
    response.cookies = { set(name, value, options) {
      response.headers.append("set-cookie", name+"="+value+"; Path="+options.path+
      "; Max-Age="+options.maxAge+(options.httpOnly?"; HttpOnly":"")+
      (options.secure?"; Secure":"")+"; SameSite="+options.sameSite);
    } };
    return response;
  } };`],
  ["@clerk/nextjs/server", `export async function auth() { return { userId: globalThis.__djjtOrderTestState.userId }; }`],
  ["@neondatabase/serverless", `export function neon() { return async (strings, ...values) => {
    const s = globalThis.__djjtOrderTestState;
    s.queries.push({ sql: strings.join("?"), values });
    if (!s.results.length) throw new Error("Unexpected SQL");
    return s.results.shift();
  }; }`],
  ["stripe", `export default class Stripe {
    checkout = { sessions: {
      retrieve: async (...args) => { const s = globalThis.__djjtOrderTestState; s.stripeCalls.push(["retrieve", ...args]); return s.session; },
      create: async (...args) => { const s = globalThis.__djjtOrderTestState; s.stripeCalls.push(["create", ...args]); return s.session; },
      expire: async (...args) => { const s = globalThis.__djjtOrderTestState; s.stripeCalls.push(["expire", ...args]); return { status: "expired", payment_status: "unpaid" }; }
    } };
    webhooks = { constructEvent: (...args) => { const s = globalThis.__djjtOrderTestState; if (args[1] !== "signed-test-event") throw new Error("Bad signature"); return s.event; } };
  }`],
]);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (stubs.has(specifier)) return { url: "data:text/javascript," + encodeURIComponent(stubs.get(specifier)), shortCircuit: true };
    if (specifier.startsWith("../../../lib/") || (specifier === "./guest-checkout" || specifier === "./harbor-shipping-quotes")) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});
const { GET, POST } = await import("../app/api/checkout-session/route.ts");
const { POST: startCheckout } = await import("../app/api/create-checkout-session/route.ts");
const { POST: webhook } = await import("../app/api/stripe-webhook/route.ts");
const { GET: sellerOrders, PATCH: markShipped } = await import("../app/api/seller-orders/route.ts");
const { checkoutShippingDestination, parseStoredDestination, supportedShipping } = await import("../lib/harbor-shipping.ts");
const { guestOrderCookieName, guestOrderCookieHash, canReportOrderProblem } = await import("../lib/harbor-order-access.ts");
hooks.deregister();

const sessionId = "cs_test_HarborExample";
const token = "a".repeat(64);
const hash = createHash("sha256").update(token).digest("hex");
const cookie = `${guestOrderCookieName(sessionId)}=${token}`;
const destination = { name: "Test Buyer", line1: "123 Example Avenue", line2: "Unit 4", city: "Example", state: "AZ", postalCode: "85001", country: "US" };
const stripeDestination = { name: destination.name, address: { line1: destination.line1, line2: destination.line2, city: destination.city, state: destination.state, postal_code: destination.postalCode, country: destination.country } };
const destinationSession = { shipping_address_collection: { allowed_countries: ["US"] }, collected_information: { shipping_details: stripeDestination } };
const site = "https://example.invalid";
const receiptUrl = `${site}/api/checkout-session?session_id=${sessionId}`;
const initialRecord = {
  source: "recorded", title: "Brass lamp", slug: "brass-lamp", seller: "Workshop",
  amountCents: 5000, createdAt: "2026-12-27T10:00:00Z", paymentStatus: "PAID",
  buyerReportedProblemAt: null, buyerProblemDetails: null, sellerTransferStatus: "PENDING",
  stripeTransferId: null, sellerTransferredAt: null, orderDbId: "order-1", buyerUserId: null,
  listingId: "listing-1", sellerId: "seller-1",
};
const listing = { id: "listing-1", slug: "brass-lamp", title: "Brass lamp", priceCents: 5000, sellerId: "seller-1", status: "ACTIVE", shipping: "Free Shipping", category: "Antiques" };

function reset({ userId = null, results = [], session, event } = {}) {
  Object.assign(state, { userId, results: [...results], queries: [], stripeCalls: [], session, event });
}
function receipt(cookieValue) {
  return new Request(receiptUrl, { headers: cookieValue ? { cookie: cookieValue } : {} });
}
function report(cookieValue, origin = site, session = sessionId, details = "The package arrived damaged.") {
  return new Request(`${site}/api/checkout-session`, {
    method: "POST", headers: { "Content-Type": "application/json", origin, ...(cookieValue ? { cookie: cookieValue } : {}) },
    body: JSON.stringify({ sessionId: session, details }),
  });
}
function webhookRequest(signature = "signed-test-event") {
  return new Request(`${site}/api/stripe-webhook`, { method: "POST", body: "simulation", headers: { "stripe-signature": signature } });
}

test("guest receipt access and problem recording use the existing checkout and Order", async (t) => {
  const configuration = {
    DATABASE_URL: "simulation-only", STRIPE_SECRET_KEY: "sk_test_simulated",
    STRIPE_WEBHOOK_SECRET: "whsec_simulated", STRIPE_EXPECTED_MODE: "test",
    ENABLE_MARKETPLACE_PAYMENTS: "true", PAYMENT_MAINTENANCE_MODE: "false", MARKETPLACE_SITE_URL: site,
  };
  const previous = Object.fromEntries(Object.keys(configuration).map(key => [key, process.env[key]]));
  Object.assign(process.env, configuration);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Unexpected external fetch"); };
  try {
    await t.test("session identifier alone is not a guest receipt credential", async () => {
      reset();
      assert.equal((await GET(receipt())).status, 404);
      assert.equal(state.queries.length, 0);
      assert.equal(state.stripeCalls.length, 0);
      const invalid = await GET(new Request(`${site}/api/checkout-session?session_id=bad`));
      assert.equal(invalid.status, 400);
    });
    await t.test("cookie hash is scoped to its session, rejects ambiguity and is never the plaintext", () => {
      assert.equal(guestOrderCookieHash(receipt(cookie), sessionId), hash);
      assert.equal(guestOrderCookieHash(receipt(cookie), "cs_test_Other"), null);
      assert.equal(guestOrderCookieHash(receipt(cookie+"; "+cookie), sessionId), null);
      assert.equal(guestOrderCookieHash(receipt(guestOrderCookieName(sessionId)+"=short"), sessionId), null);
    });
    await t.test("live checkout uses automatic tax and preserves seller commission", async () => {
      reset({
        results: [[listing], [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim" }], [{ id: listing.id }]],
        session: { id: "cs_live_simulated", url: "https://checkout.stripe.com/simulation" },
      });
      process.env.STRIPE_EXPECTED_MODE = "live";
      process.env.STRIPE_SECRET_KEY = "sk_live_simulated";
      try {
        const response = await startCheckout(new Request(site + "/api/create-checkout-session", {
          method: "POST", body: JSON.stringify({ slug: listing.slug }), headers: { "Content-Type": "application/json" },
        }));
        assert.equal(response.status, 200);
        assert.equal(state.stripeCalls[0][0], "create");
        const options = state.stripeCalls[0][1];
        assert.equal(options.automatic_tax.enabled, true);
        assert.equal(options.metadata.feePercent, "10");
        assert.equal(Number(options.metadata.harborFeeInCents), Math.round(listing.priceCents * 0.10));
        assert.equal(options.payment_intent_data.application_fee_amount, Number(options.metadata.harborFeeInCents));
      } finally {
        process.env.STRIPE_EXPECTED_MODE = "test";
        process.env.STRIPE_SECRET_KEY = "sk_test_simulated";
      }
    });
    await t.test("guest checkout writes a private receipt cookie before the redirect", async () => {
      reset({ results: [[listing], [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim" }], [{ id: listing.id }]],
        session: { id: sessionId, url: "https://checkout.stripe.com/simulation" } });
      const response = await startCheckout(new Request(`${site}/api/create-checkout-session`, {
        method: "POST", body: JSON.stringify({ slug: listing.slug }), headers: { "Content-Type": "application/json" },
      }));
      assert.equal(response.status, 200);
      const data = await response.json();
      const receivedHash = createHash("sha256").update(data.guestCheckoutToken).digest("hex");
      assert.equal(data.guestSessionId, sessionId);
      assert.equal(state.queries[0].values.includes(receivedHash), true);
      const setCookie = response.headers.get("set-cookie");
      assert.match(setCookie, /HttpOnly; Secure; SameSite=lax/);
      assert.match(setCookie, /Path=\/api\/checkout-session/);
      assert.ok(setCookie.startsWith(guestOrderCookieName(sessionId)+"="+data.guestCheckoutToken));
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(state.stripeCalls[0][0], "create");
    });
    await t.test("new checkout honors permanent 8% founding commission and 10% otherwise, without a commission cap", async () => {
      const now = Date.now();
      const past = new Date(now - 86_400_000 * 2).toISOString();
      const future = new Date(now + 86_400_000 * 30).toISOString();
      const promotion = { foundingCrewJoinedAt: past, foundingFeeStartsAt: past, foundingFeeEndsAt: future };
      for (const [dates, priceCents, rate, expectedFee] of [
        [{}, 5000, 10, 500],
        [promotion, 5000, 8, 400],
        [{ ...promotion, foundingFeeEndsAt: new Date(now - 86_400_000).toISOString() }, 5000, 8, 400],
        [{ ...promotion, foundingFeeEndsAt: null }, 5000, 8, 400],
        [{}, 1_000_000, 10, 100_000],
        [promotion, 1_000_000, 8, 80_000],
        [{}, 1999, 10, 200],
      ]) {
        reset({ results: [[{ ...listing, priceCents }], [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim", ...dates }], [{ id: listing.id }]],
          session: { id: sessionId, url: "https://checkout.stripe.com/simulation" } });
        const response = await startCheckout(new Request(site + "/api/create-checkout-session", {
          method: "POST", body: JSON.stringify({ slug: listing.slug }), headers: { "Content-Type": "application/json" },
        }));
        assert.equal(response.status, 200);
        const options = state.stripeCalls[0][1];
        assert.equal(options.metadata.feePercent, String(rate));
        assert.equal(options.metadata.harborFeeInCents, String(expectedFee));
        assert.equal(options.metadata.sellerAmountInCents, String(priceCents - expectedFee));
        assert.equal(options.line_items[0].price_data.unit_amount, priceCents);
        assert.deepEqual(options.payment_intent_data.metadata, options.metadata);
      }
    });
    await t.test("registered checkout still uses account ownership without a guest cookie", async () => {
      reset({ userId: "clerk-owner", results: [[{ id: "buyer-1" }], [listing],
        [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim" }], [{ id: listing.id }]],
        session: { id: sessionId, url: "https://checkout.stripe.com/simulation" } });
      const response = await startCheckout(new Request(`${site}/api/create-checkout-session`, {
        method: "POST", body: JSON.stringify({ slug: listing.slug }), headers: { "Content-Type": "application/json" },
      }));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal((await response.json()).guestCheckoutToken, undefined);
      assert.equal(state.stripeCalls[0][1].metadata.buyerUserId, "buyer-1");
    });
    await t.test("only seller-confirmed included shipping starts checkout; address and shipping terms are not buyer-controlled", async () => {
      for (const [shipping, category] of [["Buyer Pays Shipping", "Antiques"], ["Local Pickup", "Antiques"], ["Free Shipping", "Local Pickup"], [null, "Antiques"]]) {
        reset({ results: [[], [{ ...listing, shipping, category, reservedUntil: null }]] });
        const response = await startCheckout(new Request(site + "/api/create-checkout-session", {
          method: "POST", body: JSON.stringify({ slug: listing.slug, shipping: "Free Shipping", destination }), headers: { "Content-Type": "application/json" },
        }));
        assert.equal(response.status, 409);
        assert.equal((await response.json()).code, "FULFILLMENT_UNAVAILABLE");
        assert.equal(state.stripeCalls.length, 0);
        assert.match(state.queries[0].sql, /"shipping" = \?/);
        assert.match(state.queries[0].sql, /"category" IS DISTINCT FROM 'Local Pickup'/);
        assert.ok(state.queries[0].values.includes("Free Shipping"));
      }
      reset({ results: [[listing], [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim" }], [{ id: listing.id }]],
        session: { id: sessionId, url: "https://checkout.stripe.com/simulation" } });
      const response = await startCheckout(new Request(site + "/api/create-checkout-session", {
        method: "POST", body: JSON.stringify({ slug: listing.slug, destination, shipping: "Local Pickup" }), headers: { "Content-Type": "application/json" },
      }));
      assert.equal(response.status, 200);
      const options = state.stripeCalls[0][1];
      assert.deepEqual(options.shipping_address_collection, { allowed_countries: ["US"] });
      assert.equal(options.metadata.shippingTerms, "Free Shipping");
      assert.equal(options.line_items[0].price_data.unit_amount, listing.priceCents);
      assert.ok(!JSON.stringify(options.metadata).includes(destination.line1));
      assert.equal(options.shipping_details, undefined);
    });
    await t.test("accepted shipping quote locks current price and ZIP and charges exact server amounts", async () => {
      const quoteId = "a9f92ea0-f591-4d3e-b48e-adaf53cc104a";
      const quoted = { ...listing, shipping: "Buyer Pays Shipping", shippingRevision: 2, reservedShippingQuoteId: quoteId };
      const request = () => new Request(site + "/api/create-checkout-session", {
        method: "POST", body: JSON.stringify({ slug: listing.slug, quoteId, shippingCents: 1, priceCents: 1, feePercent: 0 }),
        headers: { "Content-Type": "application/json" },
      });
      reset();
      assert.equal((await startCheckout(request())).status, 401);
      assert.equal(state.stripeCalls.length, 0);
      reset({ userId: "clerk-owner", results: [[{ id: "buyer-1" }], [], [{ ...quoted, reservedShippingQuoteId: null }]] });
      assert.equal((await startCheckout(request())).status, 409);
      assert.equal(state.stripeCalls.length, 0);
      reset({ userId: "clerk-owner", results: [[{ id: "buyer-1" }], [quoted], [], []] });
      assert.equal((await startCheckout(request())).status, 503);
      assert.equal(state.stripeCalls.length, 0);
      assert.match(state.queries.at(-1).sql, /"reservedShippingQuoteId" = NULL/);
      for (const [dates, rate, fee] of [[{}, 10, 625], [{ foundingCrewJoinedAt: new Date(Date.now()-86400000), foundingFeeStartsAt: new Date(Date.now()-86400000), foundingFeeEndsAt: new Date(Date.now()+86400000) }, 8, 500]]) {
        reset({ userId: "clerk-owner", results: [[{ id: "buyer-1" }], [quoted], [{ shippingCents: 1250, destinationZip: "85001" }],
          [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim", ...dates }], [{ id: listing.id }]],
          session: { id: sessionId, url: "https://checkout.stripe.com/simulation" } });
        const response = await startCheckout(request());
        assert.equal(response.status, 200);
        const options = state.stripeCalls[0][1];
        assert.deepEqual(options.line_items.map(i => i.price_data.unit_amount), [5000,1250]);
        assert.equal(options.metadata.shippingQuoteId, quoteId);
        assert.equal(options.metadata.itemAmountCents, "5000");
        assert.equal(options.metadata.shippingAmountCents, "1250");
        assert.equal(options.metadata.feePercent, String(rate));
        assert.equal(options.metadata.harborFeeInCents, String(fee));
        assert.equal(options.metadata.sellerAmountInCents, String(6250-fee));
        assert.match(options.cancel_url, /&quote=/);
        assert.match(state.queries[1].sql, /q\."acceptedAt" IS NOT NULL AND q\."supersededAt" IS NULL/);
        assert.match(state.queries[1].sql, /q\."listingRevision" = l\."shippingRevision"/);
        assert.deepEqual(options.payment_method_types, ["card"]);
      }
    });
    await t.test("quoted paid webhook verifies exact agreement, total and ZIP; mismatch holds shipment", async () => {
      const quoteId = "a9f92ea0-f591-4d3e-b48e-adaf53cc104a";
      const reserved = { ...listing, shipping: "Buyer Pays Shipping", shippingRevision: 2, reservedShippingQuoteId: quoteId,
        reservedByUserId: "buyer-1", reservationId: "reservation-1", guestCheckoutTokenHash: null };
      const base = { ...destinationSession, id: sessionId, mode: "payment", currency: "usd", payment_status: "paid",
        client_reference_id: "reservation-1", amount_total: 6250, payment_intent: "pi_test_example",
        customer_details: { email: "example@example.invalid" },
        metadata: { listingId: listing.id, listingSlug: listing.slug, sellerId: listing.sellerId,
          reservationId: "reservation-1", checkoutType: "registered", buyerUserId: "buyer-1",
          shippingTerms: "Buyer Pays Shipping", shippingQuoteId: quoteId, itemAmountCents: "5000",
          shippingAmountCents: "1250", feePercent: "10", harborFeeInCents: "625", sellerAmountInCents: "5625" } };
      for (const zip of ["85001", "85002"]) {
        reset({ event: { livemode: false, type: "checkout.session.completed", data: { object: base } },
          results: [[], [reserved], [{ shippingCents: 1250, destinationZip: zip }], [{ id: "order-1" }]] });
        assert.equal((await webhook(webhookRequest())).status, 200);
        const final = state.queries.at(-1);
        assert.match(final.sql, /"shippingQuoteId", "itemAmountCents", "shippingAmountCents"/);
        for (const v of [quoteId,6250,5000,1250,625,5625]) assert.ok(final.values.includes(v));
        assert.ok(final.values.includes(zip === "85001" ? "AWAITING_SHIPMENT" : "DESTINATION_REVIEW"));
        assert.ok(final.values.includes(zip === "85001" ? "PENDING" : "ON_HOLD"));
        assert.equal(final.values.includes(JSON.stringify(destination)), zip === "85001");
      }
      reset({ event: { livemode: false, type: "checkout.session.completed", data: { object: { ...base, amount_total: 5000 } } },
        results: [[], [reserved], [{ shippingCents: 1250, destinationZip: "85001" }]] });
      assert.equal((await webhook(webhookRequest())).status, 409);
      assert.equal(state.queries.length, 3);
      reset({ event: { livemode: false, type: "checkout.session.completed", data: { object: { ...base, metadata: { ...base.metadata, shippingQuoteId: null } } } },
        results: [[], [reserved]] });
      assert.equal((await webhook(webhookRequest())).status, 409);
      assert.equal(state.queries.length, 2);
    });
    await t.test("Stripe destination parser uses shipping fields only and fails closed on missing, foreign, or conflicting addresses", () => {
      assert.equal(supportedShipping("Free Shipping", "Antiques"), true);
      assert.equal(supportedShipping("Free Shipping", "Local Pickup"), false);
      const valid = { ...destinationSession, metadata: { shippingTerms: "Free Shipping" } };
      assert.deepEqual(checkoutShippingDestination(valid), destination);
      assert.deepEqual(checkoutShippingDestination({ ...valid, collected_information: null, shipping_details: stripeDestination }), destination);
      assert.equal(checkoutShippingDestination({ ...valid, collected_information: null, customer_details: { address: stripeDestination.address } }), null);
      assert.equal(checkoutShippingDestination({ ...valid, metadata: {} }), null);
      assert.equal(checkoutShippingDestination({ ...valid, shipping_address_collection: null }), null);
      assert.equal(checkoutShippingDestination({ ...valid, shipping_details: { ...stripeDestination, address: { ...stripeDestination.address, line1: "Conflicting street" } } }), null);
      assert.equal(checkoutShippingDestination({ ...valid, collected_information: { shipping_details: { ...stripeDestination, address: { ...stripeDestination.address, country: "CA" } } } }), null);
      assert.equal(parseStoredDestination({ ...destination, postalCode: "invalid" }), null);
      assert.equal(parseStoredDestination({ ...destination, line1: "Bad\nAddress" }), null);
      assert.deepEqual(parseStoredDestination({ ...destination, email: "not-needed@example.invalid" }), destination);
    });
    await t.test("guest origin mismatch never creates a payable Stripe session", async () => {
      reset({ results: [[listing], [{ id: "seller-1", name: "Workshop", stripeAccountId: "acct_sim" }], []] });
      const response = await startCheckout(new Request("https://preview.invalid/api/create-checkout-session", {
        method: "POST", body: JSON.stringify({ slug: listing.slug }), headers: { "Content-Type": "application/json" },
      }));
      assert.equal(response.status, 503);
      assert.equal(state.stripeCalls.length, 0);
      assert.match(state.queries.at(-1).sql, /"reservationId" = NULL/);
    });
    await t.test("webhook atomically preserves the guest hash, not the plaintext", async () => {
      const session = { id: sessionId, payment_status: "paid", client_reference_id: "reservation-1", amount_total: 5000,
        payment_intent: "pi_test_example", customer_details: { email: "example@example.invalid" },
        metadata: { listingId: listing.id, listingSlug: listing.slug, sellerId: listing.sellerId,
          reservationId: "reservation-1", checkoutType: "guest", harborFeeInCents: "500", sellerAmountInCents: "4500", feePercent: "10" } };
      reset({ event: { livemode: false, type: "checkout.session.completed", data: { object: session } },
        results: [[], [{ ...listing, reservedByUserId: null, reservationId: "reservation-1", guestCheckoutTokenHash: hash }], [{ id: "order-1" }]] });
      const response = await webhook(webhookRequest());
      assert.equal(response.status, 200);
      const final = state.queries[2];
      assert.match(final.sql, /"guestCheckoutTokenHash" = NULL/);
      assert.match(final.sql, /"guestCheckoutTokenHash" IS NOT DISTINCT FROM \?/);
      assert.match(final.sql, /INSERT INTO "Order"[\s\S]*"guestOrderTokenHash"/);
      assert.equal(final.values.filter(v => v === hash).length, 2);
      assert.ok(!final.values.includes(token));
      reset({ event: { livemode: false, type: "checkout.session.completed", data: { object: session } }, results: [[{ id: "order-1" }]] });
      assert.equal((await webhook(webhookRequest())).status, 200);
      assert.equal(state.queries.length, 1); // idempotent retry
    });
    await t.test("signed paid checkout stores the original destination or records a shipment and payout hold", async () => {
      const base = { id: sessionId, payment_status: "paid", client_reference_id: "reservation-1", amount_total: 5000,
        payment_intent: "pi_test_example", customer_details: { email: "example@example.invalid", address: { line1: "Billing is not shipping" } },
        metadata: { listingId: listing.id, listingSlug: listing.slug, sellerId: listing.sellerId, shippingTerms: "Free Shipping",
          reservationId: "reservation-1", checkoutType: "guest", harborFeeInCents: "500", sellerAmountInCents: "4500", feePercent: "10" } };
      const reservation = { ...listing, reservedByUserId: null, reservationId: "reservation-1", guestCheckoutTokenHash: hash };
      for (const [session, trusted] of [[{ ...base, ...destinationSession }, true], [base, false], [{ ...base, ...destinationSession, metadata: { ...base.metadata, shippingTerms: undefined } }, false]]) {
        reset({ event: { livemode: false, type: "checkout.session.completed", data: { object: session } }, results: [[], [reservation], [{ id: "order-1" }]] });
        assert.equal((await webhook(webhookRequest())).status, 200);
        const final = state.queries[2];
        assert.match(final.sql, /INSERT INTO "Order"[\s\S]*"shippingDestination", "shippingDestinationSource"/);
        assert.ok(final.values.includes(trusted ? "AWAITING_SHIPMENT" : "DESTINATION_REVIEW"));
        assert.ok(final.values.includes(trusted ? "PENDING" : "ON_HOLD"));
        assert.equal(final.values.includes(JSON.stringify(destination)), trusted);
        assert.equal(final.values.includes("STRIPE_CHECKOUT"), trusted);
        assert.ok(!JSON.stringify(final.values).includes("Billing is not shipping"));
      }
    });
    await t.test("destination is returned only through the authenticated order and stripped of unnecessary data", async () => {
      reset({ results: [[{ ...initialRecord, shippingDestination: { ...destination, email: "not-needed@example.invalid" }, shippingDestinationSource: "STRIPE_CHECKOUT", shippingTerms: "Free Shipping" }]] });
      const data = await (await GET(receipt(cookie))).json();
      assert.deepEqual(data.order.shippingDestination, destination);
      reset({ results: [[{ ...initialRecord, shippingDestination: destination, shippingDestinationSource: null, shippingStatus: "DESTINATION_REVIEW", sellerTransferStatus: "ON_HOLD" }]] });
      const held = await (await GET(receipt(cookie))).json();
      assert.equal(held.order.shippingDestination, null);
      assert.equal(held.order.canReportProblem, true);
    });
    await t.test("seller address reveal requires seller ownership, paid unheld shipment, and original destination", async () => {
      const url = site + "/api/seller-orders?destinationFor=order-1";
      reset();
      assert.equal((await sellerOrders(new Request(url))).status, 401);
      assert.equal(state.queries.length, 0);
      reset({ userId: "seller-user", results: [[{ id: "seller-1" }], []] });
      assert.equal((await sellerOrders(new Request(url))).status, 404);
      const { sql, values } = state.queries[1];
      assert.match(sql, /"id" = \? AND "sellerId" = \?/);
      assert.match(sql, /"paymentStatus" = 'PAID' AND "shippingStatus" = 'AWAITING_SHIPMENT'/);
      assert.match(sql, /"sellerTransferStatus" IN \('PENDING',\s*'DIRECT_STRIPE'\) AND "buyerReportedProblemAt" IS NULL/);
      assert.match(sql, /"shippingDestinationSource" = \?/);
      assert.ok(values.includes("seller-1") && values.includes("STRIPE_CHECKOUT"));
      reset({ userId: "seller-user", results: [[{ id: "seller-1" }], [{ shippingDestination: destination }]] });
      const response = await sellerOrders(new Request(url));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual((await response.json()).destination, destination);
      reset({ userId: "seller-user", results: [[{ id: "seller-1" }], []] });
      assert.equal((await sellerOrders(new Request(site + "/api/seller-orders"))).status, 200);
      assert.match(state.queries[1].sql, /AS "destinationAvailable"/);
      assert.doesNotMatch(state.queries[1].sql, /o\."shippingDestination",/);
    });
    await t.test("mark shipped cannot bypass destination or existing hold guards", async () => {
      const request = () => new Request(site + "/api/seller-orders", { method: "PATCH", headers: { origin: site, "content-type": "application/json" },
        body: JSON.stringify({ orderId: "order-1", shippingCarrier: "USPS", trackingNumber: "tracking-1", shippingDestination: destination }) });
      reset({ userId: "seller-user", results: [[{ id: "seller-1" }], [{ id: "order-1", sellerId: "seller-1", shippingStatus: "AWAITING_SHIPMENT" }], []] });
      assert.equal((await markShipped(request())).status, 409);
      const { sql, values } = state.queries[2];
      assert.match(sql, /"shippingDestinationSource" = \?/);
      assert.match(sql, /"shippingDestination" IS NOT NULL/);
      assert.match(sql, /"sellerTransferStatus" IN \('PENDING',\s*'DIRECT_STRIPE'\) AND "buyerReportedProblemAt" IS NULL/);
      assert.ok(!JSON.stringify(values).includes(destination.line1));
      assert.doesNotMatch(sql.split("WHERE")[0], /"shippingDestination"\s*=/);
    });
    await t.test("wrong cookie or wrong signed-in buyer gets no record, no Stripe call", async () => {
      for (const [userId, cookieValue] of [[null, guestOrderCookieName(sessionId)+"="+"b".repeat(64)], ["different-user", undefined]]) {
        reset({ userId, results: [[]] });
        const response = await GET(receipt(cookieValue));
        assert.equal(response.status, 404);
        assert.equal(state.stripeCalls.length, 0);
        assert.match(state.queries[0].sql, /o\."buyerUserId" IS NULL AND o\."guestOrderTokenHash" = \?/);
        assert.match(state.queries[0].sql, /u\."clerkUserId" = \?/);
        assert.equal((await response.json()).order, undefined);
      }
    });
    await t.test("recorded guest and registered buyer receive only the authorized receipt", async () => {
      for (const [userId, cookieValue] of [[null, cookie], ["clerk-owner", undefined]]) {
        reset({ userId, results: [[{ ...initialRecord, buyerUserId: userId ? "buyer-1" : null }]] });
        const response = await GET(receipt(cookieValue));
        const data = await response.json();
        assert.equal(response.status, 200);
        assert.equal(data.orderRecorded, true);
        assert.equal(data.paymentConfirmed, true);
        assert.equal(data.order.canReportProblem, true);
        assert.equal(data.order.price, "$50.00");
        assert.equal(data.order.testMode, true);
        assert.equal(response.headers.get("cache-control"), "private, no-store");
        assert.ok(!state.queries[0].values.includes(token));
        if (cookieValue) assert.ok(state.queries[0].values.includes(hash));
        assert.equal(state.stripeCalls.length, 0);
        assert.equal(data.order.buyerEmail, undefined);
        assert.equal(data.order.sellerAmountInCents, undefined);
      }
    });
    await t.test("authorized recorded quote receipt preserves exact item and shipping amounts", async () => {
      reset({ userId: "clerk-owner", results: [[{ ...initialRecord, buyerUserId:"buyer-1", amountCents:6250,
        shippingQuoteId:"a9f92ea0-f591-4d3e-b48e-adaf53cc104a", itemAmountCents:5000, shippingAmountCents:1250 }]] });
      const response = await GET(receipt());
      assert.equal(response.status,200);
      const {order}=await response.json();
      assert.equal(order.price,"$62.50");
      assert.equal(order.itemPrice,"$50.00");
      assert.equal(order.shippingPrice,"$12.50");
      assert.equal(state.stripeCalls.length,0);
    });
    await t.test("authorized receipt displays only audited delivery and inspection dates", async () => {
      const deliveredAt = "2026-12-26T12:00:00Z";
      const deliveryVerifiedAt = "2026-12-27T12:00:00Z";
      const inspectionEndsAt = "2026-12-30T12:00:00Z";
      const row = { ...initialRecord, shippingStatus: "DELIVERED", deliveredAt, deliveryVerifiedAt, inspectionEndsAt,
        deliveryVerifiedByClerkId: "admin-1", deliveryCarrierEvidence: "private reference",
        deliveryDestinationEvidence: "private destination record" };
      for (const [userId, cookieValue] of [[null, cookie], ["clerk-owner", undefined]]) {
        reset({ userId, results: [[row]] });
        const data = await (await GET(receipt(cookieValue))).json();
        assert.equal(data.order.deliveryVerifiedAt, deliveryVerifiedAt);
        assert.equal(data.order.deliveredAt, deliveredAt);
        assert.equal(data.order.inspectionEndsAt, inspectionEndsAt);
        assert.equal(data.order.deliveryVerifiedByClerkId, undefined);
        assert.equal(data.order.deliveryCarrierEvidence, undefined);
        assert.equal(data.order.deliveryDestinationEvidence, undefined);
        assert.equal(data.order.canReportProblem, true);
        assert.match(state.queries[0].sql, /o\."deliveryVerifiedAt"/);
      }
      reset({ results: [[{ ...row, deliveryVerifiedAt: null }]] });
      const legacy = await (await GET(receipt(cookie))).json();
      assert.equal(legacy.order.deliveredAt, null);
      assert.equal(legacy.order.inspectionEndsAt, null);
      assert.equal(legacy.order.deliveryVerifiedAt, null);
    });
    await t.test("authorized reservation may await signed webhook; wrong Stripe metadata fails closed", async () => {
      const row = { ...initialRecord, source: "reserved", reservationId: "reservation-1" };
      const session = { id: sessionId, mode: "payment", currency: "usd", amount_total: 5000,
        payment_status: "unpaid", created: 1798365600,
        metadata: { checkoutType: "guest", reservationId: "reservation-1", listingId: row.listingId, sellerId: row.sellerId } };
      reset({ results: [[row]], session });
      let data = await (await GET(receipt(cookie))).json();
      assert.equal(data.orderRecorded, false);
      assert.equal(data.paymentConfirmed, false);
      assert.equal(data.order.canReportProblem, false);
      reset({ results: [[row]], session: { ...session, payment_status: "paid" } });
      data = await (await GET(receipt(cookie))).json();
      assert.equal(data.orderRecorded, false);
      assert.equal(data.paymentConfirmed, true);
      reset({ results: [[row]], session: { ...session, amount_total: 1 } });
      assert.equal((await GET(receipt(cookie))).status, 409);
    });
    await t.test("problem report is same-origin, requires ownership, and never calls Stripe", async () => {
      reset();
      assert.equal((await POST(report(cookie, "https://unrelated.invalid"))).status, 403);
      assert.equal((await POST(report())).status, 404);
      assert.equal((await POST(report(cookie, site, sessionId, "short"))).status, 400);
      assert.equal(state.queries.length, 0);
      reset({ results: [[]] });
      assert.equal((await POST(report(cookie))).status, 404);
      const firstReport = "2026-12-27T10:15:00Z";
      for (const [userId, cookieValue] of [[null, cookie], ["clerk-owner", undefined]]) {
        reset({ userId, results: [[{ buyerReportedProblemAt: firstReport, buyerProblemDetails: "The package arrived damaged." }]] });
        const response = await POST(report(cookieValue));
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(result.buyerReportedProblemAt, firstReport);
        assert.equal(result.buyerProblemDetails, "The package arrived damaged.");
        const query = state.queries[0];
        assert.match(query.sql, /COALESCE\(o\."buyerReportedProblemAt", NOW\(\)\)/);
        assert.match(query.sql, /CASE WHEN o\."buyerReportedProblemAt" IS NULL THEN \? ELSE o\."buyerProblemDetails" END/);
        assert.ok(query.values.includes("The package arrived damaged."));
        assert.match(query.sql, /o\."paymentStatus" = 'PAID'/);
        assert.match(query.sql, /o\."sellerTransferStatus" IN \('PENDING', 'ON_HOLD'\)/);
        assert.match(query.sql, /"sellerTransferStatus" = CASE\s+WHEN o\."stripeCheckoutAccountId" IS NOT NULL\s+THEN o\."sellerTransferStatus"\s+ELSE 'ON_HOLD'\s+END/);
        assert.match(query.sql, /o\."stripeTransferId" IS NULL AND o\."sellerTransferredAt" IS NULL/);
        assert.match(query.sql, /o\."guestOrderTokenHash" = \?/);
        assert.match(query.sql, /u\."clerkUserId" = \?/);
        assert.equal(state.stripeCalls.length, 0);
      }
    });
    await t.test("paid and untransferred only; refunded or transferred orders never advertise reporting", async () => {
      assert.equal(canReportOrderProblem(initialRecord), true);
      assert.equal(canReportOrderProblem({ ...initialRecord, sellerTransferStatus: "ON_HOLD" }), true);
      for (const change of [{ paymentStatus: "REFUNDED" }, { sellerTransferStatus: "TRANSFERRED" }, { stripeTransferId: "tr_example" }, { sellerTransferredAt: "2026-12-27" }]) {
        assert.equal(canReportOrderProblem({ ...initialRecord, ...change }), false);
      }
      reset({ results: [[{ ...initialRecord, paymentStatus: "REFUNDED" }]] });
      const { paymentConfirmed, order } = await (await GET(receipt(cookie))).json();
      assert.equal(paymentConfirmed, false);
      assert.equal(order.canReportProblem, false);
    });
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.__djjtOrderTestState;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
