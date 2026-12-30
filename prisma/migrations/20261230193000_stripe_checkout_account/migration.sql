ALTER TABLE "Listing"
ADD COLUMN "stripeCheckoutAccountId" TEXT;

ALTER TABLE "Order"
ADD COLUMN "stripeCheckoutAccountId" TEXT;