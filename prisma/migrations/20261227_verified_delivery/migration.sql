-- No historical delivery is silently treated as verified.
ALTER TABLE "Order"
  ADD COLUMN "deliveryVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "deliveryVerifiedByClerkId" TEXT,
  ADD COLUMN "deliveryCarrierEvidence" TEXT,
  ADD COLUMN "deliveryDestinationEvidence" TEXT;
