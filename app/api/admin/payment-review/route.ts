import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import Stripe from "stripe";
import { isHarborAdmin } from "../../../../lib/seller-application";
import { testReviewActionsEnabled, cleanOriginalPayment, readOriginalPayment, refundMatchesAttempt, ReviewBlocked,
  type ReviewOrder, type RefundAttempt } from "../../../../lib/harbor-payment-review";

const reply = (body: object, status = 200) => NextResponse.json(body, {status, headers: {"Cache-Control":"private, no-store"}});
type Sql = ReturnType<typeof neon<false, false>>;
const utc = "(statement_timestamp() AT TIME ZONE 'UTC')";
const testOrder = `o."stripeCheckoutAccountId" IS NULL AND LEFT(o."stripeCheckoutSessionId",8) = 'cs_test_' AND o."stripePaymentIntentId" IS NOT NULL`;
const noRisk = `NOT EXISTS (SELECT 1 FROM "PaymentRiskEvent" r WHERE r."stripePaymentIntentId" = o."stripePaymentIntentId")
  AND NOT EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = o."id" AND q."action" = 'DISPUTE_OBSERVED')`;
const noTransfer = `o."stripeTransferId" IS NULL AND o."sellerTransferredAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "SellerTransferAttempt" a WHERE a."orderId" = o."id")`;
const noRefund = `NOT EXISTS (SELECT 1 FROM "OrderRefundAttempt" rf WHERE rf."orderId" = o."id")`;
const unspent = `${testOrder} AND o."paymentStatus" = 'PAID' AND o."sellerTransferStatus" IN ('PENDING','ON_HOLD')
  AND ${noTransfer} AND ${noRisk}`;
const verifiedDelivery = `o."shippingStatus" = 'DELIVERED' AND o."shippingDestinationSource" = 'STRIPE_CHECKOUT'
  AND o."shippingTerms" IN ('Free Shipping','Buyer Pays Shipping') AND o."shippingDestination" IS NOT NULL
  AND NULLIF(BTRIM(o."shippingCarrier"), '') IS NOT NULL AND NULLIF(BTRIM(o."trackingNumber"), '') IS NOT NULL
  AND NULLIF(BTRIM(o."deliveryCarrierEvidence"), '') IS NOT NULL AND NULLIF(BTRIM(o."deliveryDestinationEvidence"), '') IS NOT NULL
  AND NULLIF(BTRIM(o."deliveryVerifiedByClerkId"), '') IS NOT NULL
  AND o."shippedAt" <= o."deliveredAt" AND o."deliveredAt" <= o."deliveryVerifiedAt"
  AND o."inspectionEndsAt" = o."deliveryVerifiedAt" + interval '72 hours' AND o."inspectionEndsAt" <= ${utc}`;
const canClear = `${unspent} AND ${noRefund} AND ${verifiedDelivery}
  AND o."sellerTransferStatus" = 'ON_HOLD' AND o."buyerReportedProblemAt" IS NOT NULL`;
const lookup = `FROM "Order" o JOIN "Listing" l ON l."id" = o."listingId"
  LEFT JOIN "OrderRefundAttempt" f ON f."orderId" = o."id"`;
const exact = `o."id" = $1 AND o."stripeCheckoutSessionId" = $2 AND o."stripePaymentIntentId" = $3
  AND o."amountCents" = $4 AND o."sellerId" = $5 AND o."listingId" = $6
  AND o."buyerUserId" IS NOT DISTINCT FROM $7::text AND o."harborFeeInCents" = $8 AND o."sellerAmountCents" = $9`;
const values = (o: ReviewOrder) => [o.id,o.stripeCheckoutSessionId,o.stripePaymentIntentId,o.amountCents,
  o.sellerId,o.listingId,o.buyerUserId,o.harborFeeInCents,o.sellerAmountCents];
