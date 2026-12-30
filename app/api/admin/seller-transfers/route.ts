import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import Stripe from "stripe";
import { isHarborAdmin } from "../../../../lib/seller-application";
import { testSellerTransfersEnabled, verifyTransferPayment, transferMatchesAttempt, TransferBlocked,
  type TransferOrder, type TransferAttempt } from "../../../../lib/harbor-seller-transfer";

const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const utc = "(statement_timestamp() AT TIME ZONE 'UTC')";
// Static SQL only: all request values are parameters. Use the same eligibility
// predicates for the queue, claim and dispatch, not the browser's judgment.
const safeOrder = `o."stripeCheckoutAccountId" IS NULL AND o."paymentStatus" = 'PAID' AND o."shippingStatus" = 'DELIVERED'
  AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_test_'
  AND o."stripePaymentIntentId" IS NOT NULL
  AND o."stripeTransferId" IS NULL AND o."sellerTransferredAt" IS NULL
  AND o."buyerReportedProblemAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "PaymentRiskEvent" r WHERE r."stripePaymentIntentId" = o."stripePaymentIntentId")
  AND NOT EXISTS (SELECT 1 FROM "OrderRefundAttempt" rf WHERE rf."orderId" = o."id")
  AND NOT EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = o."id" AND q."action" = 'DISPUTE_OBSERVED')
  AND o."shippingDestinationSource" = 'STRIPE_CHECKOUT' AND o."shippingDestination" IS NOT NULL
  AND o."shippingTerms" IN ('Free Shipping', 'Buyer Pays Shipping')
  AND NULLIF(BTRIM(o."shippingCarrier"), '') IS NOT NULL
  AND NULLIF(BTRIM(o."trackingNumber"), '') IS NOT NULL
  AND NULLIF(BTRIM(o."deliveryCarrierEvidence"), '') IS NOT NULL
  AND NULLIF(BTRIM(o."deliveryDestinationEvidence"), '') IS NOT NULL
  AND NULLIF(BTRIM(o."deliveryVerifiedByClerkId"), '') IS NOT NULL
  AND o."shippedAt" <= o."deliveredAt" AND o."deliveredAt" <= o."deliveryVerifiedAt"
  AND o."inspectionEndsAt" = o."deliveryVerifiedAt" + interval '72 hours'
  AND o."inspectionEndsAt" <= ${utc}
  AND o."amountCents" > 0 AND o."harborFeeInCents" >= 0 AND o."sellerAmountCents" > 0
  AND o."amountCents" = o."harborFeeInCents" + o."sellerAmountCents"
  AND ((o."shippingTerms" = 'Free Shipping' AND o."shippingQuoteId" IS NULL
    AND o."itemAmountCents" IS NULL AND o."shippingAmountCents" IS NULL)
    OR (o."shippingTerms" = 'Buyer Pays Shipping' AND o."shippingQuoteId" IS NOT NULL
    AND o."buyerUserId" IS NOT NULL AND o."itemAmountCents" > 0 AND o."shippingAmountCents" >= 0
    AND o."itemAmountCents" + o."shippingAmountCents" = o."amountCents"))
  AND s."stripeAccountId" IS NOT NULL`;
const eligible = `(${safeOrder}) AND o."sellerTransferStatus" = 'PENDING' AND a."orderId" IS NULL`;
const reconcileReady = `o."stripeCheckoutAccountId" IS NULL AND (o."sellerTransferStatus" = 'TRANSFER_REVIEW' OR
  (o."sellerTransferStatus" = 'RELEASING' AND GREATEST(a."createdAt", a."dispatchStartedAt") <= ${utc} - interval '15 minutes'))
  AND a."orderId" IS NOT NULL AND o."stripeTransferId" IS NULL AND o."sellerTransferredAt" IS NULL`;
