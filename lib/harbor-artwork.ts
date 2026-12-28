/**
 * DJJT-48: Approved Harbor environment collection.
 * Collection entries must reference reviewed local artwork.
 * Seller uploads require a separate approval decision.
 */

export const HARBOR_ARTWORK = [
  {
    id: "sunken-treasures",
    name: "Sunken Treasures",
    image: "/public-marketplace-background-clean.png",
  },
  {
    id: "land-and-sea",
    name: "Land and Sea",
    image: "/land-and-sea.png",
  },
] as const;

export type HarborArtworkId =
  (typeof HARBOR_ARTWORK)[number]["id"];

export function getHarborArtwork(id: string) {
  return HARBOR_ARTWORK.find((artwork) => artwork.id === id);
}
