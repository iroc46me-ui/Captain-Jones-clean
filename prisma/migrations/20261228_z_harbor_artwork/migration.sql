-- DJJT-48: Optional seller-selected Harbor environment.
-- Existing storefronts retain their current appearance.
ALTER TABLE "Seller"
ADD COLUMN "harborArtworkId" TEXT;
