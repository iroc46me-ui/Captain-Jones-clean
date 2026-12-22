
import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { getHarborFeePercent } from "../../../lib/harbor-fees";
import { ensureUser } from "../../../lib/ensure-user";

export async function GET() {
  try {
    const user = await ensureUser();

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      throw new Error("DATABASE_URL is not configured.");
    }

    const sql = neon(databaseUrl);

    const sellers = await sql`
      SELECT "id", "name", "foundingCrewJoinedAt", "foundingFeeStartsAt", "foundingFeeEndsAt"
      FROM "Seller"
      WHERE "userId" = ${user.id}
      LIMIT 1
    `;

    return NextResponse.json({
      success: true,
      user,
      seller: sellers[0] ? { ...sellers[0], feePercent: getHarborFeePercent({
        foundingCrewJoinedAt: sellers[0].foundingCrewJoinedAt,
        foundingFeeStartsAt: sellers[0].foundingFeeStartsAt,
        foundingFeeEndsAt: sellers[0].foundingFeeEndsAt,
      }) } : null,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "User could not be loaded.";

    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      {
        status: message === "Unauthorized." ? 401 : 500,
      }
    );
  }
}
