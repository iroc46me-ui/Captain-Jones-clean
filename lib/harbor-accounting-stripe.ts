import { validateAccountingAmount } from "./harbor-accounting";

export type ChargeBalanceEvidence = {
  id: string;
  source: string | { id: string } | null;
  currency: string;
  amount: number;
  fee: number;
  net: number;
  status: string;
  type: string;
};

export function reconcileChargeBalance(
  expected: {
    balanceTransactionId: string;
    chargeId: string;
    currency: string;
    amountCents: number;
  },
  balance: ChargeBalanceEvidence | null
) {
  if (!balance) return null;

  const sourceId =
    typeof balance.source === "string"
      ? balance.source
      : balance.source?.id;

  if (
    !expected.balanceTransactionId ||
    !expected.chargeId ||
    !expected.currency ||
    balance.id !== expected.balanceTransactionId ||
    sourceId !== expected.chargeId ||
    balance.currency !== expected.currency ||
    balance.amount !== expected.amountCents ||
    balance.type !== "charge" ||
    !["pending", "available"].includes(balance.status)
  ) {
    throw new Error("Charge balance evidence mismatch.");
  }

  const gross = validateAccountingAmount(balance.amount);
  const fee = validateAccountingAmount(balance.fee);

  if (
    gross === null ||
    fee === null ||
    !Number.isSafeInteger(balance.net) ||
    gross - fee !== balance.net
  ) {
    throw new Error("Invalid charge balance arithmetic.");
  }

  return {
    balanceTransactionId: balance.id,
    chargeId: expected.chargeId,
    currency: balance.currency,
    grossCents: gross,
    stripeFeeCents: fee,
    netCents: balance.net,
    fundsAvailable: balance.status === "available"
  };
}
