import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";
import Stripe from "stripe";
import { isHarborAdmin } from "../../../lib/seller-application";
import { readOrderChargeAccounting } from "../../../lib/harbor-accounting-stripe";
import type { ReviewOrder } from "../../../lib/harbor-payment-review";

export const dynamic = "force-dynamic";

function money(value: number | null | undefined) {
  return value == null
    ? "Not verified"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD"
      }).format(value / 100);
}

export default async function FinancialOverview({
  searchParams
}: {
  searchParams: Promise<{ orderId?: string }>;
}) {
  const { userId } = await auth();

  if (!isHarborAdmin(
    userId,
    process.env.HARBOR_ADMIN_CLERK_USER_IDS
  )) {
    return (
      <main className="min-h-screen bg-slate-950 p-6 text-white">
        <h1 className="text-xl font-bold">Access restricted</h1>
        <a href="/">Return to Harbor</a>
      </main>
    );
  }

  const params = await searchParams;
  const orderId = typeof params.orderId === "string"
    ? params.orderId.trim()
    : "";

  const key = process.env.STRIPE_SECRET_KEY;

  const enabled =
    process.env.NODE_ENV !== "production" &&
    !process.env.VERCEL &&
    !process.env.VERCEL_ENV &&
    process.env.STRIPE_EXPECTED_MODE === "test" &&
    !!key?.startsWith("sk_test_") &&
    !!process.env.DATABASE_URL;

  let evidence:
    Awaited<ReturnType<typeof readOrderChargeAccounting>>
    | null = null;

  let order: ReviewOrder | null = null;
  let error = "";

  if (orderId) {
    if (!enabled) {
      error = "Local test accounting is unavailable.";
    } else if (!/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      error = "Invalid order ID.";
    } else {
      try {
        const sql = neon(process.env.DATABASE_URL!);

        const rows = await sql.query(
          `SELECT "id", "listingId", "sellerId",
            "buyerUserId", "stripeCheckoutSessionId",
            "stripePaymentIntentId", "amountCents",
            "harborFeeInCents", "sellerAmountCents"
           FROM "Order"
           WHERE "id" = $1
           AND LEFT("stripeCheckoutSessionId", 8) = 'cs_test_'
           LIMIT 1`,
          [orderId]
        );

        if (rows.length !== 1) {
          error = "Test order not found.";
        } else {
          order = rows[0] as ReviewOrder;

          const stripe = new Stripe(key!, {
            timeout: 5000,
            maxNetworkRetries: 0
          });

          evidence = await readOrderChargeAccounting(
            stripe, order
          );
        }
      } catch {
        error = "Financial evidence could not be verified.";
      }
    }
  }

  const figures = [
    ["Verified original payment", money(evidence?.grossPaymentCents)],
    ["Recorded original DJJT commission",
      money(evidence ? order?.harborFeeInCents : null)],
    ["Recorded original seller allocation",
      money(evidence ? order?.sellerAmountCents : null)],
    ["Original Stripe charge fee", money(evidence?.stripeFeeCents)],
    ["Original Stripe net charge", money(evidence?.netChargeCents)],
    ["Charge amount reported refunded", money(evidence?.refundedCents)],
    ["Outstanding seller liability", "Not reconciled"],
    ["Membership revenue", "Not reconciled"],
    ["Tax liability", "Not reconciled"],
    ["Operating expenses", "Not reconciled"],
    ["Net earnings", "Not verified"]
  ];

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-white">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-bold text-amber-200">
            Harbor Financial Overview
          </h1>
          <p className="text-sm text-slate-300">
            Local test environment. Read-only original payment evidence.
            No funds can be moved from this page.
          </p>
        </header>

        <nav className="flex flex-wrap gap-4 text-sm text-amber-200">
          <a className="underline" href="/admin/seller-transfers">
            Seller transfers
          </a>
          <a className="underline" href="/admin/payment-review">
            Refunds and disputes
          </a>
          <a className="underline" href="/admin/order-delivery">
            Delivery review
          </a>
          <a className="underline"
             href="https://dashboard.stripe.com/test/dashboard"
             target="_blank" rel="noopener noreferrer">
            Stripe test dashboard
          </a>
        </nav>

        <form method="GET" className="space-y-3">
          <label htmlFor="orderId" className="block">
            Test order ID
          </label>
          <input
            id="orderId"
            name="orderId"
            defaultValue={orderId}
            maxLength={128}
            required
            className="w-full rounded border border-slate-600 bg-slate-900 p-3"
          />
          <button
            disabled={!enabled}
            className="rounded bg-amber-200 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50"
          >
            Verify original payment
          </button>
        </form>

        {!enabled && (
          <p className="text-amber-200">
            Local test accounting is disabled.
          </p>
        )}

        {error && <p role="alert" className="text-amber-200">{error}</p>}

        {evidence && (
          <section className="space-y-3">
            <p className="text-sm text-slate-300">
              Funds: {evidence.fundsAvailable === null
                ? "Unknown"
                : evidence.fundsAvailable ? "Available" : "Pending"}.
              Disputed: {evidence.disputed ? "Yes" : "No"}.
              Full reconciliation: incomplete.
            </p>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {figures.map(([label, value]) => (
                <div key={label}
                     className="min-w-0 rounded border border-slate-700 p-4">
                  <dt className="text-sm text-slate-300">{label}</dt>
                  <dd className="mt-1 break-words text-lg font-semibold">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
    </main>
  );
}
