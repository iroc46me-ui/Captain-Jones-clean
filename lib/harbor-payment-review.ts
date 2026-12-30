import type Stripe from "stripe";

export function testReviewIngestionEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.ENABLE_TEST_PAYMENT_REVIEW === "true" && env.STRIPE_EXPECTED_MODE === "test" &&
    /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || "") &&
    ["development", "test"].includes(env.NODE_ENV || "") &&
    (!env.VERCEL_ENV || env.VERCEL_ENV === "development") && env.VERCEL !== "1";
}
export function testReviewActionsEnabled(env: NodeJS.ProcessEnv = process.env) {
  return testReviewIngestionEnabled(env) && env.ENABLE_MARKETPLACE_PAYMENTS === "true" &&
    env.PAYMENT_MAINTENANCE_MODE !== "true";
}
export const riskTypes = new Set([
  "charge.refunded", "refund.created", "refund.updated", "refund.failed", "charge.refund.updated",
  "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
  "charge.dispute.funds_withdrawn", "charge.dispute.funds_reinstated",
]);
function idOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof value.id === "string") return value.id;
  return null;
}
const idPattern = (prefix: string, value: unknown): value is string =>
  typeof value === "string" && value.startsWith(prefix) && /^[a-zA-Z0-9_]{3,200}$/.test(value);
export class ReviewBlocked extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
function check(ok: unknown, code: string): asserts ok {
  if (!ok) throw new ReviewBlocked(code);
}
function cents(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
}
export async function parseRiskEvent(stripe: Stripe, event: Stripe.Event, connected = false) {
  check(riskTypes.has(event.type) && (connected ? idPattern("acct_", event.account) : event.livemode === false && !event.account) &&
    idPattern("evt_", event.id) && Number.isSafeInteger(event.created) && event.created > 0, "INVALID_RISK_EVENT");
  const object = event.data.object as Stripe.Charge | Stripe.Refund | Stripe.Dispute;
  check(object && typeof object === "object", "INVALID_RISK_OBJECT");
  const chargeEvent = event.type === "charge.refunded";
  const disputeEvent = event.type.startsWith("charge.dispute.");
  check(object.object === (chargeEvent ? "charge" : disputeEvent ? "dispute" : "refund"), "INVALID_RISK_OBJECT");
  const chargeId = chargeEvent ? object.id : idOf((object as Stripe.Refund | Stripe.Dispute).charge);
  check(idPattern("ch_", chargeId), "INVALID_RISK_CHARGE");
  check(idPattern(chargeEvent ? "ch_" : disputeEvent ? "dp_" : "re_", object.id), "INVALID_RISK_OBJECT_ID");
  // The signed event is enough to flag risk; never clear risk based on an event's status.
  // Resolve the originating account charge to identify the exact payment.
  const charge = connected && event.account
    ? await stripe.charges.retrieve(chargeId, {}, { stripeAccount: event.account })
    : await stripe.charges.retrieve(chargeId);
  const paymentIntentId = idOf(charge.payment_intent);
  const eventIntent = idOf(object.payment_intent);
  check(charge.id === chargeId && charge.livemode === event.livemode && idPattern("pi_", paymentIntentId) &&
    (!eventIntent || eventIntent === paymentIntentId), "RISK_PAYMENT_MISMATCH");
  const amount = chargeEvent ? (object as Stripe.Charge).amount_refunded : object.amount;
  const status = chargeEvent ? "refund_recorded" : object.status;
  return { eventId: event.id, paymentIntentId, chargeId, type: event.type, objectId: object.id,
    status: typeof status === "string" ? status.slice(0, 80) : null,
    amountCents: cents(amount) ? amount : null, created: event.created };
}

