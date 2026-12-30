/**
 * API /api/store/products
 * Public read-only catalog endpoint for Apotik Tamansari Webstore (/store).
 * Strictly exposes retail fields only — NEVER returns buyPrice, HPP, cost, margin, or supplier data.
 * Only lists active products with positive stock (> 0).
 */

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const RX_CATEGORIES = new Set([
  "ANTIBIOTIK",
  "KARDIOVASKULAR",
  "ANTI DIABETIK",
  "KORTIKOSTEROID",
  "ANTI LIPID",
  "ANTI VIRUS",
  "ANTI FUNGI",
  "DIURETIK",
  "NEUROPATI",
  "SALURAN KEMIH",
  "RHEUMATOID-GOUT",
  "ANTI MIGREN",
  "ANTI VERTIGO",
  "SALEP MATA",
  "ANTI FIBRINOLITIK",
]);

function mapCategoryKey(category: string): "BEBAS" | "LAMBUNG" | "VITAMIN" | "ALERGI" | "HERBAL" | "ALKES" {
  const c = category.toUpperCase();
  if (c.includes("CERNA") || c.includes("DIARE") || c.includes("EMETIK")) return "LAMBUNG";
  if (c.includes("VITAMIN")) return "VITAMIN";
  if (c.includes("HISTAMIN") || c.includes("TOPIKAL") || c.includes("FUNGI") || c.includes("MATA") || c.includes("TELINGA")) return "ALERGI";
  if (c.includes("HERBAL") || c.includes("MADU")) return "HERBAL";
  if (c.includes("ALKES") || c.includes("KONTRASEPSI")) return "ALKES";
  return "BEBAS";
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";
    const q = (searchParams.get("q") || "").trim();
    const categoryFilter = (searchParams.get("category") || "").trim();

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });
    if (!business) {
      return NextResponse.json({ success: true, total: 0, categories: [], products: [] });
    }

    const searchClause = q
      ? Prisma.sql`AND (
          p.name ILIKE ${`%${q}%`}
          OR COALESCE(p."genericName", '') ILIKE ${`%${q}%`}
          OR COALESCE(c.name, '') ILIKE ${`%${q}%`}
          OR EXISTS (
            SELECT 1 FROM "ProductBarcode" pb2
            WHERE pb2."productId" = p.id AND pb2.barcode ILIKE ${`%${q}%`}
          )
        )`
      : Prisma.empty;

    const categoryClause =
      categoryFilter && categoryFilter !== "ALL"
        ? Prisma.sql`AND UPPER(COALESCE(c.name, 'Umum')) = UPPER(${categoryFilter})`
        : Prisma.empty;

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        genericName: string | null;
        category: string;
        barcode: string | null;
        unitName: string;
        sellPrice: number;
        totalStock: number;
        hasImage: boolean;
        imageUpdatedAtMs: number | null;
      }>
    >(Prisma.sql`
      SELECT
        p.id,
        p.name,
        p."genericName",
        COALESCE(c.name, 'Umum') AS category,
        bc.barcode,
        COALESCE(pu.unit_name, 'Pcs') AS "unitName",
        COALESCE(pu.sell_price, 0)::float8 AS "sellPrice",
        COALESCE(stk.total_qty, 0)::float8 AS "totalStock",
        (pi."productId" IS NOT NULL) AS "hasImage",
        CASE
          WHEN pi."updatedAt" IS NOT NULL
          THEN (EXTRACT(EPOCH FROM pi."updatedAt") * 1000)::float8
          ELSE NULL
        END AS "imageUpdatedAtMs"
      FROM "Product" p
      LEFT JOIN "ProductCategory" c ON c.id = p."categoryId"
      LEFT JOIN "ProductImage" pi ON pi."productId" = p.id
      LEFT JOIN LATERAL (
        SELECT barcode FROM "ProductBarcode" WHERE "productId" = p.id LIMIT 1
      ) bc ON true
      LEFT JOIN LATERAL (
        SELECT u.name AS unit_name, pu2."sellPrice" AS sell_price
        FROM "ProductUnit" pu2
        JOIN "Unit" u ON u.id = pu2."unitId"
        WHERE pu2."productId" = p.id
        ORDER BY pu2."isBaseUnit" DESC, pu2."conversionFactor" ASC
        LIMIT 1
      ) pu ON true
      LEFT JOIN LATERAL (
        SELECT SUM(b.quantity) AS total_qty
        FROM "ProductBatch" b
        WHERE b."productId" = p.id
      ) stk ON true
      WHERE p."businessId" = ${business.id}
        AND p."isActive" = true
        AND COALESCE(stk.total_qty, 0) > 0
        ${searchClause}
        ${categoryClause}
      ORDER BY p.name ASC
    `);

    const catCounts = new Map<string, number>();
    const products = rows.map((r) => {
      const catName = r.category || "Umum";
      catCounts.set(catName, (catCounts.get(catName) || 0) + 1);
      const isRx = RX_CATEGORIES.has(catName.toUpperCase());
      return {
        id: r.id,
        name: r.name,
        genericName: r.genericName || r.barcode || "",
        category: catName,
        categoryKey: mapCategoryKey(catName),
        price: Number(r.sellPrice || 0),
        unit: r.unitName || "Pcs",
        stock: Number(r.totalStock || 0),
        prescriptionRequired: isRx,
        indication: isRx
          ? "Obat golongan resep / konsultasikan dengan apoteker sebelum penggunaan."
          : "Tersedia langsung di Apotik Tamansari. Hubungi apoteker via WhatsApp untuk info aturan pakai.",
        dosage: "Ikuti petunjuk pada kemasan atau sesuai anjuran dokter/apoteker Apotik Tamansari.",
        bpom: r.barcode ? `SKU: ${r.barcode}` : "-",
        imageUrl: r.hasImage
          ? `/api/store/product-image/${r.id}?v=${Math.floor(Number(r.imageUpdatedAtMs || 0))}`
          : null,
        rating: 0,
        soldCount: 0,
        colorTheme: isRx ? "rose" : "emerald",
      };
    });

    const categories = Array.from(catCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], "id"))
      .map(([name, count]) => ({ name, count }));

    return NextResponse.json(
      {
        success: true,
        source: "database",
        total: products.length,
        categories,
        products,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
        },
      }
    );
  } catch (error: any) {
    console.error("[API Store Products GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat katalog webstore." },
      { status: 500 }
    );
  }
}
