-- Append-only Stripe risk notifications, including those preceding order creation.
CREATE TABLE "PaymentRiskEvent" (
  "eventId" TEXT PRIMARY KEY,
  "stripePaymentIntentId" TEXT NOT NULL,
  "stripeChargeId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "objectId" TEXT NOT NULL,
  "objectStatus" TEXT,
  "amountCents" INTEGER,
  "stripeCreatedAt" TIMESTAMP(3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
);
CREATE INDEX "PaymentRiskEvent_paymentIntent_idx" ON "PaymentRiskEvent"("stripePaymentIntentId");
CREATE TABLE "OrderRefundAttempt" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "attemptId" TEXT NOT NULL UNIQUE,
  "stripePaymentIntentId" TEXT NOT NULL UNIQUE,
  "sourceChargeId" TEXT NOT NULL UNIQUE,
  "amountCents" INTEGER NOT NULL CHECK ("amountCents" > 0),
  "createdByClerkId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "dispatchStartedAt" TIMESTAMP(3),
  "stripeRefundId" TEXT UNIQUE,
  "refundStatus" TEXT NOT NULL DEFAULT 'CLAIMED',
  "reviewCode" TEXT
);
CREATE TABLE "OrderPaymentReview" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "adminClerkId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "priorProblemAt" TIMESTAMP(3),
  "priorProblemDetails" TEXT,
  "stripeObjectId" TEXT,
  "stripeObjectStatus" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
);
CREATE INDEX "OrderPaymentReview_order_idx" ON "OrderPaymentReview"("orderId");
