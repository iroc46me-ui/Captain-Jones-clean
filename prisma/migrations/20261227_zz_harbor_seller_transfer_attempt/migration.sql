CREATE TABLE "SellerTransferAttempt" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "attemptId" TEXT NOT NULL UNIQUE,
  "stripeAccountId" TEXT NOT NULL,
  "sourceChargeId" TEXT NOT NULL UNIQUE,
  "transferGroup" TEXT NOT NULL UNIQUE,
  "amountCents" INTEGER NOT NULL CHECK ("amountCents" > 0),
  "createdByClerkId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "dispatchStartedAt" TIMESTAMP(3),
  "reviewCode" TEXT
);
