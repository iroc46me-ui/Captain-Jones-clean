export const STANDARD_HARBOR_FEE_PERCENT = 10;
export const FOUNDING_HARBOR_FEE_PERCENT = 8;
export const FOUNDING_ENROLLMENT_DAYS = 90;
export const FOUNDING_PROMOTION_MONTHS = 3;

export type FoundingSeller = {
  foundingCrewJoinedAt: Date | string | null;
  foundingFeeStartsAt: Date | string | null;
  foundingFeeEndsAt: Date | string | null;
};

export function getHarborFeePercent(
  seller: FoundingSeller,
  now: Date = new Date()
): number {
  if (
    !seller.foundingCrewJoinedAt ||
    !seller.foundingFeeStartsAt ||
    !seller.foundingFeeEndsAt
  ) {
    return STANDARD_HARBOR_FEE_PERCENT;
  }

  const joined = new Date(seller.foundingCrewJoinedAt).getTime();
  const starts = new Date(seller.foundingFeeStartsAt).getTime();
  const ends = new Date(seller.foundingFeeEndsAt).getTime();
  const current = now.getTime();

  if (
    Number.isFinite(joined) &&
    Number.isFinite(starts) &&
    Number.isFinite(ends) &&
    joined <= starts &&
    starts < ends &&
    current >= starts &&
    current < ends
  ) {
    return FOUNDING_HARBOR_FEE_PERCENT;
  }

  return STANDARD_HARBOR_FEE_PERCENT;
}

// Use integer cents and never count government tax as commission or seller proceeds.
// Tax must be provided by a trusted, jurisdiction-aware calculation, not a buyer.
export function getHarborSaleBreakdown(
  itemCents: number,
  shippingCents: number,
  taxCents: number,
  feePercent: number,
) {
  const max = 2_147_483_647; // Existing Order monetary columns are PostgreSQL Int.
  if (
    ![itemCents, shippingCents, taxCents].every(value => Number.isSafeInteger(value) && value >= 0) ||
    itemCents === 0 ||
    !Number.isInteger(feePercent) || feePercent < 0 || feePercent > 100
  ) throw new Error("Invalid Harbor sale amounts.");
  const subtotalCents = itemCents + shippingCents;
  const buyerTotalCents = subtotalCents + taxCents;
  if (buyerTotalCents > max) throw new Error("Harbor sale total is too large.");
  const harborFeeCents = Math.floor((subtotalCents * feePercent + 50) / 100);
  return {
    itemCents, shippingCents, taxCents, subtotalCents, buyerTotalCents,
    harborFeeCents, sellerProceedsCents: subtotalCents - harborFeeCents,
  };
}
