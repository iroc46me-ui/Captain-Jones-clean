import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { ensureUser } from "../../../lib/ensure-user";
import { getSellerReputations, type ReputationScore } from "../../../lib/harbor-seller-reputation";

async function getCurrentSeller(databaseUrl: string) {
  const user = await ensureUser();
  const sql = neon(databaseUrl);

  const sellers = await sql`
    SELECT
      "id",
      "name"
    FROM "Seller"
    WHERE "userId" = ${user.id}
    LIMIT 1
  `;

  if (sellers.length === 0) {
    return null;
  }

  return sellers[0];
}

function unauthorizedResponse(error: unknown) {
  if (error instanceof Error && error.message === "Unauthorized.") {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  return null;
}

export async function POST(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { error: "DATABASE_URL is missing." },
        { status: 500 }
      );
    }

    const sellerRecord = await getCurrentSeller(databaseUrl);

    if (!sellerRecord) {
      return NextResponse.json(
        { error: "Seller account was not found." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const sql = neon(databaseUrl);

    if (body.action === "reactivate") {
      const { slug } = body;

      if (!slug) {
        return NextResponse.json(
          { error: "Listing slug is required." },
          { status: 400 }
        );
      }

      const listings = await sql`
        UPDATE "Listing"
        SET
          "status" = 'ACTIVE',
          "shippingRevision" = "shippingRevision" + 1,
          "updatedAt" = NOW()
        WHERE
          "slug" = ${slug}
          AND "sellerId" = ${sellerRecord.id}
          AND "status" = 'INACTIVE'
          AND "reservedUntil" IS NULL AND "reservationId" IS NULL AND "stripeCheckoutSessionId" IS NULL AND "reservedShippingQuoteId" IS NULL
        RETURNING "id", "slug", "title", "status", "sellerId", "createdAt", "updatedAt"
      `;

      if (listings.length === 0) {
        return NextResponse.json(
          { error: "Listing unavailable, already sold, or reserved for checkout." },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        listing: listings[0],
      });
    }

    const {
      title,
      slug,
      description,
      price,
      category,
      condition,
      shipping,
      imageUrl,
      imageUrls,
    } = body;

    const additionalImages = imageUrls === undefined ? [] : imageUrls;

    const isValidListingImageUrl = (value: unknown): boolean => {
      if (typeof value !== "string") return false;

      try {
        const url = new URL(value);

        return (
          url.protocol === "https:" &&
          url.hostname === "mp0rpnpfnhyvhhfy.public.blob.vercel-storage.com" &&
          url.pathname.startsWith("/listing-images/")
        );
      } catch {
        return false;
      }
    };
    if (
      imageUrl != null &&
      imageUrl !== "" &&
      !isValidListingImageUrl(imageUrl)
    ) {
      return NextResponse.json(
        { error: "Please provide a valid main photo URL." },
        { status: 400 }
      );
    }
    if (
      !Array.isArray(additionalImages) ||
      additionalImages.length > 5 ||
      additionalImages.some(
        (url: unknown) => !isValidListingImageUrl(url)
      )
    ) {
      return NextResponse.json(
        { error: "Please provide up to five valid additional photo URLs." },
        { status: 400 }
      );
    }
    if (
      !title ||
      !slug ||
      !description ||
      !price ||
      !category
    ) {
      return NextResponse.json(
        { error: "Required listing information is missing." },
        { status: 400 }
      );
    }
    const numericPrice = Number(
      String(price)
        .replace("$", "")
        .replace(",", "")
        .trim()
    );

    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return NextResponse.json(
        { error: "A valid price is required." },
        { status: 400 }
      );
    }

    const priceCents = Math.round(numericPrice * 100);

    const listings = await sql`
      INSERT INTO "Listing"
        (
          "id",
          "title",
          "slug",
          "description",
          "priceCents",
          "category",
          "condition",
          "shipping",
          "imageUrl",
          "imageUrls",
          "status",
          "sellerId",
          "createdAt",
          "updatedAt"
        )
      VALUES
        (
          gen_random_uuid()::text,
          ${title.trim()},
          ${slug.trim()},
          ${description.trim()},
          ${priceCents},
          ${category},
          ${condition || null},
          ${shipping || null},
          ${imageUrl || null},
          ARRAY(
  SELECT jsonb_array_elements_text(
    ${JSON.stringify(additionalImages)}::jsonb
  )
),
          'ACTIVE',
          ${sellerRecord.id},
          NOW(),
          NOW()
        )
      RETURNING "id", "slug", "title", "status", "sellerId", "createdAt", "updatedAt", "description", "priceCents", "category", "condition", "shipping", "imageUrl", "imageUrls"
    `;

    return NextResponse.json(
      {
        success: true,
        listing: listings[0],
      },
      { status: 201 }
    );
  } catch (error) {
    const unauthorized = unauthorizedResponse(error);

    if (unauthorized) {
      return unauthorized;
    }

    console.error("Unable to create listing:", error);

    return NextResponse.json(
      { error: "The listing could not be saved." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { error: "DATABASE_URL is missing." },
        { status: 500 }
      );
    }

    const sql = neon(databaseUrl);
    const url = new URL(request.url);

    const includeInactive =
      url.searchParams.get("includeInactive") === "true";

    if (!includeInactive) {
      const requestedSellerId = url.searchParams.get("sellerId");
      if (url.searchParams.get("directory") === "true") {
        const search = (url.searchParams.get("search") ?? "").trim();
        const requestedPage = Number(url.searchParams.get("page") ?? "1");
        const pageSize = 12;

        if (
          search.length > 120 ||
          !Number.isSafeInteger(requestedPage) ||
          requestedPage < 1 ||
          requestedPage > 100000
        ) {
          return NextResponse.json(
            { success: false, error: "Invalid directory search." },
            { status: 400 }
          );
        }

        const result = await sql`
          WITH matching AS (
            SELECT s."id", s."name", s."createdAt"
            FROM "Seller" s
            WHERE s."userId" IS NOT NULL
              AND (
                strpos(lower(s."name"), lower(${search})) > 0
                OR EXISTS (
                  SELECT 1
                  FROM "Listing" l
                  WHERE l."sellerId" = s."id"
                    AND l."status" = 'ACTIVE'
                    AND strpos(lower(l."category"), lower(${search})) > 0
                )
              )
          ),
          totals AS (
            SELECT COUNT(*)::int AS total FROM matching
          ),
          bounds AS (
            SELECT total,
              GREATEST(1, LEAST(
                ${requestedPage}::int,
                CEIL(total::numeric / ${pageSize})::int
              )) AS page
            FROM totals
          ),
          selected AS (
            SELECT m.*
            FROM matching m
            ORDER BY lower(m."name"), m."id"
            LIMIT ${pageSize}
            OFFSET (
              SELECT (page - 1) * ${pageSize} FROM bounds
            )
          ),
          cards AS (
            SELECT
              s."id",
              s."name",
              EXTRACT(YEAR FROM s."createdAt")::int AS "memberYear",
              COUNT(l."id")::int AS "activeListings"
            FROM selected s
            LEFT JOIN "Listing" l
              ON l."sellerId" = s."id"
              AND l."status" = 'ACTIVE'
            GROUP BY s."id", s."name", s."createdAt"
          )
          SELECT
            b.total,
            b.page,
            COALESCE(
              (
                SELECT jsonb_agg(
                  to_jsonb(c)
                  ORDER BY lower(c."name"), c."id"
                )
                FROM cards c
              ),
              '[]'::jsonb
            ) AS sellers
          FROM bounds b
        `;

        const total = Number(result[0]?.total ?? 0);
        const page = Number(result[0]?.page ?? 1);
        const sellers = (result[0]?.sellers ?? []) as {
          id: string;
          name: string;
          memberYear: number;
          activeListings: number;
        }[];

        let scores = new Map<string, ReputationScore>();
        try {
          scores = await getSellerReputations(
            sql, sellers.map((seller) => seller.id)
          );
        } catch {
          console.error("Directory reputation retrieval failed.");
        }

        return NextResponse.json(
          {
            success: true,
            sellers: sellers.map((seller) => ({
              ...seller,
              reputation: scores.get(seller.id) ?? null,
            })),
            total,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(total / pageSize)),
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      if (url.searchParams.get("marketplace") === "true") {
        const search = (url.searchParams.get("search") ?? "").trim();
        const category = (url.searchParams.get("category") ?? "").trim();
        const condition = (url.searchParams.get("condition") ?? "").trim();
        const requestedPage = Number(url.searchParams.get("page") ?? "1");
        const pageSize = 24;

        const minRaw = url.searchParams.get("minPrice") ?? "";
        const maxRaw = url.searchParams.get("maxPrice") ?? "";

        const parsePrice = (value: string) =>
          value === "" ? null : Math.round(Number(value) * 100);

        const minPrice = parsePrice(minRaw);
        const maxPrice = parsePrice(maxRaw);

        const validPrice = (value: number | null) =>
          value === null ||
          (Number.isSafeInteger(value) &&
            value >= 0 &&
            value <= 2147483647);

        if (
          search.length > 160 ||
          (requestedSellerId !== null &&
            (requestedSellerId.trim().length === 0 ||
              requestedSellerId.length > 128)) ||
          category.length > 100 ||
          condition.length > 100 ||
          !Number.isSafeInteger(requestedPage) ||
          requestedPage < 1 ||
          requestedPage > 100000 ||
          !validPrice(minPrice) ||
          !validPrice(maxPrice) ||
          (minPrice !== null &&
            maxPrice !== null &&
            minPrice > maxPrice)
        ) {
          return NextResponse.json(
            { success: false, error: "Invalid marketplace filters." },
            { status: 400 }
          );
        }

        const words = search.toLowerCase().split(/\s+/).filter(Boolean);

        const result = await sql`
          WITH matching AS (
            SELECT l."id", l."createdAt"
            FROM "Listing" l
            JOIN "Seller" s ON s."id" = l."sellerId"
            WHERE l."status" = 'ACTIVE'
              AND (${requestedSellerId}::text IS NULL
                OR l."sellerId" = ${requestedSellerId})
              AND (${category} = '' OR l."category" = ${category})
              AND (${condition} = '' OR trim(l."condition") = ${condition})
              AND (${minPrice}::int IS NULL
                OR l."priceCents" >= ${minPrice}::int)
              AND (${maxPrice}::int IS NULL
                OR l."priceCents" <= ${maxPrice}::int)
              AND NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(
                  ${JSON.stringify(words)}::jsonb
                ) AS terms(word)
                WHERE strpos(
                  lower(concat_ws(
                    ' ',
                    l."title",
                    l."category",
                    s."name",
                    'New Listing',
                    l."description"
                  )),
                  terms.word
                ) = 0
              )
          ),
          totals AS (
            SELECT COUNT(*)::int AS total FROM matching
          ),
          bounds AS (
            SELECT total,
              GREATEST(1, LEAST(
                ${requestedPage}::int,
                CEIL(total::numeric / ${pageSize})::int
              )) AS page
            FROM totals
          ),
          selected AS (
            SELECT m."id"
            FROM matching m
            ORDER BY m."createdAt" DESC, m."id"
            LIMIT ${pageSize}
            OFFSET (
              SELECT (page - 1) * ${pageSize} FROM bounds
            )
          ),
          cards AS (
            SELECT
              l."id",
              l."slug",
              l."title",
              l."description",
              l."priceCents",
              l."category",
              l."condition",
              l."shipping",
              l."imageUrl",
              l."status",
              l."createdAt",
              l."sellerId",
              s."name" AS "seller"
            FROM selected p
            JOIN "Listing" l ON l."id" = p."id"
            JOIN "Seller" s ON s."id" = l."sellerId"
          )
          SELECT
            b.total,
            b.page,
            COALESCE(
              (
                SELECT jsonb_agg(
                  to_jsonb(c)
                  ORDER BY c."createdAt" DESC, c."id"
                )
                FROM cards c
              ),
              '[]'::jsonb
            ) AS listings,
            COALESCE(
              (
                SELECT jsonb_agg(v.condition ORDER BY v.condition)
                FROM (
                  SELECT DISTINCT trim("condition") AS condition
                  FROM "Listing"
                  WHERE "status" = 'ACTIVE'
                    AND trim("condition") <> ''
                ) v
              ),
              '[]'::jsonb
            ) AS conditions
          FROM bounds b
        `;

        const total = Number(result[0]?.total ?? 0);
        const page = Number(result[0]?.page ?? 1);

        return NextResponse.json(
          {
            success: true,
            listings: result[0]?.listings ?? [],
            conditions: result[0]?.conditions ?? [],
            seller: requestedSellerId
              ? (await sql`
                  SELECT "id", "name", "harborArtworkId"
                  FROM "Seller"
                  WHERE "id" = ${requestedSellerId}
                  LIMIT 1
                `)[0] ?? null
              : null,
            total,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(total / pageSize)),
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      const requestedSlug = url.searchParams.get("slug");
      const freshOnly = url.searchParams.get("fresh") === "true";

      if (
        requestedSlug !== null &&
        (requestedSlug.trim().length === 0 ||
          requestedSlug.length > 512)
      ) {
        return NextResponse.json(
          { success: false, error: "Invalid listing slug." },
          { status: 400 }
        );
      }

      const publicLimit = requestedSlug !== null
        ? 1
        : freshOnly ? 5 : 24;

      const publicSellers = requestedSellerId
        ? await sql`
            SELECT "id", "name", "harborArtworkId"
            FROM "Seller"
            WHERE "id" = ${requestedSellerId}
            LIMIT 1
          `
        : [];
      const listings = await sql`
        SELECT
          l."id",
          l."slug",
          l."title",
          l."description",
          l."priceCents",
          l."category",
          l."condition",
          l."shipping",
          l."imageUrl",
          l."imageUrls",
          l."status",
l."createdAt",
l."sellerId",
s."name" AS "seller"
        FROM "Listing" l
        JOIN "Seller" s
          ON s."id" = l."sellerId"
        WHERE l."status" = 'ACTIVE'
          AND (${requestedSellerId}::text IS NULL
            OR l."sellerId" = ${requestedSellerId})
          AND (${requestedSlug}::text IS NULL
            OR l."slug" = ${requestedSlug})
        ORDER BY l."createdAt" DESC, l."id"
        LIMIT ${publicLimit}::int
      `;

      return NextResponse.json({
        success: true,
        listings,
        seller: publicSellers[0] ?? null,
      });
    }

    const sellerRecord = await getCurrentSeller(databaseUrl);

    if (!sellerRecord) {
      return NextResponse.json(
        { error: "Seller account was not found." },
        { status: 403 }
      );
    }

    const listings = await sql`
      SELECT
        l."id",
        l."slug",
        l."title",
        l."description",
        l."priceCents",
        l."category",
        l."condition",
        l."shipping",
        l."imageUrl",
        l."imageUrls",
        l."status",
        l."createdAt",
        s."name" AS "seller"
      FROM "Listing" l
      JOIN "Seller" s
        ON s."id" = l."sellerId"
      WHERE l."sellerId" = ${sellerRecord.id}
      ORDER BY l."createdAt" DESC
    `;

    return NextResponse.json({
      success: true,
      listings,
    });
  } catch (error) {
    const unauthorized = unauthorizedResponse(error);

    if (unauthorized) {
      return unauthorized;
    }

    console.error("Unable to load listings:", error);

    return NextResponse.json(
      { error: "Listings could not be loaded." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { error: "DATABASE_URL is missing." },
        { status: 500 }
      );
    }

    const sellerRecord = await getCurrentSeller(databaseUrl);

    if (!sellerRecord) {
      return NextResponse.json(
        { error: "Seller account was not found." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { slug } = body;

    if (!slug) {
      return NextResponse.json(
        { error: "Listing slug is required." },
        { status: 400 }
      );
    }

    const sql = neon(databaseUrl);

    const listings = await sql`
      SELECT
        l."id",
        l."slug",
        l."title",
        l."description",
        l."priceCents",
        l."category",
        l."condition",
        l."shipping",
        l."imageUrl",
        l."imageUrls",
        l."status",
        l."createdAt",
        s."name" AS "seller"
      FROM "Listing" l
      JOIN "Seller" s
        ON s."id" = l."sellerId"
      WHERE
        l."slug" = ${slug}
        AND l."sellerId" = ${sellerRecord.id}
      LIMIT 1
    `;

    if (listings.length === 0) {
      return NextResponse.json(
        { error: "Listing not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      listing: listings[0],
    });
  } catch (error) {
    const unauthorized = unauthorizedResponse(error);

    if (unauthorized) {
      return unauthorized;
    }

    console.error("Unable to load listing:", error);

    return NextResponse.json(
      { error: "Listing could not be loaded." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { error: "DATABASE_URL is missing." },
        { status: 500 }
      );
    }

    const sellerRecord = await getCurrentSeller(databaseUrl);

    if (!sellerRecord) {
      return NextResponse.json(
        { error: "Seller account was not found." },
        { status: 403 }
      );
    }

    const body = await request.json();

    const {
  slug,
  title,
  price,
  category,
  condition,
  description,
  shipping,
  imageUrl,
  imageUrls,
} = body;

const photosProvided =
  imageUrl !== undefined || imageUrls !== undefined;

if (photosProvided) {
  const isValidPhotoUrl = (value: unknown): boolean => {
    if (typeof value !== "string") return false;

    try {
      const url = new URL(value);

      return (
        url.protocol === "https:" &&
        url.hostname ===
          "mp0rpnpfnhyvhhfy.public.blob.vercel-storage.com" &&
        url.pathname.startsWith("/listing-images/")
      );
    } catch {
      return false;
    }
  };

  if (
    typeof imageUrl !== "string" ||
    !isValidPhotoUrl(imageUrl) ||
    !Array.isArray(imageUrls) ||
    imageUrls.length > 5 ||
    imageUrls.some(
      (url: unknown) => !isValidPhotoUrl(url)
    )
  ) {
    return NextResponse.json(
      { error: "Please provide one main photo and up to five valid additional photos." },
      { status: 400 }
    );
  }
}

    if (
      !slug ||
      !title ||
      !price ||
      !category ||
      !description
    ) {
      return NextResponse.json(
        { error: "Required listing information is missing." },
        { status: 400 }
      );
    }

    const numericPrice = Number(
      String(price)
        .replace("$", "")
        .replace(",", "")
        .trim()
    );

    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return NextResponse.json(
        { error: "A valid price is required." },
        { status: 400 }
      );
    }

    const priceCents = Math.round(numericPrice * 100);
    const sql = neon(databaseUrl);

    const listings = await sql`
      UPDATE "Listing"
      SET
        "title" = ${title.trim()},
        "description" = ${description.trim()},
        "priceCents" = ${priceCents},
        "category" = ${category},
        "condition" = ${condition || null},
        "shipping" = ${shipping || null},
"imageUrl" = CASE
  WHEN ${photosProvided}
  THEN ${imageUrl ?? null}
  ELSE "imageUrl"
END,
"imageUrls" = CASE
  WHEN ${photosProvided}
  THEN ARRAY(
  SELECT jsonb_array_elements_text(
    ${JSON.stringify(imageUrls ?? [])}::jsonb
  )
)::text[]
  ELSE "imageUrls"
END,
"shippingRevision" = "shippingRevision" + 1,
"updatedAt" = NOW()
      WHERE
        "slug" = ${slug}
        AND "sellerId" = ${sellerRecord.id}
        AND "status" IN ('ACTIVE', 'INACTIVE')
        AND "reservedUntil" IS NULL AND "reservationId" IS NULL AND "stripeCheckoutSessionId" IS NULL AND "reservedShippingQuoteId" IS NULL
      RETURNING "id", "slug", "title", "status", "sellerId", "createdAt", "updatedAt", "description", "priceCents", "category", "condition", "shipping", "imageUrl", "imageUrls"
    `;

    if (listings.length === 0) {
      return NextResponse.json(
        { error: "Listing unavailable, already sold, or reserved for checkout." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      listing: listings[0],
    });
  } catch (error) {
    const unauthorized = unauthorizedResponse(error);

    if (unauthorized) {
      return unauthorized;
    }

    console.error("Unable to update listing:", error);

    return NextResponse.json(
      { error: "The listing could not be updated." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
      return NextResponse.json(
        { error: "DATABASE_URL is missing." },
        { status: 500 }
      );
    }

    const sellerRecord = await getCurrentSeller(databaseUrl);

    if (!sellerRecord) {
      return NextResponse.json(
        { error: "Seller account was not found." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { slug } = body;

    if (!slug) {
      return NextResponse.json(
        { error: "Listing slug is required." },
        { status: 400 }
      );
    }

    const sql = neon(databaseUrl);

    const listings = await sql`
      UPDATE "Listing"
      SET
        "status" = 'INACTIVE',
        "shippingRevision" = "shippingRevision" + 1,
        "updatedAt" = NOW()
      WHERE
        "slug" = ${slug}
        AND "sellerId" = ${sellerRecord.id}
        AND "status" = 'ACTIVE'
        AND "reservedUntil" IS NULL AND "reservationId" IS NULL AND "stripeCheckoutSessionId" IS NULL AND "reservedShippingQuoteId" IS NULL
      RETURNING "id", "slug", "title", "status", "sellerId", "createdAt", "updatedAt"
    `;

    if (listings.length === 0) {
      return NextResponse.json(
        { error: "Listing unavailable, already sold, or reserved for checkout." },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      listing: listings[0],
    });
  } catch (error) {
    const unauthorized = unauthorizedResponse(error);

    if (unauthorized) {
      return unauthorized;
    }

    console.error("Unable to deactivate listing:", error);

    return NextResponse.json(
      { error: "The listing could not be deactivated." },
      { status: 500 }
    );
  }
}