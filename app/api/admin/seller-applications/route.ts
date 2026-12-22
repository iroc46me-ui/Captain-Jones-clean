import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { auth } from "@clerk/nextjs/server";
import { isHarborAdmin } from "../../../../lib/seller-application";
import { FOUNDING_ENROLLMENT_DAYS, FOUNDING_PROMOTION_MONTHS } from "../../../../lib/harbor-fees";

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function adminAllowed() {
  const { userId } = await auth();
  return isHarborAdmin(userId, process.env.HARBOR_ADMIN_CLERK_USER_IDS);
}

export async function GET() {
  try {
    if (!(await adminAllowed())) return reply({ error: "Forbidden." }, 403);
    const sql = neon(process.env.DATABASE_URL!);
    const applications = await sql`
      SELECT a."id", a."sellerName", a."primaryItems", a."website", a."story", a."createdAt", u."email"
      FROM "SellerApplication" a JOIN "User" u ON u."id" = a."userId"
      WHERE a."status" = 'PENDING' ORDER BY a."createdAt" ASC
    `;
    return reply({ success: true, applications });
  } catch { return reply({ error: "Could not load applications." }, 500); }
}

export async function POST(request: Request) {
  try {
    if (!(await adminAllowed())) return reply({ error: "Forbidden." }, 403);
    const body = await request.json();
    if (typeof body?.id !== "string" || !body.id || body.id.length > 100 || !["approve","reject"].includes(body.action)) {
      return reply({ error: "Invalid review decision." }, 400);
    }
    const sql = neon(process.env.DATABASE_URL!);
    const rows = body.action === "reject" ? await sql`
      UPDATE "SellerApplication" SET "status" = 'REJECTED', "reviewedAt" = NOW()
      WHERE "id" = ${body.id} AND "status" = 'PENDING' RETURNING "id"
    ` : await sql`
      WITH candidate AS (
        SELECT a."id", a."userId", a."sellerName",
          (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AS approved,
          p."launchAt"
        FROM "SellerApplication" a CROSS JOIN "HarborProgram" p
        WHERE a."id" = ${body.id} AND a."status" = 'PENDING' AND p."id" = 'founding-crew'
        FOR UPDATE OF a
      ), eligibility AS (
        SELECT *,
          ("launchAt" IS NULL OR approved < "launchAt" + make_interval(days => ${FOUNDING_ENROLLMENT_DAYS}::int)) AS qualifies,
          CASE WHEN "launchAt" IS NOT NULL THEN GREATEST(approved, "launchAt") END AS starts
        FROM candidate
      ), created AS (
        INSERT INTO "Seller" ("id", "userId", "name", "createdAt", "updatedAt",
          "foundingCrewJoinedAt", "foundingFeeStartsAt", "foundingFeeEndsAt")
        SELECT gen_random_uuid()::text, "userId", "sellerName", approved, approved,
          CASE WHEN qualifies THEN approved END,
          CASE WHEN qualifies THEN starts END,
          CASE WHEN qualifies THEN starts + make_interval(months => ${FOUNDING_PROMOTION_MONTHS}::int) END
        FROM eligibility
        ON CONFLICT ("userId") DO NOTHING RETURNING "userId"
      )
      UPDATE "SellerApplication" a SET "status" = 'APPROVED', "reviewedAt" = NOW()
      FROM created WHERE a."userId" = created."userId" AND a."status" = 'PENDING'
      RETURNING a."id"
    `;
    if (!rows.length) return reply({ error: "Application is no longer pending or could not be approved. Refresh and check its status." }, 409);
    return reply({ success: true });
  } catch { return reply({ error: "Could not record the decision." }, 500); }
}
