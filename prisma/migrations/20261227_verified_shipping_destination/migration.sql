-- Immutable purchase-time shipping snapshot; leave legacy orders unverified.
ALTER TABLE "Order"
  ADD COLUMN "shippingTerms" TEXT,
  ADD COLUMN "shippingDestination" JSONB,
  ADD COLUMN "shippingDestinationSource" TEXT;

-- A trusted destination has explicit provenance and a structured snapshot.
ALTER TABLE "Order" ADD CONSTRAINT "Order_shipping_destination_provenance"
  CHECK (
    ("shippingDestination" IS NULL AND "shippingDestinationSource" IS NULL)
    OR (
      "shippingDestination" IS NOT NULL AND "shippingDestinationSource" IS NOT NULL
      AND "shippingDestinationSource" = 'STRIPE_CHECKOUT'
      AND "shippingTerms" IS NOT NULL AND "shippingTerms" = 'Free Shipping'
      AND jsonb_typeof("shippingDestination") = 'object'
    )
  );