const joins = `FROM "Order" o JOIN "Seller" s ON s."id" = o."sellerId"
  JOIN "Listing" l ON l."id" = o."listingId"
  LEFT JOIN "SellerTransferAttempt" a ON a."orderId" = o."id"`;
type Sql = ReturnType<typeof neon<false, false>>;
function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}
export async function GET(request: Request) {
  try {
    const { userId } = await auth();
    if (!isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) return reply({ error: "Forbidden." }, 403);
    if (!process.env.DATABASE_URL) return reply({ error: "Unavailable." }, 503);
    const orderId = new URL(request.url).searchParams.get("orderId") || null;
    if (orderId !== null && !validId(orderId)) return reply({ error: "Invalid order ID." }, 400);
    const sql = neon(process.env.DATABASE_URL);
    const orders = await sql.query(`SELECT o."id", l."title" AS "listingTitle", s."name" AS "sellerName",
      o."sellerAmountCents", o."sellerTransferStatus", o."inspectionEndsAt", a."reviewCode",
      COALESCE(${eligible}, false) AS "canRelease",
      COALESCE(${reconcileReady}, false) AS "canReconcile"
      ${joins}
      WHERE LEFT(o."stripeCheckoutSessionId", 8) = 'cs_test_'
      AND ($1::text IS NULL OR o."id" = $1)
      AND ($1::text IS NOT NULL OR o."sellerTransferStatus" IN ('PENDING','RELEASING','TRANSFER_REVIEW','ON_HOLD'))
      ORDER BY o."inspectionEndsAt" ASC NULLS LAST, o."id" LIMIT 100`, [orderId]);
    return reply({ ok: true, enabled: testSellerTransfersEnabled(), orders });
  } catch { return reply({ error: "Could not load test transfer review." }, 500); }
}

// Compare the immutable order/payment snapshot throughout the operation.
const exactOrder = `o."id" = $1 AND o."sellerId" = $2 AND o."listingId" = $3
  AND o."buyerUserId" IS NOT DISTINCT FROM $4::text
  AND o."stripeCheckoutSessionId" = $5 AND o."stripePaymentIntentId" = $6 AND s."stripeAccountId" = $7
  AND o."amountCents" = $8 AND o."harborFeeInCents" = $9 AND o."sellerAmountCents" = $10
  AND o."shippingQuoteId" IS NOT DISTINCT FROM $11::text
  AND o."itemAmountCents" IS NOT DISTINCT FROM $12::int
  AND o."shippingAmountCents" IS NOT DISTINCT FROM $13::int AND o."shippingTerms" = $14`;
