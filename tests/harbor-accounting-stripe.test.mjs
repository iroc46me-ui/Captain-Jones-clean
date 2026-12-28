import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./harbor-accounting") {
      return nextResolve("./harbor-accounting.ts", context);
    }
    return nextResolve(specifier, context);
  }
});

const { reconcileChargeBalance } =
  await import("../lib/harbor-accounting-stripe.ts");

const expected = {
  balanceTransactionId: "txn_test_example",
  chargeId: "ch_test_example",
  currency: "usd",
  amountCents: 10000
};

const balance = {
  id: expected.balanceTransactionId,
  source: expected.chargeId,
  currency: "usd",
  amount: 10000,
  fee: 320,
  net: 9680,
  status: "available",
  type: "charge"
};

test("actual Stripe fee is preserved", () => {
  const result = reconcileChargeBalance(expected, balance);
  assert.equal(result.stripeFeeCents, 320);
  assert.equal(result.netCents, 9680);
  assert.equal(result.fundsAvailable, true);
});

test("missing evidence remains unknown", () => {
  assert.equal(reconcileChargeBalance(expected, null), null);
});

test("pending funds remain identified", () => {
  const result = reconcileChargeBalance(expected, {
    ...balance, status: "pending"
  });
  assert.equal(result.fundsAvailable, false);
});

test("expanded source object is supported", () => {
  const result = reconcileChargeBalance(expected, {
    ...balance, source: { id: expected.chargeId }
  });
  assert.equal(result.chargeId, expected.chargeId);
});

test("mismatched financial evidence is rejected", () => {
  for (const change of [
    { id: "txn_wrong" },
    { source: "ch_wrong" },
    { currency: "eur" },
    { amount: 9999 },
    { type: "refund" },
    { status: "unknown" }
  ]) {
    assert.throws(() =>
      reconcileChargeBalance(expected, {
        ...balance, ...change
      })
    );
  }
});

test("invalid financial arithmetic is rejected", () => {
  for (const change of [
    { fee: -1 },
    { fee: 3.5 },
    { fee: null },
    { net: 9999 },
    { net: NaN }
  ]) {
    assert.throws(() =>
      reconcileChargeBalance(expected, {
        ...balance, ...change
      })
    );
  }
});

test("verified zero fee remains zero", () => {
  const result = reconcileChargeBalance(expected, {
    ...balance, fee: 0, net: 10000
  });
  assert.equal(result.stripeFeeCents, 0);
});
