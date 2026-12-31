import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import Stripe from "stripe";
import { neon } from "@neondatabase/serverless";
import { DESTINATION_SOURCE, parseStoredDestination } from "../../../lib/harbor-shipping";
import {
  canReportOrderProblem,
  guestOrderCookieHash,
  isCheckoutSessionId,
} from "../../../lib/harbor-order-access";

const noStore = { "Cache-Control": "private, no-store" };

function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: noStore });
}

function unavailable() {
  return json({
    ok: false,
    error: "This order is unavailable. Sign in with the purchasing account or use the browser used for guest checkout. Contact Harbor support if you no longer have access.",
  }, 404);
}

function priceLabel(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export async function GET(request: Request) {
  try {
    const sessionId = new URL(request.url).searchParams.get("session_id");
    if (!isCheckoutSessionId(sessionId)) return json({ ok: false, error: "Invalid checkout session." }, 400);

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) return json({ ok: false, error: "Order verification is unavailable." }, 503);

    const { userId: clerkUserId } = await auth();
    const guestHash = guestOrderCookieHash(request, sessionId);
    if (!clerkUserId && !guestHash) return unavailable();

    const sql = neon(databaseUrl);

    // One database snapshot covers both sides of the webhook transaction.
    // No Stripe request or order details for a session ID alone.
    const records = await sql`
      SELECT 'recorded' AS "source",
        l."title", l."slug", s."name" AS "seller",
        o."amountCents", o."itemAmountCents", o."shippingAmountCents", o."shippingQuoteId", o."createdAt", o."paymentStatus",
        o."shippingTerms", o."shippingDestination", o."shippingDestinationSource",
        o."shippingStatus", o."deliveredAt", o."deliveryVerifiedAt", o."inspectionEndsAt",
        o."buyerReportedProblemAt", o."buyerProblemDetails", o."sellerTransferStatus",
        o."stripeTransferId", o."sellerTransferredAt",
        (EXISTS (SELECT 1 FROM "PaymentRiskEvent" r WHERE r."stripePaymentIntentId" = o."stripePaymentIntentId")
          OR EXISTS (SELECT 1 FROM "OrderRefundAttempt" f WHERE f."orderId" = o."id")
          OR EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = o."id" AND q."action" = 'DISPUTE_OBSERVED')) AS "paymentReviewRequired",
        EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = o."id" AND q."action" = 'BUYER_HOLD_CLEARED') AS "priorProblemReviewed",
        o."id" AS "orderDbId", NULL::text AS "reservationId",
        l."id" AS "listingId", o."sellerId", o."buyerUserId", o."stripeCheckoutAccountId"
      FROM "Order" o
      JOIN "Listing" l ON l."id" = o."listingId"
      JOIN "Seller" s ON s."id" = o."sellerId"
      LEFT JOIN "User" u ON u."id" = o."buyerUserId"
      WHERE o."stripeCheckoutSessionId" = ${sessionId}
        AND (
          (o."buyerUserId" IS NOT NULL AND u."clerkUserId" = ${clerkUserId ?? null})
          OR (o."buyerUserId" IS NULL AND o."guestOrderTokenHash" = ${guestHash})
        )
      UNION ALL
      SELECT 'reserved' AS "source",
        l."title", l."slug", s."name" AS "seller",
        (l."priceCents" + COALESCE(q."shippingCents", 0)) AS "amountCents",
        CASE WHEN q."id" IS NOT NULL THEN l."priceCents" ELSE NULL END AS "itemAmountCents", q."shippingCents" AS "shippingAmountCents", l."reservedShippingQuoteId" AS "shippingQuoteId", l."createdAt",
        NULL::text AS "paymentStatus", NULL::text AS "shippingTerms",
        NULL::jsonb AS "shippingDestination", NULL::text AS "shippingDestinationSource", NULL::text AS "shippingStatus",
        NULL::timestamp AS "deliveredAt", NULL::timestamp AS "deliveryVerifiedAt",
        NULL::timestamp AS "inspectionEndsAt", NULL::timestamp AS "buyerReportedProblemAt",
        NULL::text AS "buyerProblemDetails",
        NULL::text AS "sellerTransferStatus", NULL::text AS "stripeTransferId",
        NULL::timestamp AS "sellerTransferredAt", false AS "paymentReviewRequired", false AS "priorProblemReviewed", NULL::text AS "orderDbId",
        l."reservationId", l."id" AS "listingId", l."sellerId",
        l."reservedByUserId" AS "buyerUserId", l."stripeCheckoutAccountId"
      FROM "Listing" l
      JOIN "Seller" s ON s."id" = l."sellerId"
      LEFT JOIN "User" u ON u."id" = l."reservedByUserId"
      LEFT JOIN "ShippingQuote" q ON q."id" = l."reservedShippingQuoteId"
      WHERE l."stripeCheckoutSessionId" = ${sessionId}
        AND l."status" = 'ACTIVE' AND l."reservationId" IS NOT NULL
        AND (
          (l."reservedByUserId" IS NOT NULL AND u."clerkUserId" = ${clerkUserId ?? null})
          OR (l."reservedByUserId" IS NULL AND l."guestCheckoutTokenHash" = ${guestHash})
        )
      LIMIT 2
    `;

    if (records.length !== 1) return unavailable();
    const row = records[0];
    const amountCents = Number(row.amountCents);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      return json({ ok: false, error: "Order verification is unavailable." }, 503);
    }

    const recorded = row.source === "recorded";
    let paymentConfirmed = false;
    let receiptAmountCents = amountCents;
    let orderedAt = new Date(row.createdAt).toISOString();
    if (recorded) {
      // Signed webhook has already recorded the order; avoid unnecessary Stripe calls.
      paymentConfirmed = row.paymentStatus === "PAID";
    } else {
      const secretKey = process.env.STRIPE_SECRET_KEY;
      if (!secretKey) return json({ ok: false, error: "Order verification is unavailable." }, 503);

      const stripe = new Stripe(secretKey);
      const session = await stripe.checkout.sessions.retrieve(sessionId, {}, row.stripeCheckoutAccountId ? { stripeAccount: String(row.stripeCheckoutAccountId) } : {});
      const metadata = session.metadata || {};
      if (session.id !== sessionId || session.mode !== "payment" ||
          session.currency !== "usd" ||
          (session.amount_subtotal ?? session.amount_total) !== amountCents ||
          session.amount_total !== amountCents + (session.total_details?.amount_tax ?? 0) ||
          !Number.isSafeInteger(session.total_details?.amount_tax ?? 0) ||
          (session.total_details?.amount_tax ?? 0) < 0 ||
          (session.total_details?.amount_discount ?? 0) !== 0 ||
          (session.total_details?.amount_shipping ?? 0) !== 0 ||
          ((session.livemode || (session.total_details?.amount_tax ?? 0) > 0) &&
            (!session.automatic_tax?.enabled ||
             session.automatic_tax.status !== "complete" ||
             session.total_details == null)) ||
          metadata.reservationId !== row.reservationId ||
          metadata.listingId !== row.listingId || metadata.sellerId !== row.sellerId ||
          (metadata.shippingQuoteId ?? null) !== (row.shippingQuoteId ?? null) ||
          (row.shippingQuoteId != null && (metadata.itemAmountCents !== String(row.itemAmountCents) || metadata.shippingAmountCents !== String(row.shippingAmountCents))) ||
          (row.buyerUserId === null
            ? metadata.checkoutType !== "guest"
            : metadata.checkoutType !== "registered" || metadata.buyerUserId !== row.buyerUserId)) {
        return json({ ok: false, error: "Checkout verification is unavailable." }, 409);
      }
      receiptAmountCents = session.amount_total!;
      paymentConfirmed = session.payment_status === "paid";
      orderedAt = new Date(session.created * 1000).toISOString();
    }

    return json({
      ok: true,
      orderRecorded: recorded,
      paymentConfirmed,
      order: {
        title: row.title,
        slug: row.slug,
        price: priceLabel(receiptAmountCents),
        itemPrice: row.shippingQuoteId != null ? priceLabel(Number(row.itemAmountCents)) : null,
        shippingPrice: row.shippingQuoteId != null ? priceLabel(Number(row.shippingAmountCents)) : null,
        seller: row.seller,
        orderId: sessionId,
        status: paymentConfirmed ? "Payment Confirmed" : recorded ? row.paymentStatus : "Awaiting Payment Confirmation",
        orderedAt,
        testMode: sessionId.startsWith("cs_test_"),
        shippingStatus: recorded ? row.shippingStatus ?? null : null,
        shippingTerms: recorded ? row.shippingTerms ?? null : null,
        shippingDestination: recorded && row.shippingDestinationSource === DESTINATION_SOURCE
          ? parseStoredDestination(row.shippingDestination) : null,
        deliveredAt: recorded && row.deliveryVerifiedAt ? row.deliveredAt : null,
        deliveryVerifiedAt: recorded ? row.deliveryVerifiedAt ?? null : null,
        inspectionEndsAt: recorded && row.deliveryVerifiedAt ? row.inspectionEndsAt : null,
        buyerReportedProblemAt: recorded ? row.buyerReportedProblemAt : null,
        paymentReviewRequired: recorded && row.paymentReviewRequired === true,
        priorProblemReviewed: recorded && row.priorProblemReviewed === true,
        buyerProblemDetails: recorded ? row.buyerProblemDetails : null,
        canReportProblem: recorded && !row.buyerReportedProblemAt && canReportOrderProblem({
          paymentStatus: row.paymentStatus,
          sellerTransferStatus: row.sellerTransferStatus,
          stripeTransferId: row.stripeTransferId,
          sellerTransferredAt: row.sellerTransferredAt,
        }),
      },
    });
  } catch {
    console.error("[Harbor order access] Order verification failed");
    return json({ ok: false, error: "Unable to retrieve your order." }, 500);
  }
}

