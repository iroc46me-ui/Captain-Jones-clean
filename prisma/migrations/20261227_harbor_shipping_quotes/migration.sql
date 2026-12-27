-- DJJT-33: a quote is bound to a specific listing revision and conversation.
ALTER TABLE "Listing" ADD COLUMN "shippingRevision" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "ShippingQuote" (
  "id" TEXT PRIMARY KEY,
  "inquiryId" TEXT NOT NULL REFERENCES "Inquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "listingRevision" INTEGER NOT NULL,
  "itemCents" INTEGER NOT NULL CHECK ("itemCents" > 0),
  "shippingCents" INTEGER NOT NULL CHECK ("shippingCents" >= 0),
  "destinationZip" TEXT NOT NULL CHECK ("destinationZip" ~ '^[0-9]{5}$'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "supersededAt" TIMESTAMP(3),
  CONSTRAINT "ShippingQuote_total_range" CHECK ("itemCents"::bigint + "shippingCents"::bigint <= 99999999),
  CONSTRAINT "ShippingQuote_dates" CHECK ("expiresAt" > "createdAt" AND ("acceptedAt" IS NULL OR ("acceptedAt" >= "createdAt" AND "acceptedAt" < "expiresAt")) AND ("supersededAt" IS NULL OR "supersededAt" >= "createdAt"))
);
CREATE UNIQUE INDEX "ShippingQuote_current_inquiry" ON "ShippingQuote" ("inquiryId") WHERE "supersededAt" IS NULL;
