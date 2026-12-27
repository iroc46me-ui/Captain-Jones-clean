import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { ensureUser } from "../../../lib/ensure-user";
import {
  HARBOR_MEMBERSHIP_MONTHLY_CENTS, HARBOR_MEMBERSHIP_PURPOSE,
  HARBOR_MEMBERSHIP_RETRY_MS, membershipTestConfig,
  validMembershipPrice, membershipHostedUrl,
} from "../../../lib/harbor-membership";

export const dynamic = "force-dynamic";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  return response({ testCheckoutAvailable: !!membershipTestConfig(process.env), monthlyCents: HARBOR_MEMBERSHIP_MONTHLY_CENTS });
}

export async function POST(request: Request) {
  const config = membershipTestConfig(process.env);
  if (!config || !process.env.DATABASE_URL) return response({ error: "Membership billing is not available." }, 503);
  if (request.headers.get("origin") !== config.origin ||
      new URL(request.url).origin !== config.origin ||
      !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return response({ error: "Invalid request origin." }, 403);
  }
  let body: { action?: unknown; acceptMonthlyCharge?: unknown };
  try { body = await request.json(); } catch { return response({ error: "Invalid request." }, 400); }
  if (!body || (body.action !== "start" && body.action !== "manage") ||
      (body.action === "start" && body.acceptMonthlyCharge !== true)) {
    return response({ error: "Please explicitly accept the monthly membership terms." }, 400);
  }
  try {
    const user = await ensureUser();
    const userId = String(user.id);
    const sql = neon(process.env.DATABASE_URL);
    const stripe = new Stripe(config.key, { maxNetworkRetries: 1, timeout: 15000 });
    let row: Record<string, any>;
    if (body.action === "manage") {
      const rows = await sql`SELECT *, EXTRACT(EPOCH FROM ("attemptStartedAt" AT TIME ZONE 'UTC')) * 1000 AS "attemptStartedMs" FROM "HarborMembership" WHERE "userId" = ${userId} LIMIT 1`;
      row = rows[0];
      if (!row?.stripeCheckoutSessionId) return response({ error: "No completed test membership checkout to manage." }, 409);
    } else {
      // Atomic one-record-per-user upsert. Concurrent requests share the exact same attempt.
      const rows = await sql`
        INSERT INTO "HarborMembership" ("userId", "attemptId", "priceId", "origin")
        VALUES (${userId}, ${randomUUID()}, ${config.priceId}, ${config.origin})
        ON CONFLICT ("userId") DO UPDATE SET "userId" = EXCLUDED."userId"
        RETURNING *, EXTRACT(EPOCH FROM ("attemptStartedAt" AT TIME ZONE 'UTC')) * 1000 AS "attemptStartedMs"
      `;
      row = rows[0];
    }
    if (!row || row.origin !== config.origin || row.priceId !== config.priceId) {
      return response({ error: "Membership checkout requires administrator reconciliation." }, 409);
    }

    function ownsSession(session: Stripe.Checkout.Session) {
      return !session.livemode && session.mode === "subscription" &&
        session.client_reference_id === userId &&
        session.metadata?.purpose === HARBOR_MEMBERSHIP_PURPOSE &&
        session.metadata?.attemptId === row.attemptId &&
        session.metadata?.userId === userId;
    }

    if (row.stripeCheckoutSessionId) {
      const session = await stripe.checkout.sessions.retrieve(String(row.stripeCheckoutSessionId));
      if (!ownsSession(session) || session.id !== row.stripeCheckoutSessionId) {
        return response({ error: "Membership checkout could not be verified." }, 409);
      }
      if (session.status === "complete") {
        if (body.action !== "manage") return response({ error: "A membership checkout was already completed. Use Manage test membership." }, 409);
        // Only a server-retrieved, account-bound session can select the billing customer.
        const customer = typeof session.customer === "string" ? session.customer : session.customer?.id;
        if (!customer || !session.subscription) return response({ error: "The membership billing record is incomplete." }, 409);
        const portal = await stripe.billingPortal.sessions.create({
          customer, configuration: config.portalId, return_url: config.origin + "/membership",
        });
        const url = membershipHostedUrl(portal.url, "billing.stripe.com");
        if (!url || portal.livemode) throw new Error("Unexpected portal mode or URL.");
        return response({ url });
      }
      if (body.action === "manage") return response({ error: "Complete test checkout before managing membership." }, 409);
      if (session.status === "open") {
        const url = membershipHostedUrl(session.url, "checkout.stripe.com");
        return url ? response({ url }) : response({ error: "Checkout is unavailable." }, 409);
      }
      // Never silently start a second subscription. A new attempt is safe only
      // after Stripe confirms the previous checkout expired without payment.
      if (session.status !== "expired" || session.payment_status !== "unpaid" || session.subscription) {
        return response({ error: "Membership checkout requires reconciliation." }, 409);
      }
      const renewed = await sql`
        UPDATE "HarborMembership"
        SET "attemptId" = ${randomUUID()}, "attemptStartedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'), "stripeCheckoutSessionId" = NULL
        WHERE "userId" = ${userId} AND "attemptId" = ${row.attemptId}
        AND "stripeCheckoutSessionId" = ${session.id}
        RETURNING *, EXTRACT(EPOCH FROM ("attemptStartedAt" AT TIME ZONE 'UTC')) * 1000 AS "attemptStartedMs"
      `;
      if (renewed.length !== 1) return response({ error: "Another checkout attempt is being prepared. Please retry." }, 409);
      row = renewed[0];
    }
    const attemptStarted = Number(row.attemptStartedMs);
    if (!Number.isFinite(attemptStarted) || attemptStarted > Date.now() || Date.now() - attemptStarted >= HARBOR_MEMBERSHIP_RETRY_MS) {
      return response({ error: "An unresolved checkout requires reconciliation before retry." }, 409);
    }
    const price = await stripe.prices.retrieve(config.priceId);
    if (!validMembershipPrice(price, config.priceId)) return response({ error: "Membership price configuration must be $3 USD per month in test mode." }, 503);
    const metadata = { userId, purpose: HARBOR_MEMBERSHIP_PURPOSE, attemptId: String(row.attemptId) };
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      client_reference_id: userId,
      payment_method_types: ["card"],
      line_items: [{ price: config.priceId, quantity: 1 }],
      metadata,
      subscription_data: { metadata },
      success_url: config.origin + "/membership?returned=1",
      cancel_url: config.origin + "/membership",
      allow_promotion_codes: false,
      // Consent is on-site and Checkout displays the recurring terms again.
      // No tax configuration or paid access is activated by this test route.
    }, { idempotencyKey: "djjt-membership-test-" + row.attemptId });
    if (!ownsSession(session) || session.status !== "open") return response({ error: "Membership checkout requires reconciliation." }, 409);
    const url = membershipHostedUrl(session.url, "checkout.stripe.com");
    if (!url) throw new Error("Unexpected membership checkout URL.");
    // Save before returning a usable payment URL. Retry with the same attempt
    // if persistence or the Stripe request fails; do not rotate unknown attempts.
    const linked = await sql`
      UPDATE "HarborMembership" SET "stripeCheckoutSessionId" = ${session.id}
      WHERE "userId" = ${userId} AND "attemptId" = ${row.attemptId}
        AND ("stripeCheckoutSessionId" IS NULL OR "stripeCheckoutSessionId" = ${session.id})
      RETURNING "userId"
    `;
    if (linked.length !== 1) return response({ error: "Membership checkout could not be linked." }, 409);
    return response({ url });
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized.") return response({ error: "Sign in to manage membership." }, 401);
    // Never expose keys, Stripe customer IDs, or provider errors.
    return response({ error: "Membership checkout could not be prepared. Please retry or contact the Harbor." }, 503);
  }
}
