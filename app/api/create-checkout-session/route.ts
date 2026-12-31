import { NextResponse } from "next/server";
import Stripe from "stripe";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import { randomUUID } from "node:crypto";
import { createGuestCheckoutCredential } from "../../../lib/guest-checkout";
import { guestOrderCookieName, GUEST_ORDER_COOKIE_AGE_SECONDS } from "../../../lib/harbor-order-access";

import { INCLUDED_SHIPPING, supportedShipping, shippingBlockReason } from "../../../lib/harbor-shipping";
import { QUOTED_SHIPPING, validQuoteId, validShippingZip, MAX_SHIPPING_PAYMENT_CENTS } from "../../../lib/harbor-shipping-quotes";
import { getHarborFeePercent, getHarborSaleBreakdown } from "../../../lib/harbor-fees";
const RESERVATION_MINUTES = 35;

export async function POST(request: Request) {
  let reservationContext: {
    databaseUrl: string;
    listingId: string;
    reservationId: string;
  } | null = null;
  let stripeSessionCreationAttempted = false;
  let createdStripeSessionId: string | null = null;
  let createdStripeAccountId: string | null = null;


  try {
    // PUBLIC PREVIEW SAFETY LOCK
    // Remove only when live marketplace payments are ready.
    if (process.env.PAYMENT_MAINTENANCE_MODE === "true") {
      return NextResponse.json(
        {
          ok: false,
          code: "PAYMENT_MAINTENANCE",
          error:
            "Marketplace purchases are temporarily paused for maintenance. " +
            "Please check back shortly.",
        },
        { status: 503 }
      );
    }

    if (process.env.ENABLE_MARKETPLACE_PAYMENTS !== "true") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "The Harbor is currently open for preview. " +
            "Purchases will become available soon.",
          code: "HARBOR_PREVIEW_MODE",
        },
        { status: 503 }
      );
    }

    const secretKey = process.env.STRIPE_SECRET_KEY;
    const databaseUrl = process.env.DATABASE_URL;

    const expectedMode =
      process.env.STRIPE_EXPECTED_MODE ?? "test";

    if (
      !secretKey ||
      (expectedMode !== "test" && expectedMode !== "live") ||
      !(
        secretKey.startsWith(`sk_${expectedMode}_`) ||
        secretKey.startsWith(`rk_${expectedMode}_`)
      )
    ) {
      console.error(
        "[Payment Integrity Guard] Checkout credential configuration rejected"
      );

      return NextResponse.json(
        {
          ok: false,
          code: "PAYMENT_SERVICE_UNAVAILABLE",
          error:
            "Purchases are temporarily unavailable. Please try again later.",
        },
        { status: 503 }
      );
    }

    // Live marketplace payments must remain disabled until the accountable
    // tax calculation, records and remittance workflow has been verified.
    if (expectedMode === "live") {
      return NextResponse.json({
        ok: false, code: "TAX_CONFIGURATION_PENDING",
        error: "Live purchases are not yet available.",
      }, { status: 503 });
    }

    if (!databaseUrl) {
      return NextResponse.json(
        {
          ok: false,
          error: "DATABASE_URL is missing.",
        },
        { status: 500 }
      );
    }

    const { userId: clerkUserId } = await auth();
    const isGuestCheckout = !clerkUserId;
    

    

    const body = await request.json();

    const quoteId = body.quoteId ?? null;
    if (quoteId !== null && (!validQuoteId(quoteId) || isGuestCheckout)) {
      return NextResponse.json({ ok: false, error: "An accepted shipping quote requires the signed-in buyer." }, { status: isGuestCheckout ? 401 : 400 });
    }

    const slug =
      typeof body.slug === "string"
        ? body.slug.trim()
        : "";

    if (!slug) {
      return NextResponse.json(
        {
          ok: false,
          error: "Listing slug is required.",
        },
        { status: 400 }
      );
    }

    const sql = neon(databaseUrl);

    const buyerRows = clerkUserId ? await sql`
      SELECT
        "id",
        "email",
        "name"
      FROM "User"
      WHERE "clerkUserId" = ${clerkUserId}
      LIMIT 1
    ` : [];

    if (!isGuestCheckout && buyerRows.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Your marketplace account could not be found.",
        },
        { status: 404 }
      );
    }

    const buyerUserId = isGuestCheckout
  ? null
  : String(buyerRows[0].id);

    const reservationId = randomUUID();
    const guestCredential = isGuestCheckout
  ? createGuestCheckoutCredential()
  : null;

    // Atomically reserve the treasure.
    // Only one request can successfully claim an available listing.
    const reservationRows = await sql`
      UPDATE "Listing" l
      SET
        "reservedByUserId" = ${buyerUserId},
        "guestCheckoutTokenHash" = ${guestCredential?.tokenHash ?? null},
        "reservedUntil" =
          NOW() + (${RESERVATION_MINUTES} * INTERVAL '1 minute'),
        "reservationId" = ${reservationId},
        "reservedShippingQuoteId" = ${quoteId},
        "stripeCheckoutSessionId" = NULL, "stripeCheckoutAccountId" = NULL,
        "updatedAt" = NOW()
      WHERE
        "slug" = ${slug}
        AND "status" = 'ACTIVE'
        AND (
          (l."shipping" = ${INCLUDED_SHIPPING} AND ${quoteId}::text IS NULL)
          OR (l."shipping" = ${QUOTED_SHIPPING} AND ${buyerUserId}::text IS NOT NULL AND EXISTS (
            SELECT 1 FROM "ShippingQuote" q JOIN "Inquiry" i ON i."id" = q."inquiryId"
            JOIN "Seller" s ON s."id" = i."sellerId"
            WHERE q."id" = ${quoteId} AND i."listingId" = l."id" AND i."sellerId" = l."sellerId"
              AND i."buyerUserId" = ${buyerUserId} AND i."buyerUserId" IS DISTINCT FROM s."userId"
              AND i."status" = 'OPEN' AND q."acceptedAt" IS NOT NULL AND q."supersededAt" IS NULL
              AND q."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
              AND q."listingRevision" = l."shippingRevision" AND q."itemCents" = l."priceCents"
          ))
        )
        AND "category" IS DISTINCT FROM 'Local Pickup'
        AND "reservationId" IS NULL AND "stripeCheckoutSessionId" IS NULL AND "reservedShippingQuoteId" IS NULL
        AND (
          "reservedUntil" IS NULL
          
        )
      RETURNING
        "id",
        "slug",
        "title",
        "priceCents",
        "status",
        "sellerId", "shipping", "category", "shippingRevision", "reservedShippingQuoteId"
    `;

    if (reservationRows.length === 0) {
      const listingRows = await sql`
        SELECT
          "id",
          "status",
          "reservedUntil",
          "reservationId",
          "stripeCheckoutSessionId", "stripeCheckoutAccountId", "shipping", "category"
        FROM "Listing"
        WHERE "slug" = ${slug}
        LIMIT 1
      `;

      if (listingRows.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            error: "Listing not found.",
          },
          { status: 404 }
        );
      }
      const existingReservation = listingRows[0];

      const reservationExpired =
        existingReservation.reservedUntil !== null &&
        new Date(
          String(existingReservation.reservedUntil)
        ).getTime() <= Date.now();

      const existingReservationId =
        existingReservation.reservationId
          ? String(existingReservation.reservationId)
          : null;

      const existingStripeSessionId =
        existingReservation.stripeCheckoutSessionId
          ? String(existingReservation.stripeCheckoutSessionId)
          : null;
      if (listingRows[0].status !== "ACTIVE") {
        return NextResponse.json(
          {
            ok: false,
            error:
              "This treasure is no longer available for purchase.",
          },
          { status: 400 }
        );
      }
      if (!supportedShipping(existingReservation.shipping, existingReservation.category) && !(quoteId && existingReservation.shipping === QUOTED_SHIPPING && existingReservation.category !== "Local Pickup")) {
        return NextResponse.json({ ok: false, code: "FULFILLMENT_UNAVAILABLE", error: shippingBlockReason(existingReservation.shipping, existingReservation.category) }, { status: 409 });
      }
            if (
        reservationExpired &&
        existingReservationId &&
        existingStripeSessionId
      ) {
        const stripe = new Stripe(secretKey);

        try {
          let oldSession =
            await stripe.checkout.sessions.retrieve(
              existingStripeSessionId, {}, existingReservation.stripeCheckoutAccountId ? { stripeAccount: String(existingReservation.stripeCheckoutAccountId) } : {}
            );

          if (oldSession.status === "open") {
            try {
              oldSession =
                await stripe.checkout.sessions.expire(
                  existingStripeSessionId, {}, existingReservation.stripeCheckoutAccountId ? { stripeAccount: String(existingReservation.stripeCheckoutAccountId) } : {}
                );
            } catch {
              oldSession =
                await stripe.checkout.sessions.retrieve(
                  existingStripeSessionId, {}, existingReservation.stripeCheckoutAccountId ? { stripeAccount: String(existingReservation.stripeCheckoutAccountId) } : {}
                );
            }
          }

          if (
            oldSession.status === "expired" &&
            oldSession.payment_status !== "paid"
          ) {
            const released = await sql`
              UPDATE "Listing"
              SET
                "reservedByUserId" = NULL,
                "guestCheckoutTokenHash" = NULL,
                "reservedUntil" = NULL,
                "reservationId" = NULL,
                "reservedShippingQuoteId" = NULL,
                "stripeCheckoutSessionId" = NULL, "stripeCheckoutAccountId" = NULL,
                "updatedAt" = NOW()
              WHERE
                "id" = ${String(existingReservation.id)}
                AND "status" = 'ACTIVE'
                AND "reservationId" = ${existingReservationId}
                AND "stripeCheckoutSessionId" = ${existingStripeSessionId}
                AND "reservedUntil" <= NOW()
              RETURNING "id"
            `;

            if (released.length === 1) {
              return NextResponse.json(
                {
                  ok: false,
                  error:
                    "The previous checkout has expired. Please try purchasing this treasure again.",
                  code: "TREASURE_RESERVATION_RELEASED",
                },
                { status: 409 }
              );
            }
          }
        } catch (recoveryError) {
          console.error(
            "Unable to safely recover expired checkout:",
            recoveryError
          );
        }
      }
      if (quoteId && !existingReservationId) return NextResponse.json({ ok: false, code: "SHIPPING_QUOTE_UNAVAILABLE", error: "Your accepted shipping quote is expired, changed or unavailable." }, { status: 409 });
      return NextResponse.json(
        {
          ok: false,
          error:
            "Another buyer is currently checking out with this treasure. Please try again shortly.",
          code: "TREASURE_RESERVED",
        },
        { status: 409 }
      );
    }

    const listing = reservationRows[0];

    const listingId = String(listing.id);
    const listingSlug = String(listing.slug);
    const listingTitle = String(listing.title);
    const sellerId = String(listing.sellerId);
    const priceInCents = Number(listing.priceCents);

    reservationContext = {
      databaseUrl,
      listingId,
      reservationId,
    };

    let shippingCents = 0;
    if (quoteId) {
      if (listing.shipping !== QUOTED_SHIPPING || listing.category === "Local Pickup" || listing.reservedShippingQuoteId !== quoteId) throw new Error("Quote reservation mismatch.");
      // A fresh snapshot after acquiring the listing lock rejects a quote that
      // was superseded concurrently with the original reservation statement.
      const quotes = await sql`
        SELECT q."shippingCents", q."destinationZip"
        FROM "ShippingQuote" q JOIN "Inquiry" i ON i."id" = q."inquiryId"
        WHERE q."id" = ${quoteId} AND i."listingId" = ${listingId} AND i."sellerId" = ${sellerId}
          AND i."buyerUserId" = ${buyerUserId} AND i."status" = 'OPEN'
          AND q."supersededAt" IS NULL AND q."acceptedAt" IS NOT NULL
          AND q."listingRevision" = ${listing.shippingRevision} AND q."itemCents" = ${priceInCents}
      `;
      if (quotes.length !== 1 || !validShippingZip(quotes[0].destinationZip)) throw new Error("Accepted shipping quote changed.");
      shippingCents = Number(quotes[0].shippingCents);
      if (!Number.isSafeInteger(shippingCents) || shippingCents < 0 || priceInCents + shippingCents > MAX_SHIPPING_PAYMENT_CENTS) throw new Error("Invalid agreed shipping charge.");
    } else if (!supportedShipping(listing.shipping, listing.category) || listing.reservedShippingQuoteId != null) {
      throw new Error("Listing requires a supported shipping arrangement.");
    }

    const sellerRows = await sql`
      SELECT
        "id",
        "name",
        "stripeAccountId",
        "foundingCrewJoinedAt",
        "foundingFeeStartsAt",
        "foundingFeeEndsAt"
      FROM "Seller"
      WHERE "id" = ${sellerId}
      LIMIT 1
    `;

    if (sellerRows.length === 0) {
      throw new Error("Seller could not be found.");
    }

    const seller = sellerRows[0];
    const sellerName = String(seller.name);

    const sellerStripeAccountId =
      seller.stripeAccountId
        ? String(seller.stripeAccountId)
        : "";

    if (
      !Number.isInteger(priceInCents) ||
      priceInCents <= 0
    ) {
      throw new Error(
        "Listing has an invalid purchase price."
      );
    }

    if (!sellerStripeAccountId) {
      throw new Error(
        "Seller is not connected to Stripe."
      );
    }

    const feePercent = getHarborFeePercent({
      foundingCrewJoinedAt: sellerRows[0].foundingCrewJoinedAt,
      foundingFeeStartsAt: sellerRows[0].foundingFeeStartsAt,
      foundingFeeEndsAt: sellerRows[0].foundingFeeEndsAt,
    });

    // Test checkout includes any accepted shipping charge. A live tax
    // amount must come from the verified tax engine, never from the request.
    const breakdown = getHarborSaleBreakdown(priceInCents, shippingCents, 0, feePercent);
    const harborFeeInCents = breakdown.harborFeeCents;
    const sellerAmountInCents = breakdown.sellerProceedsCents;

    const stripe = new Stripe(secretKey);

    const transferGroup =
      `DJ-${listingId}-${Date.now()}`;

    const origin = process.env.MARKETPLACE_SITE_URL?.replace(/\/$/, "");

