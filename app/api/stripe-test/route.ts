import { createHash, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function healthResponse(
  body: Record<string, unknown>,
  status: number
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function unavailable(code: string, connected = false) {
  console.error("[Payment Integrity Guard]", code);

  return healthResponse(
    {
      ok: false,
      stripeConnected: connected,
      code,
      error: "Payment service temporarily unavailable.",
    },
    503
  );
}

export async function GET(request: Request) {
  const monitoringSecret = process.env.PAYMENT_MONITOR_SECRET;

  if (!monitoringSecret || monitoringSecret.length < 32) {
    return healthResponse(
      { ok: false, code: "MONITOR_NOT_CONFIGURED" },
      503
    );
  }

  const supplied = request.headers.get("authorization") ?? "";

  const actualHash = createHash("sha256")
    .update(supplied)
    .digest();

  const expectedHash = createHash("sha256")
    .update(`Bearer ${monitoringSecret}`)
    .digest();

  if (!timingSafeEqual(actualHash, expectedHash)) {
    return healthResponse(
      { ok: false, code: "UNAUTHORIZED" },
      401
    );
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  const expectedMode =
    process.env.STRIPE_EXPECTED_MODE ?? "test";

  if (expectedMode !== "test" && expectedMode !== "live") {
    return unavailable("INVALID_EXPECTED_MODE");
  }

  if (!secretKey) {
    return unavailable("MISSING_CREDENTIAL");
  }

  const validPrefix =
    secretKey.startsWith(`sk_${expectedMode}_`) ||
    secretKey.startsWith(`rk_${expectedMode}_`);

  if (!validPrefix) {
    return unavailable("CREDENTIAL_MODE_MISMATCH");
  }

  try {
    const stripe = new Stripe(secretKey, {
      timeout: 5000,
      maxNetworkRetries: 0,
    });

    const balance = await stripe.balance.retrieve();

    if (balance.livemode !== (expectedMode === "live")) {
      return unavailable("STRIPE_MODE_MISMATCH", true);
    }

    return healthResponse(
      {
        ok: true,
        stripeConnected: true,
        livemode: balance.livemode,
        code: "HEALTHY",
      },
      200
    );
  } catch (error) {
    if (error instanceof Stripe.errors.StripeAuthenticationError) {
      return unavailable("AUTHENTICATION_FAILED");
    }

    if (error instanceof Stripe.errors.StripePermissionError) {
      return unavailable("PERMISSION_DENIED");
    }

    if (error instanceof Stripe.errors.StripeRateLimitError) {
      return unavailable("RATE_LIMITED");
    }

    if (error instanceof Stripe.errors.StripeConnectionError) {
      return unavailable("CONNECTION_FAILED");
    }

    return unavailable("STRIPE_SERVICE_ERROR");
  }
}
