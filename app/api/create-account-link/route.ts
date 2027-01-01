import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";

export async function POST(request: Request) {
  try {
    // SECURITY: Require authentication.
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json(
        { ok: false, error: "You must be signed in." },
        { status: 401 }
      );
    }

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


    if (!secretKey || !databaseUrl) {
      return NextResponse.json(
        { ok: false, error: "Server configuration is missing." },
        { status: 500 }
      );
    }

    // An accountId is optional for the onboarding refresh page.
    const body = await request.json();
    const requestedAccountId = body?.accountId;

    if (
      requestedAccountId !== undefined &&
      (typeof requestedAccountId !== "string" ||
        !requestedAccountId.trim())
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid accountId." },
        { status: 400 }
      );
    }

    const sql = neon(databaseUrl);

    // Find the Stripe account owned by the signed-in seller.
    const sellerRows = await sql`
      SELECT s."stripeAccountId"
      FROM "Seller" s
      INNER JOIN "User" u
        ON u."id" = s."userId"
      WHERE u."clerkUserId" = ${clerkUserId}
      LIMIT 1
    `;

    if (
      sellerRows.length === 0 ||
      !sellerRows[0].stripeAccountId
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "No connected Stripe account found for this seller.",
        },
        { status: 404 }
      );
    }

    const ownedAccountId = String(sellerRows[0].stripeAccountId);

    // SECURITY: Never generate a link for another seller's account.
    if (
      requestedAccountId &&
      requestedAccountId !== ownedAccountId
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "You do not own this Stripe account.",
        },
        { status: 403 }
      );
    }

    const verificationUrl = new URL(
      `https://api.stripe.com/v2/core/accounts/${encodeURIComponent(ownedAccountId)}`
    );

    verificationUrl.searchParams.append("include[0]", "defaults");
    verificationUrl.searchParams.append("include[1]", "configuration.merchant");

    const verification = await fetch(verificationUrl.toString(), {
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
        { ok: false, error: "Stripe account verification unavailable." },
        { status: 409 }
      );
    }

    const current = await verification.json();

    if (
      current.id !== ownedAccountId ||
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

    const response = await fetch(
      "https://api.stripe.com/v2/core/account_links",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
          "Stripe-Version": "2026-02-25.preview",
        },
        body: JSON.stringify({
          account: ownedAccountId,
          use_case: {
            type: "account_onboarding",
            account_onboarding: {
              configurations: ["merchant"],
              refresh_url:
                "https://www.daveyjonesjunkntreasure.com/stripe-onboarding/refresh",
              return_url:
                "https://www.daveyjonesjunkntreasure.com/stripe-onboarding/return",
              collection_options: {
                fields: "eventually_due",
                future_requirements: "include",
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

    return NextResponse.json({
      ok: true,
      url: data.url,
      expiresAt: data.expires_at,
      accountId: data.account,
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