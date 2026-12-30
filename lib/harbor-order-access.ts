import { hashGuestCheckoutCredential } from "./guest-checkout";

export const GUEST_ORDER_COOKIE_AGE_SECONDS = 180 * 24 * 60 * 60;

export function isCheckoutSessionId(value: unknown): value is string {
  return typeof value === "string" && /^cs_(test|live)_[a-zA-Z0-9_-]{1,200}$/.test(value);
}

export function guestOrderCookieName(sessionId: string): string {
  if (!isCheckoutSessionId(sessionId)) throw new Error("Invalid checkout session.");
  return `djjt-guest-order-${sessionId}`;
}

// The session ID locates the cookie; it is never itself an authorization credential.
export function guestOrderCookieHash(request: Request, sessionId: string): string | null {
  const name = guestOrderCookieName(sessionId);
  const matches = (request.headers.get("cookie") || "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name + "="));
  // Ambiguous/duplicated cookies must not authenticate an order.
  if (matches.length !== 1) return null;
  const token = matches[0].slice(name.length + 1);
  return /^[0-9a-f]{64}$/.test(token) ? hashGuestCheckoutCredential(token) : null;
}

// This is only a buyer report/transfer hold condition, never payout authorization.
export function canReportOrderProblem(order: {
  paymentStatus: unknown;
  sellerTransferStatus: unknown;
  stripeTransferId: unknown;
  sellerTransferredAt: unknown;
}): boolean {
  return order.paymentStatus === "PAID" &&
    (order.sellerTransferStatus === "DIRECT_STRIPE" || order.sellerTransferStatus === "PENDING" || order.sellerTransferStatus === "ON_HOLD") &&
    order.stripeTransferId === null &&
    order.sellerTransferredAt === null;
}
