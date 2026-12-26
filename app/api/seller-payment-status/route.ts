import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import { getSellerById } from "../../../lib/sellers";

export const dynamic = "force-dynamic";

function temporarilyUnavailable() {
  return NextResponse.json(
    {
      ok: false,
      code: "PAYMENT_STATUS_UNAVAILABLE",
      error: "Payment verification temporarily unavailable.",
    },
    {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function GET(request: Request) {
  try {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const databaseUrl = process.env.DATABASE_URL;

    const { searchParams } = new URL(request.url);
    let sellerId = searchParams.get("sellerId");

    if (!sellerId) {
      const { userId: clerkUserId } = await auth();

      if (!clerkUserId) {
        return NextResponse.json(
          { ok: false, error: "You must be signed in." },
          { status: 401 }
        );
      }

      if (!databaseUrl) {
        return temporarilyUnavailable();
      }

      const ownerSql = neon(databaseUrl);

      const ownedSellers = await ownerSql`
        SELECT s."id"
        FROM "Seller" s
        INNER JOIN "User" u ON u."id" = s."userId"
        WHERE u."clerkUserId" = ${clerkUserId}
        LIMIT 1
      `;

      if (ownedSellers.length !== 1) {
        return NextResponse.json(
          { ok: false, error: "Seller account not found." },
          { status: 404 }
        );
      }

      sellerId = String(ownedSellers[0].id);
    }

    const sellerInfo = getSellerById(sellerId);

    if (!sellerInfo) {
      return NextResponse.json(
        { ok: false, error: "Seller not found" },
        { status: 404 }
      );
    }

    if (!databaseUrl) {
      return temporarilyUnavailable();
    }

    const sql = neon(databaseUrl);

    const rows = await sql`
      SELECT "stripeAccountId"
      FROM "Seller"
      WHERE "id" = ${sellerId}
      LIMIT 1
    `;

    const stripeAccountId =
      rows.length > 0 ? rows[0].stripeAccountId : null;

    if (!stripeAccountId) {
      return NextResponse.json({
        ok: true,
        sellerId,
        sellerName: sellerInfo.name,
        connected: false,
        readyForPayouts: false,
        transferStatus: null,
        hasCurrentRequirements: false,
      });
    }

    if (!secretKey) {
      return temporarilyUnavailable();
    }

    const url = new URL(
      `https://api.stripe.com/v2/core/accounts/${stripeAccountId}`
    );

    url.searchParams.append("include[0]", "requirements");
    url.searchParams.append(
      "include[1]",
      "configuration.recipient"
    );

    const response = await fetch(url.toString(), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Stripe-Version": "2026-02-25.preview",
      },
    });

    const data = await response.json();

    if (!response.ok) {
      console.error(
        "[Payment Integrity Guard] Seller verification failed",
        response.status
      );
      return temporarilyUnavailable();
    }

    const transferStatus =
      data.configuration?.recipient?.capabilities?.stripe_balance
        ?.stripe_transfers?.status ?? null;

    const hasCurrentRequirements =
      Array.isArray(data.requirements?.entries) &&
      data.requirements.entries.length > 0;

    const readyForPayouts =
      transferStatus === "active" && !hasCurrentRequirements;

    return NextResponse.json({
      ok: true,
      sellerId,
      sellerName: sellerInfo.name,
      connected: true,
      // Connected account identifiers remain server-side.
      readyForPayouts,
      transferStatus,
      hasCurrentRequirements,
    });
  } catch {
    console.error(
      "[Payment Integrity Guard] Seller verification unavailable"
    );
    return temporarilyUnavailable();
  }
}