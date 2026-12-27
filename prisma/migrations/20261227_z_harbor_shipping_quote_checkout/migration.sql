ALTER TABLE "Listing" ADD COLUMN "reservedShippingQuoteId" TEXT UNIQUE REFERENCES "ShippingQuote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Order"
  ADD COLUMN "shippingQuoteId" TEXT UNIQUE REFERENCES "ShippingQuote"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "itemAmountCents" INTEGER,
  ADD COLUMN "shippingAmountCents" INTEGER;
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_shipping_quote_reservation" CHECK (
  "reservedShippingQuoteId" IS NULL OR ("reservationId" IS NOT NULL AND "reservedByUserId" IS NOT NULL AND "shipping" IS NOT DISTINCT FROM 'Buyer Pays Shipping')
);
ALTER TABLE "Order" ADD CONSTRAINT "Order_shipping_quote_amounts" CHECK (
  ("shippingQuoteId" IS NULL AND "itemAmountCents" IS NULL AND "shippingAmountCents" IS NULL AND "shippingTerms" IS DISTINCT FROM 'Buyer Pays Shipping')
  OR ("shippingQuoteId" IS NOT NULL AND "shippingTerms" IS NOT NULL AND "shippingTerms" = 'Buyer Pays Shipping'
    AND "buyerUserId" IS NOT NULL AND "itemAmountCents" IS NOT NULL AND "itemAmountCents" > 0
    AND "shippingAmountCents" IS NOT NULL AND "shippingAmountCents" >= 0
    AND "amountCents"::bigint = "itemAmountCents"::bigint + "shippingAmountCents"::bigint)
);
ALTER TABLE "Order" DROP CONSTRAINT "Order_shipping_destination_provenance";
ALTER TABLE "Order" ADD CONSTRAINT "Order_shipping_destination_provenance" CHECK (
  ("shippingDestination" IS NULL AND "shippingDestinationSource" IS NULL)
  OR ("shippingDestination" IS NOT NULL AND "shippingDestinationSource" IS NOT NULL
    AND "shippingDestinationSource" = 'STRIPE_CHECKOUT'
    AND "shippingTerms" IS NOT NULL AND ("shippingTerms" = 'Free Shipping' OR ("shippingTerms" = 'Buyer Pays Shipping' AND "shippingQuoteId" IS NOT NULL))
    AND jsonb_typeof("shippingDestination") = 'object')
);
