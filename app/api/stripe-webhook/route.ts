import { NextResponse } from "next/server";
import Stripe from "stripe";
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { QUOTED_SHIPPING, validQuoteId, validShippingZip, MAX_SHIPPING_PAYMENT_CENTS } from "../../../lib/harbor-shipping-quotes";
import { getHarborFeePercent, getHarborSaleBreakdown } from "../../../lib/harbor-fees";
import { checkoutShippingDestination, INCLUDED_SHIPPING, DESTINATION_SOURCE, DESTINATION_REVIEW } from "../../../lib/harbor-shipping";

import { riskTypes, testReviewIngestionEnabled, parseRiskEvent } from "../../../lib/harbor-payment-review";

export async function POST(request: Request) {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const databaseUrl = process.env.DATABASE_URL;

  if (!secretKey) {
    return NextResponse.json(
      { ok: false, error: "STRIPE_SECRET_KEY is missing" },
      { status: 500 }
    );
  }

  if (!webhookSecret) {
    return NextResponse.json(
      { ok: false, error: "STRIPE_WEBHOOK_SECRET is missing" },
      { status: 500 }
    );
  }

  if (!databaseUrl) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is missing" },
      { status: 500 }
    );
  }

  const stripe = new Stripe(secretKey);
  const sql = neon(databaseUrl);

  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json(
      { ok: false, error: "Stripe signature is missing" },
      { status: 400 }
    );
  }

  let event: Stripe.Event;

  try {
    const body = await request.text();

    event = stripe.webhooks.constructEvent(
      body,
      signature,
      webhookSecret
    );
  } catch (error) {
    console.error(
      "Webhook signature verification failed:",
      error
    );

    return NextResponse.json(
      { ok: false, error: "Invalid webhook signature" },
      { status: 400 }
    );
  }

  try {
    const expectedMode = process.env.STRIPE_EXPECTED_MODE ?? "test";
    if (
      (expectedMode !== "test" && expectedMode !== "live") ||
      event.livemode !== (expectedMode === "live") ||
      !(secretKey.startsWith(`sk_${expectedMode}_`) || secretKey.startsWith(`rk_${expectedMode}_`))
    ) {
      return NextResponse.json({ error: "Stripe mode mismatch." }, { status: 400 });
    }

    // Risk events are additive; never reopen a transfer based on an event's status.
    if (riskTypes.has(event.type)) {
      if (event.account) {
        const risk = await parseRiskEvent(stripe, event, true);

        const orders = await sql`
          SELECT "id" FROM "Order"
          WHERE "stripePaymentIntentId" = ${risk.paymentIntentId}
            AND "stripeCheckoutAccountId" = ${event.account}
        `;

        if (orders.length === 0) {
          const intent = await stripe.paymentIntents.retrieve(
            risk.paymentIntentId,
            {},
            { stripeAccount: event.account }
          );

          const metadata = intent.metadata || {};

          if (
            metadata.sellerStripeAccountId !== event.account ||
            !metadata.listingId ||
            !metadata.reservationId
          ) {
            return NextResponse.json({ received: true });
          }

          const reservations = await sql`
            SELECT "id" FROM "Listing"
            WHERE "id" = ${metadata.listingId}
              AND "reservationId" = ${metadata.reservationId}
              AND "stripeCheckoutAccountId" = ${event.account}
              AND "stripeCheckoutSessionId" IS NOT NULL
          `;

          if (reservations.length === 0) {
            return NextResponse.json({ received: true });
          }

          return NextResponse.json(
            { error: "Connected payment order not yet available." },
            { status: 503 }
          );
        }

        const currentCharge = await stripe.charges.retrieve(
          risk.chargeId,
          {},
          { stripeAccount: event.account }
        );

        const currentIntentId =
          typeof currentCharge.payment_intent === "string"
            ? currentCharge.payment_intent
            : currentCharge.payment_intent?.id;

        if (
          currentCharge.id !== risk.chargeId ||
          currentCharge.livemode !== event.livemode ||
          currentIntentId !== risk.paymentIntentId
        ) {
          return NextResponse.json(
            { error: "Connected charge mismatch." },
            { status: 409 }
          );
        }

        const fullyRefunded =
          currentCharge.refunded === true &&
          currentCharge.amount_refunded === currentCharge.amount;

        await sql`
          INSERT INTO "PaymentRiskEvent" (
            "eventId", "stripePaymentIntentId", "stripeChargeId",
            "eventType", "objectId", "objectStatus",
            "amountCents", "stripeCreatedAt"
          )
          SELECT
            ${risk.eventId}, ${risk.paymentIntentId}, ${risk.chargeId},
            ${risk.type}, ${risk.objectId}, ${risk.status},
            ${risk.amountCents},
            (to_timestamp(${risk.created}::double precision) AT TIME ZONE 'UTC')
          WHERE EXISTS (
            SELECT 1 FROM "Order"
            WHERE "stripePaymentIntentId" = ${risk.paymentIntentId}
              AND "stripeCheckoutAccountId" = ${event.account}
          )
          ON CONFLICT ("eventId") DO NOTHING
        `;

        if (fullyRefunded) {
          await sql`
            UPDATE "Order"
            SET "paymentStatus" = 'REFUNDED',
                "updatedAt" = NOW()
            WHERE "stripePaymentIntentId" = ${risk.paymentIntentId}
              AND "stripeCheckoutAccountId" = ${event.account}
              AND "sellerTransferStatus" = 'DIRECT_STRIPE'
              AND "amountCents" = ${currentCharge.amount}
              AND "paymentStatus" = 'PAID'
          `;
        }

        return NextResponse.json({ received: true });
      }
      if (!testReviewIngestionEnabled() || event.livemode !== false || event.account) {
        return NextResponse.json({ error: "Test payment review disabled or event scope invalid." }, { status: 503 });
      }
      const risk = await parseRiskEvent(stripe, event);
      await sql`
        WITH received AS (
          INSERT INTO "PaymentRiskEvent" ("eventId", "stripePaymentIntentId", "stripeChargeId",
            "eventType", "objectId", "objectStatus", "amountCents", "stripeCreatedAt")
          VALUES (${risk.eventId}, ${risk.paymentIntentId}, ${risk.chargeId}, ${risk.type},
            ${risk.objectId}, ${risk.status}, ${risk.amountCents}, (to_timestamp(${risk.created}::double precision) AT TIME ZONE 'UTC'))
          ON CONFLICT ("eventId") DO NOTHING RETURNING "stripePaymentIntentId"
        )
        UPDATE "Order" o SET
          "sellerTransferStatus" = CASE WHEN o."sellerTransferStatus" = 'PENDING' THEN 'ON_HOLD' ELSE o."sellerTransferStatus" END,
          "updatedAt" = NOW()
        FROM received r WHERE o."stripePaymentIntentId" = r."stripePaymentIntentId"
          AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_test_'
      `;
      return NextResponse.json({ received: true });
    }

    if (event.type === "checkout.session.expired") {
      const expired = event.data.object as Stripe.Checkout.Session;
      const reservationId = expired.metadata?.reservationId;
      if (reservationId) {
        await sql`
          UPDATE "Listing" SET
  "reservedByUserId" = NULL,
  "guestCheckoutTokenHash" = NULL,
  "reservedUntil" = NULL,
  "reservationId" = NULL,
            "reservedShippingQuoteId" = NULL,
  "stripeCheckoutSessionId" = NULL, "stripeCheckoutAccountId" = NULL,
  "updatedAt" = NOW()
          WHERE "reservationId" = ${reservationId} AND "stripeCheckoutSessionId" = ${expired.id}
          AND "stripeCheckoutAccountId" IS NOT DISTINCT FROM ${event.account ?? null}
          AND "status" = 'ACTIVE'
        `;
      }
      return NextResponse.json({ received: true });
    }

    if (event.type === "checkout.session.completed") {
      const session =
        event.data.object as Stripe.Checkout.Session;

      if (session.payment_status !== "paid") {
        return NextResponse.json({ received: true });
      }

      const metadata = session.metadata || {};
      if (event.account && metadata.sellerStripeAccountId !== event.account) {
        return NextResponse.json({ error: "Stripe seller account mismatch." }, { status: 409 });
      }

      const listingId = metadata.listingId;
      const listingSlug = metadata.listingSlug;
      const buyerUserId =
  metadata.checkoutType === "guest"
    ? null
    : metadata.buyerUserId;
      const buyerEmail =
  session.customer_details?.email ?? null;
  if (!buyerEmail) {
  console.error(
    "Paid checkout is missing buyer email:",
    session.id
  );

  return NextResponse.json(
    {
      ok: false,
      error: "Buyer email is missing from Stripe checkout.",
    },
    { status: 400 }
  );
}


const buyerName =
  session.customer_details?.name ?? null;
      const sellerId = metadata.sellerId;
      const reservationId = metadata.reservationId;
      if (
  session.client_reference_id &&
  session.client_reference_id !== reservationId
) {
  console.error("Stripe checkout reservation reference mismatch");
  return NextResponse.json(
    { ok: false, error: "Checkout reservation mismatch." },
    { status: 400 }
  );
}

      const harborFeeInCents = Number(
        metadata.harborFeeInCents
      );

      const sellerAmountInCents = Number(
        metadata.sellerAmountInCents
      );

      if (
        !listingId ||
        !listingSlug ||
        (metadata.checkoutType === "registered" && !buyerUserId) ||
(metadata.checkoutType !== "registered" && metadata.checkoutType !== "guest") ||
        !sellerId ||
        !reservationId
      ) {
        console.error(
          "Marketplace order metadata is incomplete:",
          metadata
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "Marketplace order metadata is incomplete",
          },
          { status: 400 }
        );
      }

      if (
        !Number.isInteger(harborFeeInCents) ||
        harborFeeInCents < 0 ||
        !Number.isInteger(sellerAmountInCents) ||
        sellerAmountInCents < 0
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Marketplace payment amounts are invalid.",
          },
          { status: 400 }
        );
      }

      // Stripe may retry this webhook.
      // If this Checkout Session already produced an order,
      // acknowledge it without creating another one.
      const existingOrders = await sql`
        SELECT "id"
        FROM "Order"
        WHERE "stripeCheckoutSessionId" = ${session.id}
        LIMIT 1
      `;

      if (existingOrders.length > 0) {
        console.log(
          "Order already recorded for Stripe session:",
          session.id
        );

        return NextResponse.json({ received: true });
      }

      const listingRows = await sql`
        SELECT
          "id",
          "slug",
          "priceCents",
          "status",
          "sellerId",
        "reservedByUserId",
        "guestCheckoutTokenHash",
"reservationId", "reservedShippingQuoteId", "shippingRevision", "shipping"
        FROM "Listing"
        WHERE "id" = ${listingId}
        LIMIT 1
      `;

      if (listingRows.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            error: "Purchased listing was not found.",
          },
          { status: 404 }
        );
      }

      const listing = listingRows[0];
      const priceCents = Number(listing.priceCents);

      if (
        listing.slug !== listingSlug ||
        listing.sellerId !== sellerId
      ) {
        console.error(
          "Stripe metadata does not match listing:",
          listingId
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "Marketplace listing metadata does not match.",
          },
          { status: 409 }
        );
      }

      if (listing.status !== "ACTIVE") {
        console.error(
          "Paid listing is no longer ACTIVE:",
          listingId,
          listing.status
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "Paid listing is no longer available.",
          },
          { status: 409 }
        );
      }

      if (
        listing.reservationId !== reservationId ||
listing.reservedByUserId !== buyerUserId ||
(metadata.checkoutType === "guest" &&
  !listing.guestCheckoutTokenHash)
      ) {
        console.error(
          "Paid checkout does not own the listing reservation:",
          listingId,
          session.id
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "Checkout reservation does not match.",
          },
          { status: 409 }
        );
      }

      // Capture the exact reservation credential before clearing it. The final
      // UPDATE also compares this hash, so a changed reservation cannot be used.
      const guestOrderTokenHash = metadata.checkoutType === "guest"
        ? String(listing.guestCheckoutTokenHash)
        : null;
      if (guestOrderTokenHash !== null && !/^[0-9a-f]{64}$/.test(guestOrderTokenHash)) {
        return NextResponse.json({ ok: false, error: "Invalid guest reservation credential." }, { status: 409 });
      }

      if (
        !Number.isInteger(priceCents) ||
        priceCents <= 0
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: "Listing price is invalid.",
          },
          { status: 400 }
        );
      }

      const quoteId = metadata.shippingQuoteId ?? null;
      if (quoteId !== (listing.reservedShippingQuoteId ?? null)) {
        return NextResponse.json({ ok: false, error: "Shipping quote reservation mismatch." }, { status: 409 });
      }
      let shippingCents = 0;
      let quoteZip: string | null = null;
      if (quoteId !== null) {
        if (!validQuoteId(quoteId) || !buyerUserId || metadata.checkoutType !== "registered" ||
            listing.shipping !== QUOTED_SHIPPING || metadata.shippingTerms !== QUOTED_SHIPPING ||
            session.mode !== "payment" || session.currency !== "usd") {
          return NextResponse.json({ ok: false, error: "Invalid quoted shipment." }, { status: 409 });
        }
        const quotes = await sql`
          SELECT q."shippingCents", q."destinationZip"
          FROM "ShippingQuote" q JOIN "Inquiry" i ON i."id" = q."inquiryId"
          WHERE q."id" = ${quoteId} AND i."listingId" = ${listingId} AND i."sellerId" = ${sellerId}
            AND i."buyerUserId" = ${buyerUserId} AND q."acceptedAt" IS NOT NULL AND q."supersededAt" IS NULL
            AND q."listingRevision" = ${listing.shippingRevision} AND q."itemCents" = ${priceCents}
        `;
        if (quotes.length !== 1 || !validShippingZip(quotes[0].destinationZip)) {
          return NextResponse.json({ ok: false, error: "Accepted shipping quote does not match." }, { status: 409 });
        }
        shippingCents = Number(quotes[0].shippingCents);
        quoteZip = quotes[0].destinationZip;
        const fee = Number(metadata.feePercent);
        if (!Number.isSafeInteger(shippingCents) || shippingCents < 0 || priceCents + shippingCents > MAX_SHIPPING_PAYMENT_CENTS ||
            String(priceCents) !== metadata.itemAmountCents || String(shippingCents) !== metadata.shippingAmountCents ||
            !Number.isInteger(fee) || fee < 0 || fee > 100 || String(fee) !== metadata.feePercent ||
            getHarborSaleBreakdown(priceCents, shippingCents, 0, fee).harborFeeCents !== harborFeeInCents ||
            (session.amount_subtotal ?? session.amount_total) !== priceCents + shippingCents) {
          return NextResponse.json({ ok: false, error: "Quoted payment amounts do not match." }, { status: 409 });
        }
      } else if (metadata.shippingTerms === QUOTED_SHIPPING) {
        return NextResponse.json({ ok: false, error: "Missing quoted shipping reservation." }, { status: 409 });
      }
      const subtotalCents = priceCents + shippingCents;
      const taxCents = session.total_details?.amount_tax ?? 0;
      const totalCents = subtotalCents + taxCents;

      if (
        !Number.isSafeInteger(taxCents) ||
        taxCents < 0 ||
        totalCents > 2147483647 ||
        (session.total_details?.amount_discount ?? 0) !== 0 ||
        (session.total_details?.amount_shipping ?? 0) !== 0 ||
        (session.amount_subtotal ?? session.amount_total) !== subtotalCents ||
        (event.livemode && (
          !session.automatic_tax?.enabled ||
          session.automatic_tax.status !== "complete" ||
          session.total_details == null
        )) ||
        (taxCents > 0 && (
          !event.account ||
          !session.automatic_tax?.enabled ||
          session.automatic_tax.status !== "complete"
        ))
      ) {
        return NextResponse.json(
          { error: "Invalid Stripe tax or subtotal evidence." },
          { status: 409 }
        );
      }

      // Direct payments must match the existing seller commission policy.
      if (event.account) {
        const sellers = await sql`
          SELECT "foundingCrewJoinedAt", "foundingFeeStartsAt", "foundingFeeEndsAt"
          FROM "Seller"
          WHERE "id" = ${sellerId}
            AND "stripeAccountId" = ${event.account}
          LIMIT 1
        `;

        if (
          sellers.length !== 1 ||
          !Number.isSafeInteger(session.created) ||
          session.created <= 0
        ) {
          return NextResponse.json(
            { error: "Seller commission eligibility could not be verified." },
            { status: 409 }
          );
        }

        const expectedFee = getHarborFeePercent(
          {
            foundingCrewJoinedAt: sellers[0].foundingCrewJoinedAt,
            foundingFeeStartsAt: sellers[0].foundingFeeStartsAt,
            foundingFeeEndsAt: sellers[0].foundingFeeEndsAt,
          },
          new Date(session.created * 1000)
        );

        const expectedBreakdown = getHarborSaleBreakdown(
          priceCents, shippingCents, taxCents, expectedFee
        );

        if (
          metadata.feePercent !== String(expectedFee) ||
          harborFeeInCents !== expectedBreakdown.harborFeeCents ||
          sellerAmountInCents !== expectedBreakdown.sellerProceedsCents
        ) {
          return NextResponse.json(
            { error: "Seller commission does not match the approved fee policy." },
            { status: 409 }
          );
        }
      }
      if (
        harborFeeInCents + sellerAmountInCents + taxCents !==
        totalCents
      ) {
        console.error(
          "Marketplace payment split does not match listing price:",
          listingId
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "Marketplace payment amounts do not match listing price.",
          },
          { status: 409 }
        );
      }

      if (
        session.amount_total !== null &&
        session.amount_total !== totalCents
      ) {
        console.error(
          "Stripe amount does not match listing price:",
          listingId,
          session.amount_total,
          priceCents
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "Stripe payment amount does not match listing price.",
          },
          { status: 409 }
        );
      }

      // A paid order is recorded even when shipping evidence is missing. Do
      // not strand payment in an unrecorded reservation or guess from billing.
      const shippingTerms = quoteId ? QUOTED_SHIPPING : metadata.shippingTerms === INCLUDED_SHIPPING ? INCLUDED_SHIPPING : null;
      const verifiedDestination = checkoutShippingDestination(session, quoteId ?? undefined);
      // A mismatched ZIP is a paid-order review hold, not permission to ship.
      // Stripe retains the original collected evidence; do not expose an
      // unmatched destination to the seller or substitute the quoted ZIP.
      const destination = quoteZip && verifiedDestination?.postalCode.slice(0, 5) !== quoteZip ? null : verifiedDestination;
      const shippingStatus = destination ? "AWAITING_SHIPMENT" : DESTINATION_REVIEW;
      const transferStatus = event.account ? "DIRECT_STRIPE" : destination ? "PENDING" : "ON_HOLD";

      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id || null;

      if (event.account) {
        if (
          !paymentIntentId ||
          session.mode !== "payment" ||
          session.currency !== "usd" ||
          session.amount_total !== totalCents
        ) {
          return NextResponse.json(
            { error: "Invalid direct payment evidence." },
            { status: 409 }
          );
        }

        const intent = await stripe.paymentIntents.retrieve(
          paymentIntentId,
          {},
          { stripeAccount: event.account }
        );

        if (
          intent.id !== paymentIntentId ||
          intent.livemode !== event.livemode ||
          intent.status !== "succeeded" ||
          intent.currency !== "usd" ||
          intent.amount !== totalCents ||
          intent.amount_received !== totalCents ||
          intent.application_fee_amount !== harborFeeInCents ||
          intent.transfer_data != null ||
          intent.on_behalf_of != null
        ) {
          return NextResponse.json(
            { error: "Direct payment or commission mismatch." },
            { status: 409 }
          );
        }
      }

      /*
       * Finalize only the listing that still owns this exact
       * reservation. We deliberately do NOT reject merely because
       * reservedUntil has passed: Stripe may legitimately deliver
       * the successful webhook slightly after the hold time.
       */
            const finalizedRows = await sql`
        WITH claimed_listing AS (
          UPDATE "Listing"
          SET
            "status" = 'SOLD',
            "reservedByUserId" = NULL,
            "guestCheckoutTokenHash" = NULL,
            "reservedUntil" = NULL,
            "reservationId" = NULL,
            "reservedShippingQuoteId" = NULL,
            "stripeCheckoutSessionId" = NULL, "stripeCheckoutAccountId" = NULL,
            "updatedAt" = NOW()
          WHERE
            "id" = ${listingId}
            AND "status" = 'ACTIVE'
            AND "sellerId" = ${sellerId}
            AND "reservedByUserId" IS NOT DISTINCT FROM ${buyerUserId}
            AND (
  (${metadata.checkoutType} = 'guest' AND "guestCheckoutTokenHash" IS NOT NULL)
  OR
  (${metadata.checkoutType} = 'registered' AND "guestCheckoutTokenHash" IS NULL)
)
            AND "guestCheckoutTokenHash" IS NOT DISTINCT FROM ${guestOrderTokenHash}
            AND "reservationId" = ${reservationId}
            AND "stripeCheckoutSessionId" = ${session.id}
            AND "stripeCheckoutAccountId" IS NOT DISTINCT FROM ${event.account ?? null}
            AND "reservedShippingQuoteId" IS NOT DISTINCT FROM ${quoteId}
            AND "priceCents" = ${priceCents}
            AND (${quoteId}::text IS NULL OR "shippingRevision" = ${listing.shippingRevision ?? null})
          RETURNING
            "id",
            "priceCents"
        ),
        created_order AS (
          INSERT INTO "Order" (
            "id",
            "listingId",
            "sellerId",
"buyerUserId",
"buyerEmail",
"buyerName",
"guestOrderTokenHash",
"stripeCheckoutSessionId",
            "stripeCheckoutAccountId", "stripePaymentIntentId",
            "amountCents", "shippingQuoteId", "itemAmountCents", "shippingAmountCents",
            "harborFeeInCents",
            "sellerAmountCents",
            "paymentStatus",
            "shippingStatus",
            "shippingTerms", "shippingDestination", "shippingDestinationSource",
            "sellerTransferStatus",
            "createdAt",
            "updatedAt"
          )
          SELECT
            ${randomUUID()},
            "id",
            ${sellerId},
${buyerUserId},
${buyerEmail},
${buyerName},
${guestOrderTokenHash},
${session.id},
            ${event.account ?? null}, ${paymentIntentId},
            ${totalCents}, ${quoteId}, ${quoteId ? priceCents : null}, ${quoteId ? shippingCents : null},
            ${harborFeeInCents},
            ${sellerAmountInCents},
            'PAID',
            ${shippingStatus},
            ${shippingTerms}, ${destination ? JSON.stringify(destination) : null}::jsonb,
            ${destination ? DESTINATION_SOURCE : null},
            CASE WHEN ${event.account ?? null}::text IS NULL AND EXISTS (SELECT 1 FROM "PaymentRiskEvent" r
              WHERE r."stripePaymentIntentId" = ${paymentIntentId}) THEN 'ON_HOLD' ELSE ${transferStatus} END,
            NOW(),
            NOW()
          FROM claimed_listing
          RETURNING "id"
        )
        SELECT "id"
        FROM created_order
      `;

      if (finalizedRows.length === 0) {
        const existingOrders = await sql`
  SELECT "id"
  FROM "Order"
  WHERE "stripeCheckoutSessionId" = ${session.id}
  LIMIT 1
`;

if (existingOrders.length > 0) {
  return NextResponse.json({ ok: true });
}
        console.error(
          "Reservation changed before sale could finalize:",
          listingId,
          session.id
        );

        return NextResponse.json(
          {
            ok: false,
            error:
              "The treasure reservation changed before payment could be finalized.",
          },
          { status: 409 }
        );
      }
      console.log(
        "Marketplace order recorded:",
        session.id,
        listingSlug
      );
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error(
      "Stripe webhook processing error"
    );

    return NextResponse.json(
      {
        ok: false,
        error: "Webhook processing failed",
      },
      { status: 500 }
    );
  }
}