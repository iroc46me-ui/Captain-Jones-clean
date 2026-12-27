export const HARBOR_MEMBERSHIP_MONTHLY_CENTS = 300;
export const HARBOR_MEMBERSHIP_CURRENCY = "usd";
export const HARBOR_MEMBERSHIP_PURPOSE = "djjt-harbor-membership-test";
export const HARBOR_MEMBERSHIP_RETRY_MS = 23 * 60 * 60 * 1000;

// This development endpoint must never use production or marketplace billing keys.
export function membershipTestConfig(env: Record<string, string | undefined>) {
  if (
    env.ENABLE_HARBOR_MEMBERSHIP_TEST_CHECKOUT !== "true" ||
    env.VERCEL_ENV === "production" ||
    env.NODE_ENV === "production" && env.VERCEL_ENV !== "preview" ||
    env.STRIPE_EXPECTED_MODE === "live" ||
    !env.HARBOR_MEMBERSHIP_TEST_STRIPE_KEY?.startsWith("sk_test_") ||
    env.HARBOR_MEMBERSHIP_TEST_STRIPE_KEY === env.STRIPE_SECRET_KEY ||
    !/^price_[A-Za-z0-9]+$/.test(env.HARBOR_MEMBERSHIP_TEST_PRICE_ID ?? "") ||
    !/^bpc_[A-Za-z0-9]+$/.test(env.HARBOR_MEMBERSHIP_TEST_PORTAL_ID ?? "")
  ) return null;
  try {
    const url = new URL(env.MARKETPLACE_SITE_URL ?? "");
    if (url.origin !== url.href.replace(/\/$/, "") ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) return null;
    return {
      key: env.HARBOR_MEMBERSHIP_TEST_STRIPE_KEY,
      priceId: env.HARBOR_MEMBERSHIP_TEST_PRICE_ID!,
      portalId: env.HARBOR_MEMBERSHIP_TEST_PORTAL_ID!,
      origin: url.origin,
    };
  } catch { return null; }
}

type PriceShape = {
  id: string; active: boolean; livemode: boolean; currency: string;
  unit_amount: number | null; type: string;
  recurring: { interval: string; interval_count: number; usage_type: string } | null;
};

export function validMembershipPrice(price: PriceShape, expectedId: string) {
  return price.id === expectedId && price.active && !price.livemode &&
    price.currency === HARBOR_MEMBERSHIP_CURRENCY &&
    price.unit_amount === HARBOR_MEMBERSHIP_MONTHLY_CENTS &&
    price.type === "recurring" && price.recurring?.interval === "month" &&
    price.recurring.interval_count === 1 && price.recurring.usage_type === "licensed";
}

export function membershipHostedUrl(raw: string | null | undefined, host: "checkout.stripe.com" | "billing.stripe.com") {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === host && !url.username && !url.password && !url.port ? url.href : null;
  } catch { return null; }
}
