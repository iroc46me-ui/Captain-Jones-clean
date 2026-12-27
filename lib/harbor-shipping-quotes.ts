export const QUOTED_SHIPPING = "Buyer Pays Shipping";
export const MAX_SHIPPING_PAYMENT_CENTS = 99_999_999;
export const SHIPPING_QUOTE_HOURS = 24;

export function validInquiryId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
export function validQuoteId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
export function validShippingZip(value: unknown): value is string {
  return typeof value === "string" && /^\d{5}$/.test(value);
}
export function parseShippingCents(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, decimal = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_SHIPPING_PAYMENT_CENTS ? cents : null;
}
export const quoteMoney = (cents: number) => new Intl.NumberFormat("en-US", {style:"currency",currency:"USD"}).format(cents / 100);
