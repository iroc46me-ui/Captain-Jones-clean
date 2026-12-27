import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { ensureUser } from "../../../lib/ensure-user";
import {
  QUOTED_SHIPPING, MAX_SHIPPING_PAYMENT_CENTS, SHIPPING_QUOTE_HOURS,
  validInquiryId, validQuoteId, validShippingZip, parseShippingCents,
} from "../../../lib/harbor-shipping-quotes";

export const dynamic = "force-dynamic";

function reply(value: Record<string, unknown>, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  try {
    if (!process.env.DATABASE_URL) return reply({ error: "Shipping quotes unavailable." }, 503);
    const user = await ensureUser();
    const params = new URL(request.url).searchParams;
    const quoteId = params.get("quoteId");
    const sql = neon(process.env.DATABASE_URL);
    if (quoteId !== null) {
      if (!validQuoteId(quoteId)) return reply({ error: "Invalid quote." }, 400);
      const rows = await sql`
        SELECT q."id", q."itemCents", q."shippingCents", q."destinationZip", l."slug", l."title", l."category", l."shipping", s."name" AS "seller"
        FROM "ShippingQuote" q JOIN "Inquiry" i ON i."id" = q."inquiryId"
        JOIN "Listing" l ON l."id" = i."listingId" AND l."sellerId" = i."sellerId"
        JOIN "Seller" s ON s."id" = i."sellerId"
        WHERE q."id" = ${quoteId} AND i."buyerUserId" = ${user.id} AND i."buyerUserId" IS DISTINCT FROM s."userId"
          AND i."status" = 'OPEN' AND l."status" = 'ACTIVE' AND l."shipping" = ${QUOTED_SHIPPING}
          AND l."category" IS DISTINCT FROM 'Local Pickup' AND q."supersededAt" IS NULL AND q."acceptedAt" IS NOT NULL
          AND q."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND q."listingRevision" = l."shippingRevision" AND q."itemCents" = l."priceCents"
          AND l."reservationId" IS NULL AND l."stripeCheckoutSessionId" IS NULL AND l."reservedUntil" IS NULL AND l."reservedShippingQuoteId" IS NULL
        LIMIT 1
      `;
      return rows.length === 1 ? reply({ quote: rows[0] }) : reply({ error: "Accepted shipping quote is unavailable." }, 404);
    }
    const inquiryId = params.get("inquiryId");
    if (!validInquiryId(inquiryId)) return reply({ error: "Invalid conversation." }, 400);
    const rows = await sql`
      SELECT l."slug" AS "listingSlug", l."priceCents" AS "listingPriceCents",
        (CASE WHEN s."userId" = ${user.id} THEN 'SELLER' ELSE 'BUYER' END) AS "role",
        COALESCE(i."status" = 'OPEN' AND i."buyerUserId" IS NOT NULL AND
          i."buyerUserId" IS DISTINCT FROM s."userId" AND l."status" = 'ACTIVE'
          AND l."shipping" = ${QUOTED_SHIPPING} AND l."category" IS DISTINCT FROM 'Local Pickup', false) AS "eligible",
        (l."reservationId" IS NOT NULL OR l."reservedUntil" IS NOT NULL OR l."stripeCheckoutSessionId" IS NOT NULL OR l."reservedShippingQuoteId" IS NOT NULL) AS "reserved",
        CASE WHEN q."id" IS NULL THEN NULL ELSE jsonb_build_object(
          'id', q."id", 'itemCents', q."itemCents", 'shippingCents', q."shippingCents",
          'destinationZip', q."destinationZip",
          'expiresAt', to_char(q."expiresAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'state', CASE WHEN q."listingRevision" <> l."shippingRevision" OR q."itemCents" <> l."priceCents" OR
            l."status" <> 'ACTIVE' OR l."shipping" IS DISTINCT FROM ${QUOTED_SHIPPING} OR l."category" = 'Local Pickup' OR i."status" <> 'OPEN' THEN 'STALE'
            WHEN q."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') THEN 'EXPIRED'
            WHEN q."acceptedAt" IS NOT NULL THEN 'ACCEPTED' ELSE 'OFFERED' END
        ) END AS "quote"
      FROM "Inquiry" i JOIN "Listing" l ON l."id" = i."listingId" AND l."sellerId" = i."sellerId"
      JOIN "Seller" s ON s."id" = i."sellerId"
      LEFT JOIN "ShippingQuote" q ON q."inquiryId" = i."id" AND q."supersededAt" IS NULL
      WHERE i."id" = ${inquiryId} AND (i."buyerUserId" = ${user.id} OR s."userId" = ${user.id})
      LIMIT 1
    `;
    if (rows.length !== 1) return reply({ error: "Conversation unavailable." }, 404);
    return reply({ shipping: rows[0] });
  } catch (error) {
    return reply({ error: "Shipping quotes unavailable." }, error instanceof Error && error.message === "Unauthorized." ? 401 : 503);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reply({ error: "Invalid request origin." }, 403);
  }
  try {
    if (!process.env.DATABASE_URL) return reply({ error: "Shipping quotes unavailable." }, 503);
    let body;
    try { body = await request.json(); } catch { return reply({ error: "Invalid shipping quote request." }, 400); }
    if (!body || !validInquiryId(body.inquiryId) || (body.action !== "offer" && body.action !== "accept")) {
      return reply({ error: "Invalid shipping quote request." }, 400);
    }
    const user = await ensureUser();
    const sql = neon(process.env.DATABASE_URL);
    const inquiryId = body.inquiryId;
    if (body.action === "offer") {
      const cents = parseShippingCents(body.amount);
      const zip = body.destinationZip;
      if (cents === null || !validShippingZip(zip)) return reply({ error: "Enter a valid USD amount and five-digit US destination ZIP." }, 400);
      // Listing lock serializes offers with a reservation and listing changes.
      // The partial index additionally rejects concurrent current-quote insertion.
      const rows = await sql`
        WITH eligible AS (
          SELECT i."id", l."priceCents", l."shippingRevision"
          FROM "Inquiry" i JOIN "Listing" l ON l."id" = i."listingId" AND l."sellerId" = i."sellerId"
          JOIN "Seller" s ON s."id" = i."sellerId"
          WHERE i."id" = ${inquiryId} AND s."userId" = ${user.id}
          AND i."buyerUserId" IS NOT NULL AND i."buyerUserId" IS DISTINCT FROM s."userId"
          AND i."status" = 'OPEN' AND l."status" = 'ACTIVE'
          AND l."shipping" = ${QUOTED_SHIPPING} AND l."category" IS DISTINCT FROM 'Local Pickup'
          AND l."reservationId" IS NULL AND l."reservedUntil" IS NULL AND l."stripeCheckoutSessionId" IS NULL AND l."reservedShippingQuoteId" IS NULL
          AND l."priceCents" > 0 AND l."priceCents"::bigint + ${cents}::bigint <= ${MAX_SHIPPING_PAYMENT_CENTS}
          FOR UPDATE OF l, i
        ), superseded AS (
          UPDATE "ShippingQuote" q SET "supersededAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
          FROM eligible e WHERE q."inquiryId" = e."id" AND q."supersededAt" IS NULL
          AND (q."acceptedAt" IS NULL OR q."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
            OR q."listingRevision" <> e."shippingRevision" OR q."itemCents" <> e."priceCents")
          RETURNING q."inquiryId"
        ), offered AS (
          INSERT INTO "ShippingQuote" ("id", "inquiryId", "listingRevision", "itemCents", "shippingCents", "destinationZip", "expiresAt")
          SELECT ${randomUUID()}, e."id", e."shippingRevision", e."priceCents", ${cents}, ${zip},
            (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + (${SHIPPING_QUOTE_HOURS} * INTERVAL '1 hour')
          FROM eligible e
          WHERE EXISTS (SELECT 1 FROM superseded a WHERE a."inquiryId" = e."id")
            OR NOT EXISTS (SELECT 1 FROM "ShippingQuote" q WHERE q."inquiryId" = e."id" AND q."supersededAt" IS NULL)
          RETURNING *
        ), notice AS (
          INSERT INTO "InquiryMessage" ("id", "inquiryId", "senderType", "body", "flagged", "createdAt")
          SELECT gen_random_uuid()::text, o."inquiryId", 'SELLER', concat('Shipping quote: item $', to_char(o."itemCents" / 100.0, 'FM9999990.00'), ', shipping $', to_char(o."shippingCents" / 100.0, 'FM9999990.00'), ', destination ZIP ', o."destinationZip", '. Review and accept the quote here; no off-site payment.'), false, NOW()
          FROM offered o RETURNING "inquiryId"
        ), touched AS (
          UPDATE "Inquiry" i SET "updatedAt" = NOW() FROM notice n WHERE i."id" = n."inquiryId" RETURNING i."id"
        )
        SELECT o."id" FROM offered o JOIN touched t ON t."id" = o."inquiryId"
      `;
      return rows.length === 1 ? reply({ ok: true, quoteId: rows[0].id }, 201) :
        reply({ error: "Quote unavailable, listing changed, already accepted, or checkout reserved." }, 409);
    }
    if (!validQuoteId(body.quoteId)) return reply({ error: "Invalid quote." }, 400);
    const rows = await sql`
      WITH eligible AS (
        SELECT i."id", l."priceCents", l."shippingRevision"
        FROM "Inquiry" i JOIN "Listing" l ON l."id" = i."listingId" AND l."sellerId" = i."sellerId"
        JOIN "Seller" s ON s."id" = i."sellerId"
        WHERE i."id" = ${inquiryId} AND i."buyerUserId" = ${user.id}
        AND i."buyerUserId" IS DISTINCT FROM s."userId" AND i."status" = 'OPEN'
        AND l."status" = 'ACTIVE' AND l."shipping" = ${QUOTED_SHIPPING} AND l."category" IS DISTINCT FROM 'Local Pickup'
        AND l."reservationId" IS NULL AND l."reservedUntil" IS NULL AND l."stripeCheckoutSessionId" IS NULL AND l."reservedShippingQuoteId" IS NULL
        FOR UPDATE OF l, i
      ), accepted AS (
        UPDATE "ShippingQuote" q SET "acceptedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
        FROM eligible e WHERE q."inquiryId" = e."id" AND q."id" = ${body.quoteId}
        AND q."supersededAt" IS NULL AND q."acceptedAt" IS NULL
        AND q."listingRevision" = e."shippingRevision" AND q."itemCents" = e."priceCents"
        AND q."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
        RETURNING q."id", q."inquiryId", q."itemCents", q."shippingCents", q."destinationZip"
      ), notice AS (
        INSERT INTO "InquiryMessage" ("id", "inquiryId", "senderType", "body", "flagged", "createdAt")
        SELECT gen_random_uuid()::text, a."inquiryId", 'BUYER', concat('Buyer accepted item $', to_char(a."itemCents" / 100.0, 'FM9999990.00'), ' and shipping $', to_char(a."shippingCents" / 100.0, 'FM9999990.00'), ' to ZIP ', a."destinationZip", '. Acceptance is not payment.'), false, NOW()
        FROM accepted a RETURNING "inquiryId"
      ), touched AS (
        UPDATE "Inquiry" i SET "updatedAt" = NOW() FROM notice n WHERE i."id" = n."inquiryId" RETURNING i."id"
      )
      SELECT a."id" FROM accepted a JOIN touched t ON t."id" = a."inquiryId"
    `;
    return rows.length === 1 ? reply({ ok: true, quoteId: rows[0].id }) :
      reply({ error: "Quote expired, changed, unavailable or already accepted. Refresh the conversation." }, 409);
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized.") return reply({ error: "Sign in to use Harbor shipping quotes." }, 401);
    if (error && typeof error === "object" && "code" in error && ["23505", "40001", "40P01"].includes(String(error.code))) {
      return reply({ error: "The quote changed while you were working. Refresh the conversation." }, 409);
    }
    return reply({ error: "Shipping quote could not be saved." }, 503);
  }
}
