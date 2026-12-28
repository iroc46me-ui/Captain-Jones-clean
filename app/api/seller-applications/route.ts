import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { ensureUser } from "../../../lib/ensure-user";
import { validateSellerApplication } from "../../../lib/seller-application";

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  try {
    const user = await ensureUser();
    const sql = neon(process.env.DATABASE_URL!);
    const rows = await sql`
      SELECT s."id" AS "sellerId", a."status", a."createdAt",
             s."foundingCrewJoinedAt", s."foundingFeeStartsAt", s."foundingFeeEndsAt"
      FROM "User" u LEFT JOIN "Seller" s ON s."userId" = u."id"
      LEFT JOIN "SellerApplication" a ON a."userId" = u."id"
      WHERE u."id" = ${user.id}
    `;
    return reply({ success: true, application: rows[0] ?? null });
  } catch (error) {
    return reply({ success: false, error: "Could not load your application." }, error instanceof Error && error.message === "Unauthorized." ? 401 : 500);
  }
}

export async function POST(request: Request) {
  if (process.env.ENABLE_SELLER_ENROLLMENT !== "true") {
    return reply({
      success: false,
      error: "The Harbor is open for preview. New seller applications will open at launch."
    }, 503);
  }
  try {
    const user = await ensureUser();
    let input;
    try { input = validateSellerApplication(await request.json()); }
    catch (error) { return reply({ success: false, error: error instanceof Error ? error.message : "Invalid application." }, 400); }
    const sql = neon(process.env.DATABASE_URL!);
    const rows = await sql`
      INSERT INTO "SellerApplication" ("id", "userId", "sellerName", "primaryItems", "website", "story")
      SELECT gen_random_uuid()::text, ${user.id}, ${input.sellerName}, ${input.primaryItems}, ${input.website || null}, ${input.story}
      WHERE NOT EXISTS (SELECT 1 FROM "Seller" WHERE "userId" = ${user.id})
      ON CONFLICT ("userId") DO NOTHING
      RETURNING "status"
    `;
    if (!rows.length) return reply({ success: false, error: "You already have a seller account or submitted application." }, 409);
    return reply({ success: true, status: "PENDING" }, 201);
  } catch (error) {
    return reply({ success: false, error: "Could not submit your application. Please try again." }, error instanceof Error && error.message === "Unauthorized." ? 401 : 500);
  }
}
