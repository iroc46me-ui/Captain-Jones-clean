
import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { getHarborFeePercent } from "../../../lib/harbor-fees";
import { ensureUser } from "../../../lib/ensure-user";
import { getHarborArtwork } from "../../../lib/harbor-artwork";

export async function GET() {
  try {
    const user = await ensureUser();

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      throw new Error("DATABASE_URL is not configured.");
    }

    const sql = neon(databaseUrl);

    const sellers = await sql`
      SELECT "id", "name", "foundingCrewJoinedAt", "foundingFeeStartsAt", "foundingFeeEndsAt", "harborArtworkId"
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

export async function PATCH(request: Request) {
  try {
    const user = await ensureUser();

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("Database configuration unavailable.");
    }

    const body = await request.json().catch(() => null);
    const artworkId = body?.harborArtworkId;

    if (
      typeof artworkId !== "string" ||
      (artworkId !== "standard" && !getHarborArtwork(artworkId))
    ) {
      return NextResponse.json(
        { success: false, error: "Choose an approved Harbor environment." },
        { status: 400 }
      );
    }

    const sql = neon(databaseUrl);

    const sellers = await sql`
      UPDATE "Seller"
      SET
        "harborArtworkId" = ${artworkId},
        "updatedAt" = NOW()
      WHERE "userId" = ${user.id}
      RETURNING "id", "harborArtworkId"
    `;

    if (sellers.length !== 1) {
      return NextResponse.json(
        { success: false, error: "Seller account not found." },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      seller: sellers[0],
    });
  } catch (error) {
    const unauthorized =
      error instanceof Error && error.message === "Unauthorized.";

    return NextResponse.json(
      {
        success: false,
        error: unauthorized
          ? "Unauthorized."
          : "Harbor selection could not be saved.",
      },
      { status: unauthorized ? 401 : 500 }
    );
  }
}
