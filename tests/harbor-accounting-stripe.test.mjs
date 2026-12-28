import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./harbor-payment-review" || specifier === "./harbor-shipping-quotes") {
      return nextResolve(specifier + ".ts", context);
    }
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


const { readOrderChargeAccounting } =
  await import("../lib/harbor-accounting-stripe.ts");

function accountingFixture() {
  const order = {
    id: "order-1",
    sellerId: "seller-1",
    listingId: "listing-1",
    buyerUserId: null,
    stripeCheckoutSessionId: "cs_test_mock",
    stripePaymentIntentId: "pi_mock",
    amountCents: 10000,
    harborFeeInCents: 1000,
    sellerAmountCents: 9000
  };

  const group = "DJ-listing-1-123";

  const meta = {
    listingId: order.listingId,
    sellerId: order.sellerId,
    checkoutType: "guest",
    harborFeeInCents: "1000",
    sellerAmountInCents: "9000",
    transferGroup: group,
    sellerStripeAccountId: "acct_mock"
  };

  const session = {
    id: order.stripeCheckoutSessionId,
    livemode: false,
    mode: "payment",
    status: "complete",
    payment_status: "paid",
    currency: "usd",
    amount_total: 10000,
    payment_intent: "pi_mock",
    metadata: { ...meta }
  };

  const pi = {
    id: "pi_mock",
    livemode: false,
    status: "succeeded",
    currency: "usd",
    amount: 10000,
    amount_received: 10000,
    transfer_group: group,
    metadata: { ...meta },
    latest_charge: "ch_mock"
  };

  const charge = {
    id: "ch_mock",
    livemode: false,
    status: "succeeded",
    paid: true,
    captured: true,
    currency: "usd",
    amount: 10000,
    amount_captured: 10000,
    payment_intent: "pi_mock",
    transfer_group: group,
    payment_method_details: { type: "card" },
    amount_refunded: 0,
    refunded: false,
    disputed: false,
    balance_transaction: "txn_mock"
  };

  const txn = {
    id: "txn_mock",
    source: "ch_mock",
    currency: "usd",
    amount: 10000,
    fee: 320,
    net: 9680,
    status: "available",
    type: "charge"
  };

  const reads = [];

  const retrieve = (name, value) => async id => {
    reads.push([name, id]);
    return value;
  };

  const stripe = {
    checkout: {
      sessions: { retrieve: retrieve("session", session) }
    },
    paymentIntents: { retrieve: retrieve("intent", pi) },
    charges: { retrieve: retrieve("charge", charge) },
    balanceTransactions: {
      retrieve: retrieve("balance", txn)
    }
  };

  return { order, session, pi, charge, txn, stripe, reads };
}

test("accounting retrieves actual Stripe fees read-only", async () => {
  const f = accountingFixture();
  const r = await readOrderChargeAccounting(f.stripe, f.order);

  assert.equal(r.mode, "test");
  assert.equal(r.stripeFeeCents, 320);
  assert.equal(r.netChargeCents, 9680);
  assert.equal(r.balanceEvidenceVerified, true);
  assert.equal(r.reconciled, false);

  assert.deepEqual(f.reads, [
    ["session", "cs_test_mock"],
    ["intent", "pi_mock"],
    ["charge", "ch_mock"],
    ["balance", "txn_mock"]
  ]);
});

test("missing balance evidence remains unknown", async () => {
  const f = accountingFixture();
  f.charge.balance_transaction = null;

  const r = await readOrderChargeAccounting(f.stripe, f.order);

  assert.equal(r.stripeFeeCents, null);
  assert.equal(r.netChargeCents, null);
  assert.equal(r.balanceEvidenceVerified, false);
  assert.equal(f.reads.length, 3);
});

test("refunded payment remains visible to accounting", async () => {
  const f = accountingFixture();
  f.charge.refunded = true;
  f.charge.amount_refunded = 10000;

  const r = await readOrderChargeAccounting(f.stripe, f.order);

  assert.equal(r.refundedCents, 10000);
  assert.equal(r.reconciled, false);
});

test("disputed payment remains visible to accounting", async () => {
  const f = accountingFixture();
  f.charge.disputed = true;

  const r = await readOrderChargeAccounting(f.stripe, f.order);

  assert.equal(r.disputed, true);
  assert.equal(r.reconciled, false);
});

test("live payment evidence is rejected", async () => {
  for (const field of ["session", "pi", "charge"]) {
    const f = accountingFixture();
    f[field].livemode = true;

    await assert.rejects(
      readOrderChargeAccounting(f.stripe, f.order)
    );

    assert.equal(
      f.reads.some(([name]) => name === "balance"),
      false
    );
  }
});

test("unrelated balance evidence is rejected", async () => {
  const f = accountingFixture();
  f.txn.source = "ch_unrelated";

  await assert.rejects(
    readOrderChargeAccounting(f.stripe, f.order)
  );
});

test("pending Stripe funds remain distinguishable", async () => {
  const f = accountingFixture();
  f.txn.status = "pending";

  const r = await readOrderChargeAccounting(f.stripe, f.order);

  assert.equal(r.fundsAvailable, false);
  assert.equal(r.stripeFeeCents, 320);
});

test("Stripe retrieval failure cannot become zero expense", async () => {
  const f = accountingFixture();

  f.stripe.balanceTransactions.retrieve = async () => {
    throw new Error("Stripe unavailable");
  };

  await assert.rejects(
    readOrderChargeAccounting(f.stripe, f.order)
  );
});