function orderValues(o: TransferOrder) {
  return [o.id, o.sellerId, o.listingId, o.buyerUserId, o.stripeCheckoutSessionId, o.stripePaymentIntentId,
    o.stripeAccountId, o.amountCents, o.harborFeeInCents, o.sellerAmountCents,
    o.shippingQuoteId, o.itemAmountCents, o.shippingAmountCents, o.shippingTerms];
}
async function claim(sql: Sql, o: TransferOrder, a: TransferAttempt, adminId: string) {
  const rows = await sql.query(`WITH claimed AS (
    UPDATE "Order" o SET "sellerTransferStatus" = 'RELEASING', "updatedAt" = ${utc}
    FROM "Seller" s WHERE s."id" = o."sellerId" AND ${exactOrder} AND ${safeOrder}
      AND o."sellerTransferStatus" = 'PENDING'
      AND NOT EXISTS (SELECT 1 FROM "SellerTransferAttempt" existing WHERE existing."orderId" = o."id")
    RETURNING o."id"
  )
  INSERT INTO "SellerTransferAttempt" ("orderId","attemptId","stripeAccountId","sourceChargeId","transferGroup","amountCents","createdByClerkId")
  SELECT "id", $15, $7, $16, $17, $10, $18 FROM claimed RETURNING "orderId"`,
    [...orderValues(o), a.attemptId, a.sourceChargeId, a.transferGroup, adminId]);
  return rows.length === 1;
}
async function beginDispatch(sql: Sql, o: TransferOrder, a: TransferAttempt) {
  const rows = await sql.query(`WITH locked_order AS (
    UPDATE "Order" o SET "updatedAt" = ${utc}
    FROM "Seller" s WHERE s."id" = o."sellerId" AND ${exactOrder} AND ${safeOrder}
      AND o."sellerTransferStatus" = 'RELEASING'
      AND EXISTS (SELECT 1 FROM "SellerTransferAttempt" a WHERE a."orderId" = o."id"
        AND a."attemptId" = $15 AND a."sourceChargeId" = $16 AND a."transferGroup" = $17
        AND a."dispatchStartedAt" IS NULL AND a."amountCents" = $10 AND a."stripeAccountId" = $7)
    RETURNING o."id"
  )
  UPDATE "SellerTransferAttempt" a SET "dispatchStartedAt" = ${utc}
    FROM locked_order WHERE a."orderId" = locked_order."id" AND a."attemptId" = $15
    AND a."dispatchStartedAt" IS NULL RETURNING a."orderId"`,
    [...orderValues(o), a.attemptId, a.sourceChargeId, a.transferGroup]);
  return rows.length === 1;
}
async function markReview(sql: Sql, a: TransferAttempt, code: string) {
  await sql.query(`WITH held AS (
    UPDATE "Order" o SET "sellerTransferStatus" = 'TRANSFER_REVIEW', "updatedAt" = ${utc}
    WHERE o."id" = $1 AND o."sellerTransferStatus" IN ('RELEASING','TRANSFER_REVIEW')
      AND o."stripeTransferId" IS NULL AND EXISTS (SELECT 1 FROM "SellerTransferAttempt" a
        WHERE a."orderId" = o."id" AND a."attemptId" = $2)
    RETURNING o."id")
    UPDATE "SellerTransferAttempt" a SET "reviewCode" = $3 FROM held
    WHERE a."orderId" = held."id" AND a."attemptId" = $2`, [a.orderId, a.attemptId, code]);
}
async function recordTransfer(sql: Sql, a: TransferAttempt, transfer: Stripe.Transfer) {
  if (!transferMatchesAttempt(transfer, a)) throw new TransferBlocked("TRANSFER_RESPONSE_MISMATCH");
  const rows = await sql.query(`WITH recorded AS (
    UPDATE "Order" o SET "sellerTransferStatus" = 'TRANSFERRED', "stripeTransferId" = $3,
      "sellerTransferredAt" = (to_timestamp($4::double precision) AT TIME ZONE 'UTC'), "updatedAt" = ${utc}
    WHERE o."id" = $1 AND o."sellerTransferStatus" IN ('RELEASING','TRANSFER_REVIEW')
      AND o."stripeTransferId" IS NULL AND o."sellerTransferredAt" IS NULL
      AND EXISTS (SELECT 1 FROM "SellerTransferAttempt" a WHERE a."orderId" = o."id"
        AND a."attemptId" = $2 AND a."dispatchStartedAt" IS NOT NULL)
    RETURNING o."id")
    UPDATE "SellerTransferAttempt" a SET "reviewCode" = NULL FROM recorded
      WHERE a."orderId" = recorded."id" AND a."attemptId" = $2 RETURNING a."orderId"`,
    [a.orderId, a.attemptId, transfer.id, transfer.created]);
  if (rows.length !== 1) throw new TransferBlocked("TRANSFER_RECORD_UNCERTAIN");
}
export async function POST(request: Request) {
  let attempt: TransferAttempt | undefined;
  let sql: Sql | undefined;
  try {
    const { userId } = await auth();
    if (!userId || !isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) return reply({ error: "Forbidden." }, 403);
    if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Invalid origin." }, 403);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return reply({ error: "JSON required." }, 415);
    if (!testSellerTransfersEnabled() || !process.env.DATABASE_URL) return reply({ error: "Local test transfers are disabled." }, 503);
    const body = await request.json().catch(() => null);
    if (!body || !validId(body.orderId) || body.confirmTest !== true ||
      !["release", "reconcile"].includes(body.action) ||
      !Number.isSafeInteger(body.expectedAmountCents) || body.expectedAmountCents <= 0) return reply({ error: "Explicit test confirmation and exact amount required." }, 400);
    sql = neon(process.env.DATABASE_URL);
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { maxNetworkRetries: 0, timeout: 15000 });
    if (body.action === "reconcile") {
      const rows = await sql.query(`SELECT a."orderId", a."attemptId", a."stripeAccountId", a."sourceChargeId",
        a."transferGroup", a."amountCents"
        ${joins} WHERE o."id" = $1 AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_test_'
        AND ${reconcileReady} AND a."dispatchStartedAt" IS NOT NULL AND a."amountCents" = $2`,
        [body.orderId, body.expectedAmountCents]);
      if (rows.length !== 1) return reply({ error: "No reconcilable dispatched test attempt." }, 409);
      attempt = rows[0] as TransferAttempt;
      const found = await stripe.transfers.list({ transfer_group: attempt.transferGroup, limit: 2 });
      if (found.has_more || found.data.length !== 1) throw new TransferBlocked("RECONCILIATION_UNCERTAIN");
      await recordTransfer(sql, attempt, found.data[0]);
      return reply({ ok: true, status: "TRANSFERRED" });
    }
    const rows = await sql.query(`SELECT o."id", o."sellerId", o."listingId", o."buyerUserId", o."stripeCheckoutSessionId",
      o."stripePaymentIntentId", s."stripeAccountId", o."amountCents", o."harborFeeInCents", o."sellerAmountCents",
      o."shippingQuoteId", o."itemAmountCents", o."shippingAmountCents", o."shippingTerms"
      ${joins} WHERE o."id" = $1 AND ${eligible}`, [body.orderId]);
    if (rows.length !== 1) return reply({ error: "Order is not eligible." }, 409);
    const order = rows[0] as TransferOrder;
    if (order.sellerAmountCents !== body.expectedAmountCents) return reply({ error: "Amount changed. Refresh review." }, 409);
    const payment = await verifyTransferPayment(stripe, process.env.STRIPE_SECRET_KEY!, order);
    const candidate = { orderId: order.id, attemptId: randomUUID(), stripeAccountId: order.stripeAccountId,
      amountCents: order.sellerAmountCents, ...payment };
    if (!await claim(sql, order, candidate, userId)) return reply({ error: "Order changed or already claimed." }, 409);
    attempt = candidate;
    await verifyTransferPayment(stripe, process.env.STRIPE_SECRET_KEY!, order, attempt);
    if (!testSellerTransfersEnabled() || !await beginDispatch(sql, order, attempt)) throw new TransferBlocked("DISPATCH_BLOCKED");
    const transfer = await stripe.transfers.create({
      amount: attempt.amountCents, currency: "usd", destination: attempt.stripeAccountId,
      source_transaction: attempt.sourceChargeId, transfer_group: attempt.transferGroup,
      metadata: { djjtOrderId: attempt.orderId, djjtAttemptId: attempt.attemptId },
    }, { idempotencyKey: "djjt-test-transfer-" + attempt.attemptId });
    await recordTransfer(sql, attempt, transfer);
    return reply({ ok: true, status: "TRANSFERRED" });
  } catch (error) {
    const code = error instanceof TransferBlocked ? error.code : "TRANSFER_OUTCOME_UNCERTAIN";
    if (attempt && sql) {
      try { await markReview(sql, attempt, code); } catch { /* durable attempt remains non-retryable */ }
    }
    return reply({ error: "Test transfer blocked or requires review. No automatic retry.", code }, 409);
  }
}
