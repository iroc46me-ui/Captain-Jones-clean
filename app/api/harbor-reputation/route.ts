import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const contentType = request.headers.get("content-type") || "";

  if (
    origin !== new URL(request.url).origin ||
    !/^application\/json(?:\s*;|$)/i.test(contentType)
  ) {
    return NextResponse.json(
      { success: false, error: "Invalid feedback request." },
      { status: 403 }
    );
  }
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Please sign in." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);

    if (
      !body ||
      typeof body.orderId !== "string" ||
      body.orderId.length < 1 ||
      body.orderId.length > 128 ||
      !["buyer", "seller"].includes(body.role) ||
      typeof body.positive !== "boolean"
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid feedback." },
        { status: 400 }
      );
    }

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { success: false, error: "Feedback temporarily unavailable." },
        { status: 503 }
      );
    }

    const sql = neon(databaseUrl);

    const rows = await sql`
      UPDATE "Order" o
      SET
        "buyerFeedback" = CASE
          WHEN ${body.role} = 'buyer'
          THEN ${body.positive}::boolean
          ELSE o."buyerFeedback"
        END,
        "buyerFeedbackAt" = CASE
          WHEN ${body.role} = 'buyer'
          THEN statement_timestamp() AT TIME ZONE 'UTC'
          ELSE o."buyerFeedbackAt"
        END,
        "sellerFeedback" = CASE
          WHEN ${body.role} = 'seller'
          THEN ${body.positive}::boolean
          ELSE o."sellerFeedback"
        END,
        "sellerFeedbackAt" = CASE
          WHEN ${body.role} = 'seller'
          THEN statement_timestamp() AT TIME ZONE 'UTC'
          ELSE o."sellerFeedbackAt"
        END
      FROM "Seller" s, "User" u
      WHERE o."id" = ${body.orderId}
        AND s."id" = o."sellerId"
        AND u."clerkUserId" = ${userId}
        AND o."buyerUserId" IS NOT NULL
        AND s."userId" IS NOT NULL
        AND o."buyerUserId" <> s."userId"
        AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_live_'
        AND o."deliveryVerifiedAt" IS NOT NULL
        AND o."inspectionEndsAt" =
            o."deliveryVerifiedAt" + interval '72 hours'
        AND o."inspectionEndsAt" <=
            (statement_timestamp() AT TIME ZONE 'UTC')
        AND o."inspectionEndsAt" + interval '30 days' >
            (statement_timestamp() AT TIME ZONE 'UTC')
        AND (
          (
            ${body.role} = 'buyer'
            AND o."buyerUserId" = u."id"
            AND o."buyerFeedback" IS NULL
          )
          OR
          (
            ${body.role} = 'seller'
            AND s."userId" = u."id"
            AND o."sellerFeedback" IS NULL
          )
        )
      RETURNING o."id"
    `;

    if (rows.length !== 1) {
      return NextResponse.json(
        {
          success: false,
          error: "Feedback is unavailable or already submitted."
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true });

  } catch (error) {
    console.error("Harbor reputation submission failed:", error);

    return NextResponse.json(
      { success: false, error: "Unable to save feedback." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };

  try {
    const url = new URL(request.url);
    const sellerId = url.searchParams.get("sellerId");
    const buyerOrderId = url.searchParams.get("buyerOrderId");

    if (
      (sellerId !== null && buyerOrderId !== null) ||
      (sellerId === null && buyerOrderId === null) ||
      (sellerId !== null &&
        (!sellerId.trim() || sellerId.length > 128)) ||
      (buyerOrderId !== null &&
        (!buyerOrderId.trim() || buyerOrderId.length > 128))
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid reputation request." },
        { status: 400, headers }
      );
    }

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { success: false, error: "Reputation unavailable." },
        { status: 503, headers }
      );
    }

    const sql = neon(databaseUrl);
    let rows;

    if (sellerId !== null) {
      rows = await sql`
        SELECT
          COUNT(*) FILTER (
            WHERE o."buyerFeedback" IS TRUE
          )::int AS positive,
          COUNT(*) FILTER (
            WHERE o."buyerFeedback" IS FALSE
          )::int AS negative
        FROM "Order" o
        JOIN "Seller" s ON s."id" = o."sellerId"
        WHERE o."sellerId" = ${sellerId}
          AND o."buyerUserId" IS NOT NULL
          AND s."userId" IS NOT NULL
          AND o."buyerUserId" <> s."userId"
          AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_live_'
          AND o."deliveryVerifiedAt" IS NOT NULL
          AND o."inspectionEndsAt" IS NOT NULL
          AND o."buyerFeedback" IS NOT NULL
          AND (
            o."sellerFeedback" IS NOT NULL
            OR o."inspectionEndsAt" + interval '30 days'
               <= (statement_timestamp() AT TIME ZONE 'UTC')
          )
      `;
    } else {
      const { userId } = await auth();

      if (!userId) {
        return NextResponse.json(
          { success: false, error: "Please sign in." },
          { status: 401, headers }
        );
      }

      const participant = await sql`
        SELECT target."buyerUserId"
        FROM "Order" target
        JOIN "Seller" s ON s."id" = target."sellerId"
        JOIN "User" u ON u."id" = s."userId"
        WHERE target."id" = ${buyerOrderId}
          AND u."clerkUserId" = ${userId}
          AND target."buyerUserId" IS NOT NULL
        LIMIT 1
      `;

      if (participant.length !== 1) {
        return NextResponse.json(
          { success: false, error: "Reputation unavailable." },
          { status: 404, headers }
        );
      }

      rows = await sql`
        SELECT
          COUNT(*) FILTER (
            WHERE o."sellerFeedback" IS TRUE
          )::int AS positive,
          COUNT(*) FILTER (
            WHERE o."sellerFeedback" IS FALSE
          )::int AS negative
        FROM "Order" o
        JOIN "Seller" s ON s."id" = o."sellerId"
        WHERE o."buyerUserId" = ${participant[0].buyerUserId}
          AND s."userId" IS NOT NULL
          AND o."buyerUserId" <> s."userId"
          AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_live_'
          AND o."deliveryVerifiedAt" IS NOT NULL
          AND o."inspectionEndsAt" IS NOT NULL
          AND o."sellerFeedback" IS NOT NULL
          AND (
            o."buyerFeedback" IS NOT NULL
            OR o."inspectionEndsAt" + interval '30 days'
               <= (statement_timestamp() AT TIME ZONE 'UTC')
          )
      `;
    }

    const positive = Number(rows[0]?.positive ?? 0);
    const negative = Number(rows[0]?.negative ?? 0);
    const total = positive + negative;

    return NextResponse.json({
      success: true,
      positive,
      negative,
      total,
      percentPositive:
        total > 0 ? Math.round(100 * positive / total) : null,
    }, { headers });

  } catch {
    console.error("Harbor reputation retrieval failed.");

    return NextResponse.json(
      { success: false, error: "Reputation unavailable." },
      { status: 500, headers }
    );
  }
}
