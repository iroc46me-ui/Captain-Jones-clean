/**
 * DJJT-37: Consolidated accounting foundation.
 * Integer USD cents only.
 * Null means unknown, never zero.
 * No database, Stripe or payment side effects.
 */

export type AccountingAmount = number | null;

export function validateAccountingAmount(
  value: AccountingAmount
): AccountingAmount {
  if (value === null) return null;

  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid accounting amount.");
  }

  return value;
}

export function sumAccountingAmounts(
  values: readonly AccountingAmount[]
): AccountingAmount {
  const checked = values.map(validateAccountingAmount);

  if (checked.some(value => value === null)) {
    return null;
  }

  let total = 0;

  for (const value of checked) {
    if (value === null) return null;
    total += value;

    if (!Number.isSafeInteger(total)) {
      throw new Error("Accounting total overflow.");
    }
  }

  return total;
}

export function subtractAccountingAmounts(
  revenue: AccountingAmount,
  expenses: AccountingAmount
): AccountingAmount {
  validateAccountingAmount(revenue);
  validateAccountingAmount(expenses);

  if (revenue === null || expenses === null) {
    return null;
  }

  return revenue - expenses;
}

/**
 * Consolidated accounting calculation.
 * Inputs must represent the same reporting period,
 * currency and isolated financial environment.
 * Completeness must be established by reconciliation.
 */
export type AccountingPeriod = {
  mode: "test" | "live";
  complete: boolean;
  commissionRevenueCents: AccountingAmount;
  membershipRevenueCents: AccountingAmount;
  stripeExpenseCents: AccountingAmount;
  operatingExpenseCents: AccountingAmount;
  platformLossCents: AccountingAmount;
  sellerLiabilityCents: AccountingAmount;
  taxLiabilityCents: AccountingAmount;
};

export function calculateAccountingPeriod(
  input: AccountingPeriod
) {
  if (input.mode !== "test" && input.mode !== "live") {
    throw new Error("Invalid accounting environment.");
  }

  if (typeof input.complete !== "boolean") {
    throw new Error("Invalid reconciliation status.");
  }

  const revenueCents = sumAccountingAmounts([
    input.commissionRevenueCents,
    input.membershipRevenueCents
  ]);

  const expenseCents = sumAccountingAmounts([
    input.stripeExpenseCents,
    input.operatingExpenseCents,
    input.platformLossCents
  ]);

  const sellerLiabilityCents =
    validateAccountingAmount(input.sellerLiabilityCents);

  const taxLiabilityCents =
    validateAccountingAmount(input.taxLiabilityCents);

  const reconciled =
    input.complete &&
    revenueCents !== null &&
    expenseCents !== null &&
    sellerLiabilityCents !== null &&
    taxLiabilityCents !== null;

  return {
    mode: input.mode,
    reconciled,
    revenueCents,
    expenseCents,
    sellerLiabilityCents,
    taxLiabilityCents,
    netEarningsCents: reconciled
      ? subtractAccountingAmounts(revenueCents, expenseCents)
      : null
  };
}
