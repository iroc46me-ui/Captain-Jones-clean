// Delivery proof is an administrator-reviewed record, never seller tracking alone.
export const INSPECTION_HOURS = 72;

export function parseDeliveryReview(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const field = (key: string, max: number, min = 1) => {
    const raw = body[key];
    if (typeof raw !== "string" || raw.length > max || /[\u0000-\u001f\u007f]/.test(raw)) return null;
    const trimmed = raw.trim();
    return trimmed.length >= min ? trimmed : null;
  };
  const orderId = field("orderId", 128);
  const shippingCarrier = field("shippingCarrier", 128);
  const trackingNumber = field("trackingNumber", 256);
  const carrierEvidence = field("carrierEvidence", 300, 5);
  const destinationEvidence = field("destinationEvidence", 300, 5);
  const deliveredAt = field("deliveredAt", 24);
  // Explicit UTC, not a timezone-dependent local time or a date-only estimate.
  if (!orderId || !shippingCarrier || !trackingNumber || !carrierEvidence || !destinationEvidence ||
      !deliveredAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(deliveredAt) ||
      body.carrierConfirmed !== true || body.destinationMatched !== true) return null;
  const date = new Date(deliveredAt);
  if (!Number.isFinite(date.getTime())) return null;
  const expected = deliveredAt.length === 20 ? deliveredAt.replace("Z", ".000Z") : deliveredAt;
  if (date.toISOString() !== expected) return null;
  return { orderId, shippingCarrier, trackingNumber, carrierEvidence, destinationEvidence, deliveredAt: date.toISOString() };
}
