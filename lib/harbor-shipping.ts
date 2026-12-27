import { QUOTED_SHIPPING } from "./harbor-shipping-quotes";

// Keep the original purchase destination separate from billing and messages.
// No address is accepted from the browser's create-checkout request.
export const INCLUDED_SHIPPING = "Free Shipping";
export const DESTINATION_SOURCE = "STRIPE_CHECKOUT";
export const DESTINATION_REVIEW = "DESTINATION_REVIEW";

export type ShippingDestination = {
  name: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: "US";
};

export function supportedShipping(shipping: unknown, category: unknown): boolean {
  return shipping === INCLUDED_SHIPPING && category !== "Local Pickup";
}

export function shippingBlockReason(shipping: unknown, category: unknown): string {
  if (shipping === "Local Pickup" || category === "Local Pickup") return "Local pickup checkout awaits a secure Harbor handoff process.";
  if (shipping === "Buyer Pays Shipping") return "Accept the seller’s exact shipping quote in Harbor Messages before checkout.";
  return "Checkout requires confirmed shipping included in the item price.";
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function field(value: unknown, max: number): string | null {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) return null;
  return value.trim() || null;
}

// Validate a canonical stored snapshot (also strips unexpected properties).
export function parseStoredDestination(value: unknown): ShippingDestination | null {
  const data = object(value);
  if (!data) return null;
  const name = field(data.name, 150);
  const line1 = field(data.line1, 200);
  const line2 = data.line2 == null || data.line2 === "" ? null : field(data.line2, 200);
  const city = field(data.city, 100);
  const state = field(data.state, 100);
  const postalCode = field(data.postalCode, 20);
  if (!name || !line1 || (data.line2 != null && data.line2 !== "" && !line2) ||
      !city || !state || !postalCode || !/^\d{5}(?:-\d{4})?$/.test(postalCode) ||
      data.country !== "US") return null;
  return { name, line1, line2, city, state, postalCode, country: "US" };
}

function stripeDetails(value: unknown): ShippingDestination | null {
  const details = object(value);
  const address = object(details?.address);
  if (!details || !address) return null;
  return parseStoredDestination({
    name: details.name,
    line1: address.line1, line2: address.line2, city: address.city,
    state: address.state, postalCode: address.postal_code, country: address.country,
  });
}

// Called solely for signed Stripe events. Current SDK shape and older webhook
// shape supported; malformed/conflicting shapes are held, never replaced with billing.
export function checkoutShippingDestination(sessionValue: unknown, verifiedQuoteId?: string): ShippingDestination | null {
  const session = object(sessionValue);
  const metadata = object(session?.metadata);
  if (!session || !metadata) return null;
  if (verifiedQuoteId) {
    if (metadata.shippingTerms !== QUOTED_SHIPPING || metadata.shippingQuoteId !== verifiedQuoteId) return null;
  } else if (metadata.shippingTerms !== INCLUDED_SHIPPING || metadata.shippingQuoteId != null) return null;
  const collection = object(session.shipping_address_collection);
  if (!Array.isArray(collection?.allowed_countries) ||
      collection.allowed_countries.length !== 1 || collection.allowed_countries[0] !== "US") return null;
  const current = object(session.collected_information)?.shipping_details;
  const legacy = session.shipping_details;
  const modern = current == null ? null : stripeDetails(current);
  const old = legacy == null ? null : stripeDetails(legacy);
  if ((current != null && !modern) || (legacy != null && !old)) return null;
  if (modern && old && JSON.stringify(modern) !== JSON.stringify(old)) return null;
  return modern ?? old;
}
