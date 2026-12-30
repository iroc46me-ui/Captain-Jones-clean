import { QUOTED_SHIPPING } from "../../../../lib/harbor-shipping-quotes";
import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import { isHarborAdmin } from "../../../../lib/seller-application";
import { INSPECTION_HOURS, parseDeliveryReview } from "../../../../lib/harbor-delivery";
import { DESTINATION_SOURCE, INCLUDED_SHIPPING, parseStoredDestination } from "../../../../lib/harbor-shipping";

const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  try {
    const { userId } = await auth();
    if (!isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) return reply({ error: "Forbidden." }, 403);
    const db = process.env.DATABASE_URL;
    if (!db) return reply({ error: "Delivery review is unavailable." }, 503);
    const orderId = new URL(request.url).searchParams.get("orderId")?.trim() || null;
    if (orderId && orderId.length > 128) return reply({ error: "Invalid order ID." }, 400);
    const sql = neon(db);
    // Include held orders so their delivery evidence can be recorded without clearing the hold.
    const orders = await sql`
      SELECT o."id", l."title" AS "listingTitle", s."name" AS "sellerName",
        o."shippingStatus", o."shippingCarrier", o."trackingNumber", o."shippedAt",
        (o."shippingDestination" IS NOT NULL AND o."shippingDestinationSource" IS NOT DISTINCT FROM ${DESTINATION_SOURCE} AND COALESCE(o."shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING}), false)) AS "destinationAvailable",
        CASE WHEN o."id" = ${orderId} AND o."shippingDestinationSource" = ${DESTINATION_SOURCE}
          AND o."shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING}) THEN o."shippingDestination" ELSE NULL END AS "shippingDestination",
        o."buyerReportedProblemAt", o."sellerTransferStatus",
        o."deliveredAt", o."deliveryVerifiedAt", o."inspectionEndsAt",
        o."deliveryVerifiedByClerkId", o."deliveryCarrierEvidence", o."deliveryDestinationEvidence"
      FROM "Order" o
      JOIN "Listing" l ON l."id" = o."listingId"
      JOIN "Seller" s ON s."id" = o."sellerId"
      WHERE (
        (${orderId}::text IS NOT NULL AND o."id" = ${orderId}
          AND o."deliveryVerifiedAt" IS NOT NULL)
        OR (
          o."paymentStatus" = 'PAID' AND o."shippingStatus" = 'SHIPPED'
          AND o."sellerTransferStatus" IN ('PENDING', 'ON_HOLD', 'DIRECT_STRIPE')
          AND o."stripeTransferId" IS NULL AND o."sellerTransferredAt" IS NULL
          AND o."shippingDestinationSource" = ${DESTINATION_SOURCE}
          AND o."shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING})
          AND o."shippingDestination" IS NOT NULL
          AND o."shippedAt" IS NOT NULL
          AND NULLIF(BTRIM(o."shippingCarrier"), '') IS NOT NULL
          AND NULLIF(BTRIM(o."trackingNumber"), '') IS NOT NULL
          AND o."deliveredAt" IS NULL AND o."deliveryVerifiedAt" IS NULL
          AND o."inspectionEndsAt" IS NULL
          AND (${orderId}::text IS NULL OR o."id" = ${orderId})
        )
        OR (
          o."paymentStatus" = 'PAID' AND o."shippingStatus" IN ('DESTINATION_REVIEW', 'AWAITING_SHIPMENT', 'SHIPPED')
          AND o."deliveryVerifiedAt" IS NULL
          AND (
            o."shippingDestination" IS NULL
            OR o."shippingDestinationSource" IS DISTINCT FROM ${DESTINATION_SOURCE}
            OR (o."shippingTerms" IS NULL OR o."shippingTerms" NOT IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING}))
          )
          AND (${orderId}::text IS NULL OR o."id" = ${orderId})
        )
      )
      ORDER BY o."shippedAt" ASC, o."id" ASC
      LIMIT 100
    `;
    // Explicit per-order lookup only; never disclose addresses in the queue.
    return reply({ ok: true, orders: orders.map(order => ({
      ...order, shippingDestination: orderId === order.id ? parseStoredDestination(order.shippingDestination) : null,
    })) });
  } catch {
    return reply({ error: "Could not load delivery review." }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const { userId } = await auth();
    if (!userId || !isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS)) return reply({ error: "Forbidden." }, 403);
    if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Invalid request origin." }, 403);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return reply({ error: "JSON request required." }, 415);
    const review = parseDeliveryReview(await request.json().catch(() => null));
    if (!review) return reply({ error: "Complete both evidence references, the UTC delivery timestamp, and both verification confirmations." }, 400);
    const db = process.env.DATABASE_URL;
    if (!db) return reply({ error: "Delivery review is unavailable." }, 503);
    const sql = neon(db);
    // One guarded write: stale tracking, concurrent/repeated review and orders
    // already transferred cannot reset the window. PostgreSQL is the clock.
    // Existing timestamps are UTC timestamp-without-time-zone fields.
    const rows = await sql`
      UPDATE "Order"
      SET "shippingStatus" = 'DELIVERED',
          "deliveredAt" = (${review.deliveredAt}::timestamptz AT TIME ZONE 'UTC'),
          "deliveryVerifiedAt" = (statement_timestamp() AT TIME ZONE 'UTC'),
          "inspectionEndsAt" = CASE
            WHEN "stripeCheckoutAccountId" IS NOT NULL
            THEN (statement_timestamp() AT TIME ZONE 'UTC')
            ELSE (statement_timestamp() AT TIME ZONE 'UTC') + make_interval(hours => ${INSPECTION_HOURS}::int)
          END,
          "deliveryVerifiedByClerkId" = ${userId},
          "deliveryCarrierEvidence" = ${review.carrierEvidence},
          "deliveryDestinationEvidence" = ${review.destinationEvidence},
          "updatedAt" = (statement_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${review.orderId}
        AND "paymentStatus" = 'PAID' AND "shippingStatus" = 'SHIPPED'
        AND "sellerTransferStatus" IN ('PENDING', 'ON_HOLD', 'DIRECT_STRIPE')
        AND "stripeTransferId" IS NULL AND "sellerTransferredAt" IS NULL
        AND "shippingDestinationSource" = ${DESTINATION_SOURCE}
        AND "shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING})
        AND "shippingDestination" IS NOT NULL
        AND "shippingCarrier" = ${review.shippingCarrier}
        AND "trackingNumber" = ${review.trackingNumber}
        AND "shippedAt" IS NOT NULL
        AND (${review.deliveredAt}::timestamptz AT TIME ZONE 'UTC') >= "shippedAt"
        AND (${review.deliveredAt}::timestamptz AT TIME ZONE 'UTC') <= (statement_timestamp() AT TIME ZONE 'UTC')
        AND "deliveredAt" IS NULL AND "deliveryVerifiedAt" IS NULL
        AND "inspectionEndsAt" IS NULL
      RETURNING "id", "deliveredAt", "deliveryVerifiedAt", "inspectionEndsAt", "sellerTransferStatus"
    `;
    if (rows.length !== 1) return reply({ error: "Delivery could not be recorded. Check the tracking and dates, then refresh. A completed review cannot be repeated." }, 409);
    return reply({ ok: true, order: rows[0] });
  } catch {
    return reply({ error: "Could not record delivery review." }, 500);
  }
}
