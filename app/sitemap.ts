import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://www.daveyjonesjunkntreasure.com";

  const paths = [
    "/",
    "/treasure-deck",
    "/fresh-arrivals",
    "/harbor-sellers",
    "/merch",
    "/about",
    "/contact",
    "/harbor-fees",
    "/seller-rules",
    "/local-pickup",
    "/privacy",
    "/terms",
  ];

  return paths.map((path) => ({
    url: `${base}${path}`,
  }));
}
