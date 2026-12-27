// Offline route-level regression tests. All service dependencies are stubs;
// real Clerk, Neon and Next server modules are never loaded.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const state = {
  user: { id: "buyer-1", name: null, email: "private@example.com" },
  statements: [],
  results: [],
};
globalThis.__djjtInquiryTestState = state;

const stubs = new Map([
  ["next/server", `export const NextResponse = { json(value, init) { return Response.json(value, init); } };`],
  ["@neondatabase/serverless", `export function neon() { return async (strings, ...values) => {
    const state = globalThis.__djjtInquiryTestState;
    state.statements.push({ sql: strings.join("?"), values });
    if (!state.results.length) throw new Error("Unexpected SQL");
    return state.results.shift();
  }; }`],
  ["../../../lib/ensure-user", `export async function ensureUser() { return globalThis.__djjtInquiryTestState.user; }`],
]);

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (stubs.has(specifier)) return {
      url: "data:text/javascript," + encodeURIComponent(stubs.get(specifier)),
      shortCircuit: true,
    };
    if (specifier === "../../../lib/harbor-message-protection") {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  },
});

const { GET, POST, PATCH } = await import("../app/api/harbor-inquiries/route.ts");
hooks.deregister();

function request(body, method) {
  return new Request("http://localhost/api/harbor-inquiries", {
    method,
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

test("Harbor inquiry routes enforce screening and protect buyer contact information", async (t) => {
  const originalDb = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "simulation-only";
  try {
    await t.test("initial inquiry and replies reject contact details before any SQL", async () => {
      for (const [method, handler, body] of [
        ["POST", POST, { listingSlug: "test-listing", message: "My email is private@example.com" }],
        ["PATCH", PATCH, { inquiryId: "inquiry-1", message: "Call (480) 555-0100" }],
      ]) {
        const response = await handler(request(body, method));
        assert.equal(response.status, 400);
        assert.equal((await response.json()).code, "HARBOR_MESSAGE_BLOCKED");
        assert.equal(state.statements.length, 0);
      }
    });
    await t.test("malformed input receives 400 before SQL", async () => {
      const response = await POST(request({ listingSlug: "x", message: 123 }, "POST"));
      assert.equal(response.status, 400);
      assert.equal(state.statements.length, 0);
    });
    await t.test("normal initial inquiry stores a neutral display name and returns no buyer email", async () => {
      state.results.push(
        [{ id: "listing-1", sellerId: "seller-1" }],
        [{ id: "inquiry-1", buyerName: "Harbor Buyer" }],
        [{ id: "message-1", body: "Is this still available?" }],
      );
      const response = await POST(request({ listingSlug: "test", message: "Is this still available?" }, "POST"));
      assert.equal(response.status, 201);
      const body = await response.json();
      assert.equal(body.inquiry.buyerName, "Harbor Buyer");
      assert.equal(body.inquiry.buyerEmail, undefined);
      assert.ok(state.statements[1].values.includes("Harbor Buyer"));
      assert.ok(state.statements[1].values.includes("private@example.com")); // retained privately in DB
      assert.doesNotMatch(state.statements[1].sql.split("RETURNING")[1], /buyerEmail|\*/);
      assert.equal(state.results.length, 0);
    });
    await t.test("legacy buyer email names are hidden in seller and buyer lists and conversation view", async () => {
      state.results.push([{ id: "seller-1", name: "Shop" }], [{ id: "inquiry-1", buyerName: "private@example.com" }]);
      let response = await GET(new Request("http://localhost/api/harbor-inquiries?scope=seller"));
      assert.equal((await response.json()).inquiries[0].buyerName, "Harbor Buyer");
      state.results.push([{ id: "inquiry-1", buyerName: "private@example.com" }]);
      response = await GET(new Request("http://localhost/api/harbor-inquiries?scope=buyer"));
      assert.equal((await response.json()).inquiries[0].buyerName, "Harbor Buyer");
      state.results.push([{ id: "inquiry-1", buyerUserId: "buyer-1", sellerUserId: "seller-user", buyerName: "private@example.com" }], [{ id: "message-1", body: "Old message retained" }]);
      response = await GET(new Request("http://localhost/api/harbor-inquiries?id=inquiry-1"));
      const body = await response.json();
      assert.equal(body.inquiry.buyerName, "Harbor Buyer");
      assert.equal(body.messages[0].body, "Old message retained");
      assert.equal(state.results.length, 0);
    });
    await t.test("both authorized roles can still reply; unrelated users are denied", async () => {
      for (const [userId, sender] of [["buyer-1", "BUYER"], ["seller-user", "SELLER"]]) {
        state.user.id = userId;
        state.results.push([{ id: "inquiry-1", buyerUserId: "buyer-1", sellerUserId: "seller-user" }], [{ id: "message-2" }], []);
        const response = await PATCH(request({ inquiryId: "inquiry-1", message: "Pickup after Harbor checkout works." }, "PATCH"));
        assert.equal(response.status, 200);
        assert.ok(state.statements.at(-2).values.includes(sender));
      }
      state.user.id = "unrelated";
      state.results.push([{ id: "inquiry-1", buyerUserId: "buyer-1", sellerUserId: "seller-user" }]);
      const response = await PATCH(request({ inquiryId: "inquiry-1", message: "Hello" }, "PATCH"));
      assert.equal(response.status, 403);
      assert.equal(state.results.length, 0);
    });
  } finally {
    delete globalThis.__djjtInquiryTestState;
    if (originalDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDb;
  }
});