const validId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
export async function GET(request: Request) {
  try {
    const {userId} = await auth();
    if (!isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) return reply({error:"Forbidden."},403);
    if (!process.env.DATABASE_URL) return reply({error:"Unavailable."},503);
    const id = new URL(request.url).searchParams.get("orderId") || null;
    if (id !== null && !validId(id)) return reply({error:"Invalid order ID."},400);
    const sql = neon(process.env.DATABASE_URL);
    const orders = await sql.query(`SELECT o."id", l."title" AS "listingTitle", o."amountCents", o."paymentStatus",
      o."sellerTransferStatus", o."shippingStatus", o."buyerReportedProblemAt"::text AS "reportVersion",
      CASE WHEN $1::text = o."id" THEN o."buyerProblemDetails" ELSE NULL END AS "buyerProblemDetails",
      f."refundStatus", f."reviewCode",
      COALESCE(${unspent} AND ${noRefund},false) AS "canRefund",
      COALESCE(${canClear},false) AS "canClear",
      COALESCE(f."dispatchStartedAt" IS NOT NULL AND f."refundStatus" NOT IN ('SUCCEEDED','CLAIMED')
        AND f."dispatchStartedAt" <= ${utc} - interval '15 minutes',false) AS "canReconcile",
      (NOT (${noRisk})) AS "hasRisk",
      (SELECT jsonb_agg(jsonb_build_object('type', r."eventType", 'status', r."objectStatus", 'at',r."stripeCreatedAt"))
        FROM (SELECT "eventType","objectStatus","stripeCreatedAt" FROM "PaymentRiskEvent"
          WHERE "stripePaymentIntentId" = o."stripePaymentIntentId" ORDER BY "stripeCreatedAt" DESC,"eventId" LIMIT 20) r) AS "riskEvents",
      (SELECT count(*) FROM "OrderPaymentReview" a WHERE a."orderId" = o."id") AS "reviewCount"
      ${lookup} WHERE ${testOrder} AND ($1::text IS NULL OR o."id" = $1)
      AND ($1::text IS NOT NULL OR o."sellerTransferStatus" = 'ON_HOLD' OR NOT (${noRisk}) OR f."orderId" IS NOT NULL)
      ORDER BY o."createdAt" DESC LIMIT 100`,[id]);
    // Out-of-order and non-marketplace notifications stay visible without exposing payment identifiers.
    const unmatched = await sql.query(`SELECT count(*) AS "count" FROM "PaymentRiskEvent" r
      WHERE NOT EXISTS (SELECT 1 FROM "Order" o WHERE o."stripePaymentIntentId" = r."stripePaymentIntentId")`,[]);
    return reply({ok:true, enabled:testReviewActionsEnabled(), orders, unmatchedCount:Number(unmatched[0]?.count || 0)});
  } catch {return reply({error:"Could not load review."},500);}
}