export type ReviewOrder = {
  id: string; sellerId: string; listingId: string; buyerUserId: string | null;
  stripeCheckoutSessionId: string; stripePaymentIntentId: string;
  amountCents: number; harborFeeInCents: number; sellerAmountCents: number;
};
export type RefundAttempt = {
  orderId: string; attemptId: string; stripePaymentIntentId: string; sourceChargeId: string; amountCents: number;
  stripeRefundId?: string | null;
};
export async function readOriginalPayment(stripe: Stripe, order: ReviewOrder) {
  check(idPattern("cs_test_", order.stripeCheckoutSessionId) && idPattern("pi_", order.stripePaymentIntentId) &&
    cents(order.amountCents) && order.amountCents > 0 && cents(order.harborFeeInCents) &&
    cents(order.sellerAmountCents) && order.amountCents === order.harborFeeInCents + order.sellerAmountCents,
    "INVALID_ORDER_PAYMENT");
  const session = await stripe.checkout.sessions.retrieve(order.stripeCheckoutSessionId);
  const m = session.metadata || {};
  const group = m.transferGroup;
  const matches = (meta: Stripe.Metadata | null) => !!meta &&
    meta.listingId === order.listingId && meta.sellerId === order.sellerId &&
    (meta.buyerUserId || null) === order.buyerUserId &&
    meta.checkoutType === (order.buyerUserId ? "registered" : "guest") &&
    meta.harborFeeInCents === String(order.harborFeeInCents) &&
    meta.sellerAmountInCents === String(order.sellerAmountCents) &&
    meta.transferGroup === group && !!meta.sellerStripeAccountId &&
    meta.sellerStripeAccountId === m.sellerStripeAccountId;
  check(session.id === order.stripeCheckoutSessionId && session.livemode === false && session.mode === "payment" &&
    session.status === "complete" && session.payment_status === "paid" && session.currency === "usd" &&
    session.amount_total === order.amountCents && idOf(session.payment_intent) === order.stripePaymentIntentId &&
    typeof group === "string" && group.startsWith("DJ-" + order.listingId + "-") && matches(m), "SESSION_MISMATCH");
  const pi = await stripe.paymentIntents.retrieve(order.stripePaymentIntentId);
  check(pi.id === order.stripePaymentIntentId && pi.livemode === false && pi.status === "succeeded" &&
    pi.currency === "usd" && pi.amount === order.amountCents && pi.amount_received === order.amountCents &&
    pi.transfer_group === group && !pi.transfer_data && !pi.on_behalf_of && matches(pi.metadata), "INTENT_MISMATCH");
  const chargeId = idOf(pi.latest_charge);
  check(idPattern("ch_", chargeId), "MISSING_CHARGE");
  const charge = await stripe.charges.retrieve(chargeId);
  check(charge.id === chargeId && charge.livemode === false && charge.status === "succeeded" && charge.paid &&
    charge.captured && charge.currency === "usd" && charge.amount === order.amountCents &&
    charge.amount_captured === order.amountCents && idOf(charge.payment_intent) === pi.id &&
    charge.transfer_group === group && !charge.transfer && !charge.transfer_data && !charge.on_behalf_of &&
    charge.payment_method_details?.type === "card", "CHARGE_MISMATCH");
  return {charge, group};
}
export async function cleanOriginalPayment(stripe: Stripe, order: ReviewOrder) {
  const {charge, group} = await readOriginalPayment(stripe, order);
  const [refunds, disputes, transfers] = await Promise.all([
    stripe.refunds.list({charge: charge.id, limit: 1}),
    stripe.disputes.list({charge: charge.id, limit: 1}),
    stripe.transfers.list({transfer_group: group, limit: 1}),
  ]);
  check(!charge.disputed && !charge.refunded && charge.amount_refunded === 0 && !charge.review &&
    [refunds, disputes, transfers].every(page => page.data.length === 0 && !page.has_more), "EXISTING_PAYMENT_RISK");
  return charge.id;
}
export function refundMatchesAttempt(refund: Stripe.Refund, a: RefundAttempt) {
  return idPattern("re_", refund.id) && (!a.stripeRefundId || refund.id === a.stripeRefundId) &&
    refund.currency === "usd" && refund.amount === a.amountCents &&
    idOf(refund.charge) === a.sourceChargeId && idOf(refund.payment_intent) === a.stripePaymentIntentId &&
    refund.metadata?.djjtOrderId === a.orderId && refund.metadata?.djjtRefundAttemptId === a.attemptId &&
    !refund.transfer_reversal && !refund.source_transfer_reversal;
}