if (!origin || !/^https?:\/\/[^/]+$/i.test(origin)) {
  throw new Error("MARKETPLACE_SITE_URL is missing or invalid.");
}

    // A host-only guest receipt cookie cannot follow a redirect to a different host.
    // Fail before creating a payable session rather than strand the guest.
    if (guestCredential && new URL(request.url).origin !== new URL(origin).origin) {
      throw new Error("Guest checkout must return to the same marketplace origin.");
    }

    const metadata = {
      listingId,
      listingSlug,
      checkoutType: isGuestCheckout ? "guest" : "registered",
...(buyerUserId ? { buyerUserId } : {}),
      sellerId,
      sellerName,
      sellerStripeAccountId,
      reservationId,
      feePercent: String(feePercent),
      harborFeeInCents:
        String(harborFeeInCents),
      sellerAmountInCents:
        String(sellerAmountInCents),
      transferGroup,
      shippingTerms: quoteId ? QUOTED_SHIPPING : INCLUDED_SHIPPING,
      ...(quoteId ? { shippingQuoteId: quoteId, itemAmountCents: String(priceInCents), shippingAmountCents: String(shippingCents) } : {}),
    };

        createdStripeAccountId = sellerStripeAccountId;
        stripeSessionCreationAttempted = true;

    const session =
      await stripe.checkout.sessions.create({
        mode: "payment",
        payment_method_types: ["card"],
        automatic_tax: { enabled: true },
        client_reference_id: reservationId,
        customer_creation: "always",
billing_address_collection: "required",
        shipping_address_collection: { allowed_countries: ["US"] },
        

        line_items: [
          {
            price_data: {
              currency: "usd",

              product_data: {
                name: listingTitle,
                description:
                  `Sold by ${sellerName}`,
              },

              tax_behavior: "exclusive",
              unit_amount: priceInCents,
            },

            quantity: 1,
          },
          ...(shippingCents > 0 ? [{
            price_data: { currency: "usd", product_data: { name: "Agreed shipping", tax_code: "txcd_92010001" }, tax_behavior: "exclusive" as const, unit_amount: shippingCents },
            quantity: 1,
          }] : []),
        ],

        payment_intent_data: {
          application_fee_amount: harborFeeInCents,

          metadata,
        },

        metadata,

        success_url:
          `${origin}/order-confirmed?session_id={CHECKOUT_SESSION_ID}`,

        cancel_url:
          `${origin}/checkout?item=${encodeURIComponent(listingSlug)}` +
          `&cancel_reservation=${encodeURIComponent(reservationId)}` + (quoteId ? `&quote=${encodeURIComponent(quoteId)}` : ""),

        
        expires_at:
          Math.floor(Date.now() / 1000) +
          30 * 60,
      }, {
        stripeAccount: sellerStripeAccountId,
        idempotencyKey: `djjt-checkout-${reservationId}`,
      });
      createdStripeSessionId = session.id;

    // Save the session before giving the customer a payable URL.
    const linked = await sql`
      UPDATE "Listing" SET "stripeCheckoutSessionId" = ${session.id}, "stripeCheckoutAccountId" = ${sellerStripeAccountId}
      WHERE "id" = ${listingId} AND "reservationId" = ${reservationId}
      RETURNING "id"
    `;
    if (linked.length !== 1) {
      await stripe.checkout.sessions.expire(session.id, {}, {
        stripeAccount: sellerStripeAccountId,
      });
      throw new Error("Reservation changed while preparing checkout.");
    }

    const response = NextResponse.json({
      ok: true,
      url: session.url,...(guestCredential ? { reservationId, guestSessionId: session.id } : {}),
      ...(guestCredential ? { guestCheckoutToken: guestCredential.token } : {}),
    }, { headers: { "Cache-Control": "private, no-store" } });

    if (guestCredential) {
      response.cookies.set(guestOrderCookieName(session.id), guestCredential.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" || origin.startsWith("https://"),
        sameSite: "lax",
        path: "/api/checkout-session",
        maxAge: GUEST_ORDER_COOKIE_AGE_SECONDS,
      });
    }
    return response;
    } catch (error) {
    let safeToRelease = !stripeSessionCreationAttempted;

    if (stripeSessionCreationAttempted && createdStripeSessionId && createdStripeAccountId) {
      try {
        const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

        let session = await stripe.checkout.sessions.retrieve(
          createdStripeSessionId, {}, { stripeAccount: createdStripeAccountId }
        );

        if (session.status === "open") {
          try {
            session = await stripe.checkout.sessions.expire(
              createdStripeSessionId, {}, { stripeAccount: createdStripeAccountId }
            );
          } catch {
            session = await stripe.checkout.sessions.retrieve(
              createdStripeSessionId, {}, { stripeAccount: createdStripeAccountId }
            );
          }
        }

        safeToRelease =
          session.status === "expired" &&
          session.payment_status !== "paid";
      } catch (stripeError) {
        console.error(
          "Unable to verify Stripe checkout expiration."
        );
      }
    }

    if (reservationContext && safeToRelease) {
      try {
        const releaseSql = neon(reservationContext.databaseUrl);

        await releaseSql`
          UPDATE "Listing"
          SET
            "reservedByUserId" = NULL,
            "guestCheckoutTokenHash" = NULL,
            "reservedUntil" = NULL,
            "reservationId" = NULL,
                "reservedShippingQuoteId" = NULL,
            "stripeCheckoutSessionId" = NULL, "stripeCheckoutAccountId" = NULL,
            "updatedAt" = NOW()
          WHERE
            "id" = ${reservationContext.listingId}
            AND "reservationId" = ${reservationContext.reservationId}
            AND "status" = 'ACTIVE'
        `;
      } catch (releaseError) {
        console.error(
          "Unable to release checkout reservation."
        );
      }
    }

    if (reservationContext && !safeToRelease) {
      console.error(
        "Checkout reservation retained because Stripe expiration is unconfirmed:",
        reservationContext.reservationId
      );
    }

    console.error(
      "[Payment Integrity Guard] Checkout preparation failed"
    );

    return NextResponse.json(
      {
        ok: false,
        code: "CHECKOUT_TEMPORARILY_UNAVAILABLE",
        error:
          "Unable to prepare checkout. Please try again later.",
      },
      { status: 503 }
    );
  }
}