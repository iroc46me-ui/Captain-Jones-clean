import { NextResponse } from "next/server";
import Stripe from "stripe";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import { randomUUID } from "node:crypto";
import { createGuestCheckoutCredential } from "../../../lib/guest-checkout";

import { getHarborFeePercent } from "../../../lib/harbor-fees";
const RESERVATION_MINUTES = 35;

export async function POST(request: Request) {
  let reservationContext: {
    databaseUrl: string;
    listingId: string;
    reservationId: string;
  } | null = null;
  let stripeSessionCreationAttempted = false;
  let createdStripeSessionId: string | null = null;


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
      UPDATE "Listing"
      SET
        "reservedByUserId" = ${buyerUserId},
        "guestCheckoutTokenHash" = ${guestCredential?.tokenHash ?? null},
        "reservedUntil" =
          NOW() + (${RESERVATION_MINUTES} * INTERVAL '1 minute'),
        "reservationId" = ${reservationId},
        "stripeCheckoutSessionId" = NULL,
        "updatedAt" = NOW()
      WHERE
        "slug" = ${slug}
        AND "status" = 'ACTIVE'
        AND (
          "reservedUntil" IS NULL
          
        )
      RETURNING
        "id",
        "slug",
        "title",
        "priceCents",
        "status",
        "sellerId"
    `;

    if (reservationRows.length === 0) {
      const listingRows = await sql`
        SELECT
          "id",
          "status",
          "reservedUntil",
          "reservationId",
          "stripeCheckoutSessionId"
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
            if (
        reservationExpired &&
        existingReservationId &&
        existingStripeSessionId
      ) {
        const stripe = new Stripe(secretKey);

        try {
          let oldSession =
            await stripe.checkout.sessions.retrieve(
              existingStripeSessionId
            );

          if (oldSession.status === "open") {
            try {
              oldSession =
                await stripe.checkout.sessions.expire(
                  existingStripeSessionId
                );
            } catch {
              oldSession =
                await stripe.checkout.sessions.retrieve(
                  existingStripeSessionId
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
                "stripeCheckoutSessionId" = NULL,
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

    const harborFeeInCents = Math.round(
      priceInCents * (feePercent / 100)
    );

    const sellerAmountInCents =
      priceInCents - harborFeeInCents;

    const stripe = new Stripe(secretKey);

    const transferGroup =
      `DJ-${listingId}-${Date.now()}`;

    const origin = process.env.MARKETPLACE_SITE_URL?.replace(/\/$/, "");

if (!origin || !/^https?:\/\/[^/]+$/i.test(origin)) {
  throw new Error("MARKETPLACE_SITE_URL is missing or invalid.");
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
    };

        stripeSessionCreationAttempted = true;

    const session =
      await stripe.checkout.sessions.create({
        mode: "payment",
        client_reference_id: reservationId,
        customer_creation: "always",
billing_address_collection: "required",
        

        line_items: [
          {
            price_data: {
              currency: "usd",

              product_data: {
                name: listingTitle,
                description:
                  `Sold by ${sellerName}`,
              },

              unit_amount: priceInCents,
            },

            quantity: 1,
          },
        ],

        payment_intent_data: {
          transfer_group: transferGroup,

          metadata,
        },

        metadata,

        success_url:
          `${origin}/order-confirmed?session_id={CHECKOUT_SESSION_ID}`,

        cancel_url:
          `${origin}/checkout?item=${encodeURIComponent(listingSlug)}` +
          `&cancel_reservation=${encodeURIComponent(reservationId)}`,

        
        expires_at:
          Math.floor(Date.now() / 1000) +
          30 * 60,
      });
      createdStripeSessionId = session.id;

    // Save the session before giving the customer a payable URL.
    const linked = await sql`
      UPDATE "Listing" SET "stripeCheckoutSessionId" = ${session.id}
      WHERE "id" = ${listingId} AND "reservationId" = ${reservationId}
      RETURNING "id"
    `;
    if (linked.length !== 1) {
      await stripe.checkout.sessions.expire(session.id);
      throw new Error("Reservation changed while preparing checkout.");
    }

    return NextResponse.json({
      ok: true,
      url: session.url,...(guestCredential ? { reservationId } : {}),
      ...(guestCredential ? { guestCheckoutToken: guestCredential.token } : {}),
    });
    } catch (error) {
    let safeToRelease = !stripeSessionCreationAttempted;

    if (stripeSessionCreationAttempted && createdStripeSessionId) {
      try {
        const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

        let session = await stripe.checkout.sessions.retrieve(
          createdStripeSessionId
        );

        if (session.status === "open") {
          try {
            session = await stripe.checkout.sessions.expire(
              createdStripeSessionId
            );
          } catch {
            session = await stripe.checkout.sessions.retrieve(
              createdStripeSessionId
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
            "stripeCheckoutSessionId" = NULL,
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