async function checkRefundFunds(stripe: Stripe, amount: number) {
  const balance = await stripe.balance.retrieve();
  if (balance.livemode !== false || !balance.available.some(b => b.currency === "usd" && b.amount >= amount))
    throw new ReviewBlocked("REFUND_FUNDS_UNAVAILABLE");
}
async function claimRefund(sql: Sql, o: ReviewOrder, a: RefundAttempt, admin: string, reason: string) {
  const rows = await sql.query(`WITH claimed AS (
    UPDATE "Order" o SET "sellerTransferStatus" = 'ON_HOLD', "updatedAt" = ${utc}
    WHERE ${exact} AND ${unspent} AND ${noRefund} RETURNING o."id")
    INSERT INTO "OrderRefundAttempt" ("orderId","attemptId","stripePaymentIntentId","sourceChargeId","amountCents","createdByClerkId","reason")
    SELECT "id",$10,$3,$11,$4,$12,$13 FROM claimed RETURNING "orderId"`,
    [...values(o),a.attemptId,a.sourceChargeId,admin,reason]);
  return rows.length === 1;
}
async function beginRefund(sql: Sql, o: ReviewOrder, a: RefundAttempt) {
  const rows = await sql.query(`WITH locked AS (
    UPDATE "Order" o SET "updatedAt" = ${utc} WHERE ${exact} AND ${unspent}
      AND o."sellerTransferStatus" = 'ON_HOLD'
      AND EXISTS (SELECT 1 FROM "OrderRefundAttempt" f WHERE f."orderId" = o."id"
        AND f."attemptId" = $10 AND f."sourceChargeId" = $11 AND f."stripePaymentIntentId" = $3
        AND f."amountCents" = $4 AND f."dispatchStartedAt" IS NULL AND f."refundStatus" = 'CLAIMED')
      RETURNING o."id")
    UPDATE "OrderRefundAttempt" f SET "dispatchStartedAt" = ${utc}, "refundStatus" = 'DISPATCHED'
    FROM locked WHERE f."orderId" = locked."id" AND f."attemptId" = $10 AND f."dispatchStartedAt" IS NULL
    RETURNING f."orderId"`,[...values(o),a.attemptId,a.sourceChargeId]);
  return rows.length === 1;
}
async function markReview(sql: Sql, a: RefundAttempt, code: string) {
  await sql.query(`UPDATE "OrderRefundAttempt" SET "reviewCode" = $3, "refundStatus" = 'REVIEW'
    WHERE "orderId" = $1 AND "attemptId" = $2 AND "refundStatus" <> 'SUCCEEDED'`,[a.orderId,a.attemptId,code]);
}
async function recordRefund(sql: Sql, a: RefundAttempt, refund: Stripe.Refund, admin: string, reason: string, action: "REFUND_RECORDED" | "REFUND_RECONCILED") {
  if (!refundMatchesAttempt(refund,a)) throw new ReviewBlocked("REFUND_RESPONSE_MISMATCH");
  const succeeded = refund.status === "succeeded";
  const status = succeeded ? "SUCCEEDED" : "REVIEW";
  // Never claim success for pending/failed/canceled/unknown refunds. No retry is allowed.
  const rows = await sql.query(`WITH locked AS (
    UPDATE "Order" o SET "paymentStatus" = CASE WHEN $4::boolean THEN 'REFUNDED' ELSE o."paymentStatus" END,
      "sellerTransferStatus" = 'ON_HOLD', "updatedAt" = ${utc}
    WHERE o."id" = $1 AND o."stripePaymentIntentId" = $5 AND o."amountCents" = $6
      AND o."paymentStatus" = 'PAID' AND o."sellerTransferStatus" = 'ON_HOLD' AND ${noTransfer}
      AND EXISTS (SELECT 1 FROM "OrderRefundAttempt" f WHERE f."orderId" = o."id" AND f."attemptId" = $2
        AND f."dispatchStartedAt" IS NOT NULL AND f."sourceChargeId" = $7
        AND (f."stripeRefundId" IS NULL OR f."stripeRefundId" = $3) AND f."refundStatus" <> 'SUCCEEDED')
    RETURNING o."id"), recorded AS (
    UPDATE "OrderRefundAttempt" f SET "stripeRefundId" = $3, "refundStatus" = $8, "reviewCode" = $9
    FROM locked WHERE f."orderId" = locked."id" AND f."attemptId" = $2 AND f."refundStatus" <> 'SUCCEEDED' RETURNING f."orderId")
    INSERT INTO "OrderPaymentReview" ("id","orderId","action","adminClerkId","reason","stripeObjectId","stripeObjectStatus")
    SELECT $10,"orderId",$11,$12,$13,$3,$8 FROM recorded RETURNING "orderId"`,
    [a.orderId,a.attemptId,refund.id,succeeded,a.stripePaymentIntentId,a.amountCents,a.sourceChargeId,status,
      succeeded ? null : "REFUND_NOT_CONFIRMED",randomUUID(),action,admin,reason]);
  if (rows.length !== 1) throw new ReviewBlocked("REFUND_RECORD_UNCERTAIN");
  return status;
}
export async function POST(request: Request) {
  let sql: Sql | undefined;
  let attempt: RefundAttempt | undefined;
  try {
    const {userId} = await auth();
    if (!userId || !isHarborAdmin(userId,process.env.HARBOR_ADMIN_CLERK_USER_IDS)) return reply({error:"Forbidden."},403);
    if (request.headers.get("origin") !== new URL(request.url).origin) return reply({error:"Invalid origin."},403);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return reply({error:"JSON required."},415);
    if (!testReviewActionsEnabled() || !process.env.DATABASE_URL) return reply({error:"Local test review disabled."},503);
    const body = await request.json().catch(()=>null);
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (!body || !validId(body.orderId) || body.confirmTest !== true ||
      !["refund","reconcile","clear_buyer_hold","record_dispute"].includes(body.action) ||
      !Number.isSafeInteger(body.expectedAmountCents) || body.expectedAmountCents <= 0 ||
      reason.length < 10 || reason.length > 1000) return reply({error:"Exact amount, confirmation and review reason required."},400);
    sql = neon(process.env.DATABASE_URL);
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!,{maxNetworkRetries:0,timeout:15000});
    if (body.action === "reconcile") {
      const rows = await sql.query(`SELECT f."orderId", f."attemptId", f."stripePaymentIntentId", f."sourceChargeId", f."amountCents", f."stripeRefundId"
        ${lookup} WHERE o."id" = $1 AND ${testOrder} AND f."amountCents" = $2 AND ${noTransfer}
        AND f."refundStatus" IN ('DISPATCHED','REVIEW') AND f."dispatchStartedAt" <= ${utc} - interval '15 minutes'`,
        [body.orderId,body.expectedAmountCents]);
      if (rows.length !== 1) return reply({error:"No reconcilable test refund."},409);
      attempt = rows[0] as RefundAttempt;
      const found = await stripe.refunds.list({charge:attempt.sourceChargeId,limit:2});
      if (found.has_more || found.data.length !== 1) throw new ReviewBlocked("REFUND_RECONCILIATION_UNCERTAIN");
      return reply({ok:true,status:await recordRefund(sql,attempt,found.data[0],userId,reason,"REFUND_RECONCILED")});
    }
    const predicate = body.action === "record_dispute" ? testOrder : body.action === "clear_buyer_hold" ? canClear : `${unspent} AND ${noRefund}`;
    const rows = await sql.query(`SELECT o."id",o."sellerId",o."listingId",o."buyerUserId",o."stripeCheckoutSessionId",
      o."stripePaymentIntentId",o."amountCents",o."harborFeeInCents",o."sellerAmountCents",
      o."buyerReportedProblemAt"::text AS "reportVersion", o."buyerProblemDetails"
      ${lookup} WHERE o."id" = $1 AND ${predicate}`,[body.orderId]);
    if (rows.length !== 1) return reply({error:"Order is not eligible."},409);
    const order = rows[0] as ReviewOrder & {reportVersion:string|null; buyerProblemDetails:string|null};
    if (order.amountCents !== body.expectedAmountCents) return reply({error:"Amount changed. Refresh review."},409);
    if (body.action === "record_dispute") {
      const {charge} = await readOriginalPayment(stripe,order);
      const found = await stripe.disputes.list({charge:charge.id,limit:2});
      if (found.has_more || found.data.length !== 1) throw new ReviewBlocked("DISPUTE_REVIEW_REQUIRED");
      const d = found.data[0];
      const disputeCharge = typeof d.charge === "string" ? d.charge : d.charge?.id;
      if (d.livemode !== false || disputeCharge !== charge.id || !["won","lost","warning_closed"].includes(d.status))
        throw new ReviewBlocked("DISPUTE_NOT_FINAL");
      // Record an observed processor outcome; never treat an accepted/lost/won dispute as permission to release.
      const audit = await sql.query(`WITH held AS (
        UPDATE "Order" o SET "sellerTransferStatus" = CASE WHEN o."sellerTransferStatus" = 'PENDING' THEN 'ON_HOLD' ELSE o."sellerTransferStatus" END,
          "updatedAt" = ${utc} WHERE ${exact} AND ${testOrder} RETURNING o."id")
        INSERT INTO "OrderPaymentReview" ("id","orderId","action","adminClerkId","reason","stripeObjectId","stripeObjectStatus")
        SELECT $10,"id",'DISPUTE_OBSERVED',$11,$12,$13,$14 FROM held
        RETURNING "id"`,[...values(order),randomUUID(),userId,reason,d.id,d.status]);
      if (audit.length !== 1) throw new ReviewBlocked("ORDER_CHANGED");
      return reply({ok:true,status:"DISPUTE_RECORDED_HOLD_REMAINS"});
    }
    if (body.action === "clear_buyer_hold" && (typeof body.reportVersion !== "string" || body.reportVersion !== order.reportVersion))
      return reply({error:"Problem report changed. Refresh review."},409);
    const chargeId = await cleanOriginalPayment(stripe,order);
    if (body.action === "clear_buyer_hold") {
      // Archive exact original report and admin reason atomically, then return to PENDING, NOT paid out.
      const cleared = await sql.query(`WITH cleared AS (
        UPDATE "Order" o SET "buyerReportedProblemAt" = NULL, "buyerProblemDetails" = NULL,
          "sellerTransferStatus" = 'PENDING', "updatedAt" = ${utc}
        WHERE ${exact} AND ${canClear} AND o."buyerReportedProblemAt"::text = $10
          AND o."buyerProblemDetails" IS NOT DISTINCT FROM $11::text RETURNING o."id")
        INSERT INTO "OrderPaymentReview" ("id","orderId","action","adminClerkId","reason","priorProblemAt","priorProblemDetails","stripeObjectId")
        SELECT $12,"id",'BUYER_HOLD_CLEARED',$13,$14,$10::timestamp,$11,$15 FROM cleared RETURNING "id"`,
        [...values(order),order.reportVersion,order.buyerProblemDetails,randomUUID(),userId,reason,chargeId]);
      if (cleared.length !== 1) throw new ReviewBlocked("HOLD_CHANGED");
      return reply({ok:true,status:"HOLD_CLEARED_NOT_TRANSFERRED"});
    }
    await checkRefundFunds(stripe,order.amountCents);
    const candidate: RefundAttempt = {orderId:order.id,attemptId:randomUUID(),stripePaymentIntentId:order.stripePaymentIntentId,
      sourceChargeId:chargeId,amountCents:order.amountCents};
    if (!await claimRefund(sql,order,candidate,userId,reason)) throw new ReviewBlocked("REFUND_CLAIM_BLOCKED");
    attempt = candidate;
    if (await cleanOriginalPayment(stripe,order) !== attempt.sourceChargeId) throw new ReviewBlocked("CHARGE_CHANGED");
    await checkRefundFunds(stripe,order.amountCents);
    if (!testReviewActionsEnabled() || !await beginRefund(sql,order,attempt)) throw new ReviewBlocked("REFUND_DISPATCH_BLOCKED");
    const refund = await stripe.refunds.create({charge:attempt.sourceChargeId,amount:attempt.amountCents,
      metadata:{djjtOrderId:attempt.orderId,djjtRefundAttemptId:attempt.attemptId}},
      {idempotencyKey:"djjt-test-refund-"+attempt.attemptId});
    return reply({ok:true,status:await recordRefund(sql,attempt,refund,userId,reason,"REFUND_RECORDED")});
  } catch(error) {
    const code = error instanceof ReviewBlocked ? error.code : "REVIEW_OUTCOME_UNCERTAIN";
    if (sql && attempt) {try {await markReview(sql,attempt,code);} catch {/* durable claim remains */}}
    return reply({error:"Review blocked or outcome uncertain. No automatic retry.",code},409);
  }
}
