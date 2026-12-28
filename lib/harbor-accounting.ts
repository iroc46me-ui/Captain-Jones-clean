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
