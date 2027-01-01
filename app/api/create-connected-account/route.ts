import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";
import { createHash } from "node:crypto";


export async function POST(request: Request) {
  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const databaseUrl = process.env.DATABASE_URL;
    // Seller onboarding requires explicitly enabled, matching credentials.
    const expectedMode = process.env.STRIPE_EXPECTED_MODE;
    if (
      process.env.ENABLE_STRIPE_ONBOARDING !== "true" ||
      (expectedMode !== "test" && expectedMode !== "live") ||
      !secretKey ||
      !(
        secretKey.startsWith(`sk_${expectedMode}_`) ||
        secretKey.startsWith(`rk_${expectedMode}_`)
      ) ||
      (expectedMode === "live" &&
        process.env.VERCEL_ENV !== "production")
    ) {
      return NextResponse.json(
        { ok: false, error: "Seller payment onboarding is temporarily unavailable." },
        { status: 503 }
      );
    }


    if (!secretKey) {
      return NextResponse.json(
        { ok: false, error: "STRIPE_SECRET_KEY is missing" },
        { status: 500 }
      );
    }

    if (!databaseUrl) {
      return NextResponse.json(
        { ok: false, error: "DATABASE_URL is missing" },
        { status: 500 }
      );
    }

    // SECURITY: Require authentication before checking seller information.
const { userId: clerkUserId } = await auth();

if (!clerkUserId) {
  return NextResponse.json(
    { ok: false, error: "You must be signed in." },
    { status: 401 }
  );
}

const { sellerId } = await request.json();

if (typeof sellerId !== "string" || !sellerId.trim()) {
  return NextResponse.json(
    { ok: false, error: "sellerId is required" },
    { status: 400 }
  );
}

const sql = neon(databaseUrl);


const ownerRows = await sql`
  SELECT s."id", s."name", u."email"
  FROM "Seller" s
  INNER JOIN "User" u
    ON u."id" = s."userId"
  WHERE s."id" = ${sellerId}
    AND u."clerkUserId" = ${clerkUserId}
  LIMIT 1
`;

if (ownerRows.length === 0) {
  return NextResponse.json(
    { ok: false, error: "You do not own this seller account." },
    { status: 403 }
  );
}
    const sellerInfo = ownerRows[0];

    if (
      typeof sellerInfo.email !== "string" ||
      !sellerInfo.email.trim()
    ) {
      return NextResponse.json(
        { ok: false, error: "A seller email is required." },
        { status: 400 }
      );
    }

    const existing = await sql`
      SELECT "stripeAccountId"
      FROM "Seller"
      WHERE "id" = ${sellerId}
      LIMIT 1
    `;

    if (existing.length > 0 && existing[0].stripeAccountId) {
      const accountId = String(existing[0].stripeAccountId);
      const url = new URL(
        `https://api.stripe.com/v2/core/accounts/${encodeURIComponent(accountId)}`
      );

      url.searchParams.append("include[0]", "defaults");
      url.searchParams.append("include[1]", "configuration.merchant");

      const verification = await fetch(url.toString(), {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Stripe-Version": "2026-02-25.preview",
        },
      });

      if (!verification.ok) {
        return NextResponse.json(
          { ok: false, error: "Existing Stripe account requires review." },
          { status: 409 }
        );
      }

      const current = await verification.json();

      if (
        current.id !== accountId ||
        current.dashboard !== "full" ||
        current.defaults?.responsibilities?.fees_collector !== "stripe" ||
        current.defaults?.responsibilities?.losses_collector !== "stripe" ||
        current.configuration?.merchant?.applied !== true
      ) {
        return NextResponse.json(
          { ok: false, error: "Existing Stripe account requires migration review." },
          { status: 409 }
        );
      }

      return NextResponse.json({
        ok: true,
        accountId,
        existing: true,
      });
    }

const idempotencyKey = "djjt-merchant-v1-" +
      createHash("sha256")
        .update(sellerId)
        .digest("hex");

    const response = await fetch(
      "https://api.stripe.com/v2/core/accounts",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
          "Stripe-Version": "2026-02-25.preview",
        },
        body: JSON.stringify({
          display_name: sellerInfo.name,
          contact_email: sellerInfo.email.trim(),

          defaults: {
            responsibilities: {
              fees_collector: "stripe",
              losses_collector: "stripe",
            },
          },

          dashboard: "full",

          identity: {
            country: "us",
            
          },

          configuration: {
            merchant: {
              capabilities: {
                card_payments: {
                  requested: true,
                },
              },
            },
          },
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return NextResponse.json(
        {
          ok: false,
          stripeStatus: response.status,
          error: "Stripe could not complete the onboarding request.",
        },
        { status: response.status }
      );
    }

    if (
      typeof data.id !== "string" ||
      !data.id.startsWith("acct_")
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid Stripe account response." },
        { status: 502 }
      );
    }

    const saved = await sql`
      UPDATE "Seller" AS s
      SET
        "stripeAccountId" = ${data.id},
        "updatedAt" = NOW()
      FROM "User" AS u
      WHERE s."id" = ${sellerId}
        AND s."userId" = u."id"
        AND u."clerkUserId" = ${clerkUserId}
        AND (
          s."stripeAccountId" IS NULL
          OR s."stripeAccountId" = ${data.id}
        )
      RETURNING s."id"
    `;

    if (saved.length !== 1) {
      return NextResponse.json(
        { ok: false, error: "Seller account requires reconciliation." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      ok: true,
      accountId: data.id,
      existing: false,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}