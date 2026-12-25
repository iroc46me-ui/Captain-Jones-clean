import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { ensureUser } from "../../../lib/ensure-user";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await ensureUser();
    const sql = neon(process.env.DATABASE_URL!);
    const rows = await sql`
      SELECT i."id", l."title" AS "listingTitle",
        COUNT(m."id")::int AS "unreadCount",
        MAX(m."createdAt") AS "latestAt",
        CASE WHEN i."buyerUserId" = ${user.id}
          THEN 'buyer' ELSE 'seller' END AS "scope"
      FROM "InquiryMessage" m
      JOIN "Inquiry" i ON i."id" = m."inquiryId"
      JOIN "Seller" s ON s."id" = i."sellerId"
      JOIN "Listing" l ON l."id" = i."listingId"
      WHERE m."readAt" IS NULL
        AND (
          (i."buyerUserId" = ${user.id}
            AND m."senderType" = 'SELLER')
          OR
          (s."userId" = ${user.id}
            AND m."senderType" = 'BUYER')
        )
        AND i."buyerUserId" IS DISTINCT FROM s."userId"
      GROUP BY i."id", l."title", i."buyerUserId"
      ORDER BY MAX(m."createdAt") DESC
    `;
    return NextResponse.json({
      success: true,
      unreadCount: rows.reduce(
        (sum, row) => sum + Number(row.unreadCount), 0
      ),
      conversations: rows,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ success: false }, {
      status: error instanceof Error &&
        error.message === "Unauthorized." ? 401 : 500
    });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await ensureUser();
    const { inquiryId, messageIds } = await request.json();
    if (typeof inquiryId !== "string" ||
        !Array.isArray(messageIds) ||
        messageIds.length > 500 ||
        !messageIds.every(id => typeof id === "string")) {
      return NextResponse.json({ success: false }, { status: 400 });
    }
    const sql = neon(process.env.DATABASE_URL!);
    await sql`
      UPDATE "InquiryMessage" m
      SET "readAt" = NOW()
      FROM "Inquiry" i, "Seller" s
      WHERE m."inquiryId" = i."id"
        AND i."sellerId" = s."id"
        AND i."id" = ${inquiryId}
        AND m."id" = ANY(${messageIds}::text[])
        AND m."readAt" IS NULL
        AND i."buyerUserId" IS DISTINCT FROM s."userId"
        AND (
          (i."buyerUserId" = ${user.id}
            AND m."senderType" = 'SELLER')
          OR
          (s."userId" = ${user.id}
            AND m."senderType" = 'BUYER')
        )
    `;
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false }, {
      status: error instanceof Error &&
        error.message === "Unauthorized." ? 401 : 500
    });
  }
}
