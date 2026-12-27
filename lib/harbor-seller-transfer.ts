import type Stripe from "stripe";

export function testSellerTransfersEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.ENABLE_TEST_SELLER_TRANSFERS === "true" &&
    env.ENABLE_MARKETPLACE_PAYMENTS === "true" &&
    env.PAYMENT_MAINTENANCE_MODE !== "true" &&
    env.STRIPE_EXPECTED_MODE === "test" &&
    /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || "") &&
    ["development", "test"].includes(env.NODE_ENV || "") &&
    (!env.VERCEL_ENV || env.VERCEL_ENV === "development") &&
    env.VERCEL !== "1";
}

export type TransferOrder = {
  id: string; sellerId: string; listingId: string; buyerUserId: string | null;
  stripeCheckoutSessionId: string; stripePaymentIntentId: string; stripeAccountId: string;
  amountCents: number; harborFeeInCents: number; sellerAmountCents: number;
  shippingQuoteId: string | null; itemAmountCents: number | null; shippingAmountCents: number | null;
  shippingTerms: string;
};
export type TransferAttempt = {
  orderId: string; attemptId: string; stripeAccountId: string;
  sourceChargeId: string; transferGroup: string; amountCents: number;
};
export class TransferBlocked extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
function requireCheck(ok: unknown, code: string): asserts ok {
  if (!ok) throw new TransferBlocked(code);
}
function idOf(value: string | { id: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id;
}
function cents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function verifyTransferPayment(stripe: Stripe, key: string, order: TransferOrder, allowedAttempt?: TransferAttempt) {
  requireCheck(/^(sk|rk)_test_/.test(key), "TEST_KEY_REQUIRED");
  requireCheck(/^cs_test_/.test(order.stripeCheckoutSessionId) && /^pi_/.test(order.stripePaymentIntentId || "") &&
    /^acct_[A-Za-z0-9]+$/.test(order.stripeAccountId || ""), "INVALID_PAYMENT_IDS");
  requireCheck(cents(order.amountCents) && cents(order.harborFeeInCents) && cents(order.sellerAmountCents) &&
    order.sellerAmountCents > 0 && order.amountCents === order.harborFeeInCents + order.sellerAmountCents,
    "INVALID_AMOUNTS");
  const quoted = order.shippingTerms === "Buyer Pays Shipping";
  requireCheck(quoted ? !!order.shippingQuoteId && !!order.buyerUserId && cents(order.itemAmountCents) &&
    order.itemAmountCents > 0 && cents(order.shippingAmountCents) &&
    order.itemAmountCents + order.shippingAmountCents === order.amountCents :
    order.shippingTerms === "Free Shipping" && order.shippingQuoteId === null &&
    order.itemAmountCents === null && order.shippingAmountCents === null, "INVALID_SHIPPING_AMOUNTS");

  const session = await stripe.checkout.sessions.retrieve(order.stripeCheckoutSessionId);
  requireCheck(session.id === order.stripeCheckoutSessionId && session.livemode === false &&
    session.mode === "payment" && session.status === "complete" && session.payment_status === "paid" &&
    session.currency === "usd" && session.amount_total === order.amountCents &&
    idOf(session.payment_intent) === order.stripePaymentIntentId, "SESSION_MISMATCH");
  const m = session.metadata || {};
  const group = m.transferGroup;
  const metadataMatches = (meta: Stripe.Metadata | null | undefined) => {
    const v = meta || {};
    return v.listingId === order.listingId && v.sellerId === order.sellerId &&
      v.sellerStripeAccountId === order.stripeAccountId &&
      v.checkoutType === (order.buyerUserId ? "registered" : "guest") &&
      (v.buyerUserId || null) === order.buyerUserId &&
      v.harborFeeInCents === String(order.harborFeeInCents) &&
      v.sellerAmountInCents === String(order.sellerAmountCents) &&
      v.shippingTerms === order.shippingTerms && v.transferGroup === group &&
      (quoted ? v.shippingQuoteId === order.shippingQuoteId &&
        v.itemAmountCents === String(order.itemAmountCents) && v.shippingAmountCents === String(order.shippingAmountCents) :
        !v.shippingQuoteId && !v.itemAmountCents && !v.shippingAmountCents);
  };
  requireCheck(typeof group === "string" && group.startsWith("DJ-" + order.listingId + "-") &&
    metadataMatches(m), "PAYMENT_METADATA_MISMATCH");
  const pi = await stripe.paymentIntents.retrieve(order.stripePaymentIntentId);
  requireCheck(pi.id === order.stripePaymentIntentId && pi.livemode === false && pi.status === "succeeded" &&
    pi.currency === "usd" && pi.amount === order.amountCents && pi.amount_received === order.amountCents &&
    pi.transfer_group === group && !pi.transfer_data && !pi.on_behalf_of &&
    metadataMatches(pi.metadata) && !!idOf(pi.latest_charge), "INTENT_MISMATCH");
  const chargeId = idOf(pi.latest_charge)!;
  if (allowedAttempt) requireCheck(allowedAttempt.sourceChargeId === chargeId &&
    allowedAttempt.transferGroup === group && allowedAttempt.stripeAccountId === order.stripeAccountId &&
    allowedAttempt.amountCents === order.sellerAmountCents, "ATTEMPT_MISMATCH");

  const accountUrl = new URL("https://api.stripe.com/v2/core/accounts/" + order.stripeAccountId);
  accountUrl.searchParams.append("include[0]", "requirements");
  accountUrl.searchParams.append("include[1]", "configuration.recipient");
  const [accountResponse, charge, refunds, disputes, transfers, balance] = await Promise.all([
    fetch(accountUrl, { headers: { Authorization: "Bearer " + key, "Stripe-Version": "2026-02-25.preview" },
      cache: "no-store", signal: AbortSignal.timeout(5000) }),
    stripe.charges.retrieve(chargeId),
    stripe.refunds.list({ charge: chargeId, limit: 1 }),
    stripe.disputes.list({ charge: chargeId, limit: 1 }),
    stripe.transfers.list({ transfer_group: group, limit: 1 }),
    stripe.balance.retrieve(),
  ]);
  requireCheck(accountResponse.ok, "ACCOUNT_UNAVAILABLE");
  const account = await accountResponse.json();
  requireCheck(account.id === order.stripeAccountId && account.livemode === false &&
    account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status === "active" &&
    Array.isArray(account.requirements?.entries) && account.requirements.entries.length === 0, "ACCOUNT_NOT_READY");
  requireCheck(charge.id === chargeId && charge.livemode === false && charge.status === "succeeded" &&
    charge.paid && charge.captured && charge.currency === "usd" &&
    charge.amount === order.amountCents && charge.amount_captured === order.amountCents &&
    idOf(charge.payment_intent) === pi.id && charge.transfer_group === group &&
    !charge.refunded && charge.amount_refunded === 0 && !charge.disputed && !charge.review &&
    charge.payment_method_details?.type === "card" && !charge.transfer &&
    !charge.transfer_data && !charge.on_behalf_of && !!idOf(charge.balance_transaction), "CHARGE_NOT_SAFE");
  requireCheck(refunds.data.length === 0 && !refunds.has_more &&
    disputes.data.length === 0 && !disputes.has_more &&
    transfers.data.length === 0 && !transfers.has_more, "EXISTING_PAYMENT_ACTIVITY");
  const txn = await stripe.balanceTransactions.retrieve(idOf(charge.balance_transaction)!);
  requireCheck(txn.id === idOf(charge.balance_transaction) && idOf(txn.source) === chargeId &&
    txn.currency === "usd" && txn.amount === order.amountCents && txn.status === "available" &&
    txn.net >= order.sellerAmountCents, "CHARGE_FUNDS_UNAVAILABLE");
  requireCheck(balance.livemode === false && balance.available.some(b => b.currency === "usd" &&
    b.amount >= order.sellerAmountCents), "PLATFORM_FUNDS_UNAVAILABLE");
  return { sourceChargeId: chargeId, transferGroup: group };
}

export function transferMatchesAttempt(transfer: Stripe.Transfer, attempt: TransferAttempt) {
  return /^tr_/.test(transfer.id) && transfer.livemode === false && transfer.currency === "usd" &&
    transfer.amount === attempt.amountCents && idOf(transfer.destination) === attempt.stripeAccountId &&
    idOf(transfer.source_transaction) === attempt.sourceChargeId && transfer.transfer_group === attempt.transferGroup &&
    transfer.metadata?.djjtOrderId === attempt.orderId && transfer.metadata?.djjtAttemptId === attempt.attemptId &&
    Number.isSafeInteger(transfer.created) && transfer.created > 0 && !transfer.reversed && transfer.amount_reversed === 0;
}
