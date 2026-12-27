-- Preserve a guest order's checkout credential hash, never the plaintext.
-- Existing orders are not backfilled with guessed or public credentials.
ALTER TABLE "Order"
  ADD COLUMN "guestOrderTokenHash" TEXT,
  ADD COLUMN "buyerProblemDetails" TEXT;