export async function POST(request: Request) {
  try {
    // A browser must make a same-origin JSON request; no cross-site form writes.
    if (request.headers.get("origin") !== new URL(request.url).origin) {
      return json({ ok: false, error: "Invalid request origin." }, 403);
    }
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
      return json({ ok: false, error: "JSON request required." }, 415);
    }
    const body = await request.json().catch(() => null);
    const sessionId = body?.sessionId;
    if (!isCheckoutSessionId(sessionId)) return json({ ok: false, error: "Invalid checkout session." }, 400);
    const details = typeof body?.details === "string" ? body.details.trim() : "";
    if (details.length < 10 || details.length > 1000) {
      return json({ ok: false, error: "Describe the problem in 10–1000 characters." }, 400);
    }
    const { userId: clerkUserId } = await auth();
    const guestHash = guestOrderCookieHash(request, sessionId);
    if (!clerkUserId && !guestHash) return unavailable();

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) return json({ ok: false, error: "Problem reporting is unavailable." }, 503);

    const sql = neon(databaseUrl);
    // Ownership and payment state are checked in the write.
    // Repeated reports preserve the first timestamp and description.
    // Direct payments retain their Stripe-managed status.
    // Only historical platform-managed orders retain the legacy hold.
    // No money is moved.
    const rows = await sql`
      UPDATE "Order" o
      SET "buyerReportedProblemAt" = COALESCE(o."buyerReportedProblemAt", NOW()),
          "buyerProblemDetails" = CASE WHEN o."buyerReportedProblemAt" IS NULL THEN ${details} ELSE o."buyerProblemDetails" END,
          "sellerTransferStatus" = CASE
            WHEN o."stripeCheckoutAccountId" IS NOT NULL
            THEN o."sellerTransferStatus"
            ELSE 'ON_HOLD'
          END,
          "updatedAt" = CASE WHEN o."buyerReportedProblemAt" IS NULL OR o."sellerTransferStatus" = 'PENDING' THEN NOW() ELSE o."updatedAt" END
      WHERE o."stripeCheckoutSessionId" = ${sessionId}
        AND o."paymentStatus" = 'PAID'
        AND (
          (o."stripeCheckoutAccountId" IS NOT NULL AND o."sellerTransferStatus" = 'DIRECT_STRIPE')
          OR
          (o."stripeCheckoutAccountId" IS NULL AND o."sellerTransferStatus" IN ('PENDING', 'ON_HOLD'))
        )
        AND o."stripeTransferId" IS NULL AND o."sellerTransferredAt" IS NULL
        AND (
          (o."buyerUserId" IS NOT NULL AND EXISTS (
            SELECT 1 FROM "User" u
            WHERE u."id" = o."buyerUserId" AND u."clerkUserId" = ${clerkUserId ?? null}
          ))
          OR (o."buyerUserId" IS NULL AND o."guestOrderTokenHash" = ${guestHash})
        )
      RETURNING o."buyerReportedProblemAt", o."buyerProblemDetails"
    `;

    if (rows.length !== 1) {
      return json({ ok: false, error: "This order is unavailable or is no longer eligible for this report. Please contact Harbor support." }, 404);
    }
    return json({ ok: true, buyerReportedProblemAt: rows[0].buyerReportedProblemAt, buyerProblemDetails: rows[0].buyerProblemDetails });
  } catch {
    console.error("[Harbor order access] Buyer problem report failed");
    return json({ ok: false, error: "Unable to record the problem. Please contact Harbor support." }, 500);
  }
}
