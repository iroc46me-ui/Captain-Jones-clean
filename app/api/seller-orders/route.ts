import { QUOTED_SHIPPING } from "../../../lib/harbor-shipping-quotes";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";
import { DESTINATION_SOURCE, INCLUDED_SHIPPING, parseStoredDestination } from "../../../lib/harbor-shipping";

const privateHeaders = { "Cache-Control": "private, no-store" };

async function getCurrentSellerId(databaseUrl: string) {
  const { userId: clerkUserId } = await auth();

  if (!clerkUserId) {
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          success: false,
          error: "You must be signed in.",
        },
        { status: 401 }
      ),
    };
  }

  const sql = neon(databaseUrl);

  const sellerRows = await sql`
    SELECT
      s."id",
      s."name"
    FROM "Seller" s
    INNER JOIN "User" u
      ON u."id" = s."userId"
    WHERE u."clerkUserId" = ${clerkUserId}
    LIMIT 1
  `;

  if (sellerRows.length === 0) {
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          success: false,
          error: "Seller account was not found.",
        },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true as const,
    sellerId: String(sellerRows[0].id),
  };
}

export async function GET(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        {
          success: false,
          error: "DATABASE_URL is missing.",
        },
        { status: 500 }
      );
    }

    const sellerResult = await getCurrentSellerId(databaseUrl);

    if (!sellerResult.ok) {
      return sellerResult.response;
    }

    const sql = neon(databaseUrl);

    // Reveal only the exact paid, unheld, unshipped order to its owning seller.
    // The ordinary seller history never contains street addresses.
    const destinationFor = new URL(request.url).searchParams.get("destinationFor");
    if (destinationFor !== null) {
      if (!destinationFor.trim() || destinationFor.length > 128) return NextResponse.json({ success: false, error: "Invalid order ID." }, { status: 400, headers: privateHeaders });
      const records = await sql`
        SELECT "shippingDestination"
        FROM "Order"
        WHERE "id" = ${destinationFor} AND "sellerId" = ${sellerResult.sellerId}
          AND "paymentStatus" = 'PAID' AND "shippingStatus" = 'AWAITING_SHIPMENT'
          AND "sellerTransferStatus" IN ('PENDING', 'DIRECT_STRIPE') AND "buyerReportedProblemAt" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "PaymentRiskEvent" r WHERE r."stripePaymentIntentId" = "Order"."stripePaymentIntentId")
          AND NOT EXISTS (SELECT 1 FROM "OrderRefundAttempt" rf WHERE rf."orderId" = "Order"."id")
          AND NOT EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = "Order"."id" AND q."action" = 'DISPUTE_OBSERVED')
          AND "stripeTransferId" IS NULL AND "sellerTransferredAt" IS NULL
          AND "shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING})
          AND "shippingDestinationSource" = ${DESTINATION_SOURCE}
          AND "shippingDestination" IS NOT NULL
        LIMIT 1
      `;
      const destination = records.length === 1 ? parseStoredDestination(records[0].shippingDestination) : null;
      if (!destination) return NextResponse.json({ success: false, error: "Shipping destination unavailable. Contact Harbor support." }, { status: 404, headers: privateHeaders });
      return NextResponse.json({ success: true, destination }, { headers: privateHeaders });
    }

    const orders = await sql`
      SELECT
        o."id",
        o."amountCents",
        o."itemAmountCents",
        o."shippingAmountCents",
        o."harborFeeInCents",
        o."sellerAmountCents",
        o."paymentStatus",
        o."shippingStatus",
        (o."shippingDestination" IS NOT NULL AND o."shippingDestinationSource" IS NOT DISTINCT FROM ${DESTINATION_SOURCE} AND COALESCE(o."shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING}), false)) AS "destinationAvailable",
        o."shippingCarrier",
        o."trackingNumber",
        o."shippedAt",
o."deliveredAt",
        o."deliveryVerifiedAt",
o."inspectionEndsAt",
        o."sellerFeedback" AS "submittedFeedback",
        (
          o."buyerUserId" IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM "Seller" feedback_seller
            WHERE feedback_seller."id" = o."sellerId"
              AND feedback_seller."userId" IS NOT NULL
              AND feedback_seller."userId" <> o."buyerUserId"
          )
          AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_live_'
          AND o."deliveryVerifiedAt" IS NOT NULL
          AND o."inspectionEndsAt" = CASE
                WHEN o."stripeCheckoutAccountId" IS NOT NULL
                THEN o."deliveryVerifiedAt"
                ELSE o."deliveryVerifiedAt" + interval '72 hours'
              END
          AND o."inspectionEndsAt" <=
              (statement_timestamp() AT TIME ZONE 'UTC')
          AND o."inspectionEndsAt" + interval '30 days' >
              (statement_timestamp() AT TIME ZONE 'UTC')
          AND o."sellerFeedback" IS NULL
        ) AS "feedbackEligible",
o."buyerReportedProblemAt",
o."sellerTransferStatus",
        (EXISTS (SELECT 1 FROM "PaymentRiskEvent" r WHERE r."stripePaymentIntentId" = o."stripePaymentIntentId")
          OR EXISTS (SELECT 1 FROM "OrderRefundAttempt" rf WHERE rf."orderId" = o."id")
          OR EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = o."id" AND q."action" = 'DISPUTE_OBSERVED')) AS "paymentReviewRequired",
o."stripeTransferId",
o."sellerTransferredAt",
o."createdAt",
        l."id" AS "listingId",
        l."slug" AS "listingSlug",
        l."title" AS "listingTitle"
      FROM "Order" o
      INNER JOIN "Listing" l
        ON l."id" = o."listingId"
      WHERE o."sellerId" = ${sellerResult.sellerId}
      ORDER BY o."createdAt" DESC
    `;

    return NextResponse.json({
      success: true,
      orders,
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Seller orders API error");

    return NextResponse.json(
      {
        success: false,
        error: "Seller orders could not be loaded.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        {
          success: false,
          error: "DATABASE_URL is missing.",
        },
        { status: 500 }
      );
    }

    const sellerResult = await getCurrentSellerId(databaseUrl);

    if (!sellerResult.ok) {
      return sellerResult.response;
    }

    if (request.headers.get("origin") !== new URL(request.url).origin ||
        !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
      return NextResponse.json({ success: false, error: "Invalid shipment request." }, { status: 403, headers: privateHeaders });
    }
    const body = await request.json();

    const orderId =
      typeof body.orderId === "string"
        ? body.orderId.trim()
        : "";

    const shippingCarrier =
      typeof body.shippingCarrier === "string"
        ? body.shippingCarrier.trim()
        : "";

    const trackingNumber =
      typeof body.trackingNumber === "string"
        ? body.trackingNumber.trim()
        : "";

    if (!orderId) {
      return NextResponse.json(
        {
          success: false,
          error: "Order ID is required.",
        },
        { status: 400 }
      );
    }

    if (!shippingCarrier || shippingCarrier.length > 128 || /[\u0000-\u001f\u007f]/.test(shippingCarrier)) {
      return NextResponse.json(
        {
          success: false,
          error: "Shipping carrier is required.",
        },
        { status: 400 }
      );
    }

    if (!trackingNumber || trackingNumber.length > 256 || /[\u0000-\u001f\u007f]/.test(trackingNumber)) {
      return NextResponse.json(
        {
          success: false,
          error: "Tracking number is required.",
        },
        { status: 400 }
      );
    }

    const sql = neon(databaseUrl);

    const orderRows = await sql`
      SELECT
        "id",
        "sellerId",
        "shippingStatus",
        "inspectionEndsAt",
    "buyerReportedProblemAt",
    "sellerTransferStatus"
      FROM "Order"
      WHERE "id" = ${orderId} AND "sellerId" = ${sellerResult.sellerId}
      LIMIT 1
    `;

    if (orderRows.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Order was not found.",
        },
        { status: 404 }
      );
    }

    const order = orderRows[0];

    if (String(order.sellerId) !== sellerResult.sellerId) {
      return NextResponse.json(
        {
          success: false,
          error: "You do not own this order.",
        },
        { status: 403 }
      );
    }

    if (String(order.shippingStatus) === "SHIPPED") {
      return NextResponse.json(
        {
          success: false,
          error: "This order has already been marked shipped.",
        },
        { status: 400 }
      );
    }

    const updatedRows = await sql`
      UPDATE "Order"
      SET
        "shippingCarrier" = ${shippingCarrier},
        "trackingNumber" = ${trackingNumber},
        "shippingStatus" = 'SHIPPED',
        "shippedAt" = NOW(),
        "updatedAt" = NOW()
      WHERE "id" = ${orderId}
        AND "sellerId" = ${sellerResult.sellerId}
        AND "shippingStatus" = 'AWAITING_SHIPMENT'
        AND "paymentStatus" = 'PAID'
        AND "sellerTransferStatus" IN ('PENDING', 'DIRECT_STRIPE') AND "buyerReportedProblemAt" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "PaymentRiskEvent" r WHERE r."stripePaymentIntentId" = "Order"."stripePaymentIntentId")
          AND NOT EXISTS (SELECT 1 FROM "OrderRefundAttempt" rf WHERE rf."orderId" = "Order"."id")
          AND NOT EXISTS (SELECT 1 FROM "OrderPaymentReview" q WHERE q."orderId" = "Order"."id" AND q."action" = 'DISPUTE_OBSERVED')
        AND "stripeTransferId" IS NULL AND "sellerTransferredAt" IS NULL
        AND "shippingTerms" IN (${INCLUDED_SHIPPING}, ${QUOTED_SHIPPING})
        AND "shippingDestinationSource" = ${DESTINATION_SOURCE}
        AND "shippingDestination" IS NOT NULL
      RETURNING
        "id",
        "amountCents",
        "harborFeeInCents",
        "sellerAmountCents",
        "paymentStatus",
        "shippingStatus",
        "shippingCarrier",
        "trackingNumber",
        "shippedAt",
        "createdAt"
    `;
    if (updatedRows.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Order is not eligible for shipment. Check the destination and any Harbor holds.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      order: updatedRows[0],
    });
  } catch (error) {
    console.error(
      "Seller order update API error"
    );

    return NextResponse.json(
      {
        success: false,
        error: "Order could not be updated.",
      },
      { status: 500 }
    );
  }
}