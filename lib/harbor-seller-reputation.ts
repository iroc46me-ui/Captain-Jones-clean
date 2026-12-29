import type { NeonQueryFunction } from "@neondatabase/serverless";

export type ReputationScore = {
  positive: number;
  negative: number;
  total: number;
  percentPositive: number | null;
};

export async function getSellerReputations(
  sql: NeonQueryFunction<false, false>,
  sellerIds: string[]
): Promise<Map<string, ReputationScore>> {
  const scores = new Map<string, ReputationScore>();
  if (sellerIds.length === 0) return scores;
  if (sellerIds.length > 12 || sellerIds.some(
    (id) => typeof id !== "string" || !id.trim() || id.length > 128
  )) {
    throw new Error("Invalid seller reputation selection.");
  }

  for (const id of sellerIds) {
    scores.set(id, {
      positive: 0, negative: 0, total: 0, percentPositive: null,
    });
  }

  const rows = await sql`
        SELECT
          o."sellerId" AS "sellerId",
          COUNT(*) FILTER (
            WHERE o."buyerFeedback" IS TRUE
          )::int AS positive,
          COUNT(*) FILTER (
            WHERE o."buyerFeedback" IS FALSE
          )::int AS negative
        FROM "Order" o
        JOIN "Seller" s ON s."id" = o."sellerId"
        WHERE o."sellerId" = ANY(${sellerIds}::text[])
          AND o."buyerUserId" IS NOT NULL
          AND s."userId" IS NOT NULL
          AND o."buyerUserId" <> s."userId"
          AND LEFT(o."stripeCheckoutSessionId", 8) = 'cs_live_'
          AND o."deliveryVerifiedAt" IS NOT NULL
          AND o."inspectionEndsAt" IS NOT NULL
          AND o."buyerFeedback" IS NOT NULL
          AND (
            o."sellerFeedback" IS NOT NULL
            OR o."inspectionEndsAt" + interval '30 days'
               <= (statement_timestamp() AT TIME ZONE 'UTC')
          )
        GROUP BY o."sellerId"
      `;

  for (const row of rows) {
    const id = String(row.sellerId);
    if (!scores.has(id)) continue;
    const positive = Number(row.positive);
    const negative = Number(row.negative);
    const total = positive + negative;
    scores.set(id, {
      positive, negative, total,
      percentPositive: total > 0
        ? Math.round(100 * positive / total) : null,
    });
  }

  return scores;
}
