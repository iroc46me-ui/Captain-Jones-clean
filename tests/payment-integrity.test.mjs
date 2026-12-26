import { test } from "node:test";
import assert from "node:assert/strict";
import { GET } from "../app/api/stripe-test/route.ts";

const secret = "simulation-only-monitor-secret-123456789";

test("Payment diagnostic fails safely", async (t) => {
  const keys = [
    "PAYMENT_MONITOR_SECRET",
    "STRIPE_SECRET_KEY",
    "STRIPE_EXPECTED_MODE"
  ];

  const original = Object.fromEntries(
    keys.map(key => [key, process.env[key]])
  );

  const originalFetch = globalThis.fetch;

  globalThis.fetch = async () => {
    throw new Error("Unexpected external request");
  };

  function request(token) {
    return new Request("http://localhost/api/stripe-test", {
      headers: token
        ? { authorization: `Bearer ${token}` }
        : {}
    });
  }

  async function verify(token, status, code) {
    const response = await GET(request(token));
    assert.equal(response.status, status);
    assert.equal((await response.json()).code, code);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }

  try {
    delete process.env.PAYMENT_MONITOR_SECRET;
    delete process.env.STRIPE_SECRET_KEY;
    process.env.STRIPE_EXPECTED_MODE = "test";

    await t.test("Missing monitor configuration", async () => {
      await verify(undefined, 503, "MONITOR_NOT_CONFIGURED");
    });

    process.env.PAYMENT_MONITOR_SECRET = secret;

    await t.test("Unauthorized monitoring request", async () => {
      await verify(undefined, 401, "UNAUTHORIZED");
    });

    await t.test("Incorrect monitoring credential", async () => {
      await verify("incorrect", 401, "UNAUTHORIZED");
    });

    await t.test("Missing Stripe credential", async () => {
      await verify(secret, 503, "MISSING_CREDENTIAL");
    });

    await t.test("Live key rejected in test mode", async () => {
      process.env.STRIPE_SECRET_KEY = "sk_live_simulated";
      await verify(secret, 503, "CREDENTIAL_MODE_MISMATCH");
    });

    await t.test("Test key rejected in live mode", async () => {
      process.env.STRIPE_EXPECTED_MODE = "live";
      process.env.STRIPE_SECRET_KEY = "sk_test_simulated";
      await verify(secret, 503, "CREDENTIAL_MODE_MISMATCH");
    });

    await t.test("Invalid payment mode rejected", async () => {
      process.env.STRIPE_EXPECTED_MODE = "invalid";
      await verify(secret, 503, "INVALID_EXPECTED_MODE");
    });
  } finally {
    globalThis.fetch = originalFetch;

    for (const key of keys) {
      if (original[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original[key];
      }
    }
  }
});