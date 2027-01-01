/**
 * API /api/laporan/fast-moving
 * Real Neon Postgres aggregation of top-selling (fast-moving) products from COMPLETED sales.
 * - Uses SaleItem * ProductUnit.conversionFactor so multi-unit sales normalize cleanly to base unit.
 * - Auth + business isolation + subscription check. No HPP / buyPrice / profit margin exposed.
 */

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
};

interface RawFastMovingRow {
  productId: string;
  productName: string;
  categoryName: string | null;
  baseUnit: string | null;
  totalQtySold: string | number;
  totalRevenue: string | number;
  txCount: string | number;
  currentStock: string | number;
  minStock: string | number;
  lastSoldAt: Date | string | null;
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const isOwner = isOwnerOrDevRole(session.user.platformRole);

    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak ke data bisnis ini." },
        { status: 403 }
      );
    }

    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const daysParam = parseInt(searchParams.get("days") || "30", 10);
    const days = Number.isFinite(daysParam) ? Math.min(365, Math.max(1, daysParam)) : 30;
    const limitParam = parseInt(searchParams.get("limit") || "50", 10);
    const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(1, limitParam)) : 50;

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true, name: true, slug: true },
    });
    if (!business) {
      return NextResponse.json(
        { success: true, items: [], days, activeDays: 0, totalSalesInPeriod: 0 },
        { headers: NO_CACHE_HEADERS }
      );
    }

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [statsRows, rows] = await Promise.all([
      prisma.$queryRaw<Array<{ txCount: bigint | number; firstSaleAt: Date | null }>>(Prisma.sql`
        SELECT
          COUNT(*)::int AS "txCount",
          MIN(s."createdAt") AS "firstSaleAt"
        FROM "Sale" s
        WHERE s."businessId" = ${business.id}
          AND s.status = 'COMPLETED'
          AND s."createdAt" >= ${since}
      `),
      prisma.$queryRaw<RawFastMovingRow[]>(Prisma.sql`
        WITH sold AS (
          SELECT
            si."productId",
            SUM(si.quantity * COALESCE(pu."conversionFactor", 1)) AS "totalQtySold",
            SUM(si.subtotal) AS "totalRevenue",
            COUNT(DISTINCT si."saleId")::int AS "txCount",
            MAX(s."createdAt") AS "lastSoldAt"
          FROM "SaleItem" si
          INNER JOIN "Sale" s ON s.id = si."saleId"
          LEFT JOIN "ProductUnit" pu ON pu.id = si."productUnitId"
          WHERE s."businessId" = ${business.id}
            AND s.status = 'COMPLETED'
            AND s."createdAt" >= ${since}
          GROUP BY si."productId"
        ),
        stock AS (
          SELECT
            pb."productId",
            SUM(pb.quantity) AS "currentStock"
          FROM "ProductBatch" pb
          GROUP BY pb."productId"
        )
        SELECT
          p.id AS "productId",
          p.name AS "productName",
          c.name AS "categoryName",
          bu.name AS "baseUnit",
          sold."totalQtySold",
          sold."totalRevenue",
          sold."txCount",
          COALESCE(stock."currentStock", 0) AS "currentStock",
          COALESCE(p."minStock", 0) AS "minStock",
          sold."lastSoldAt"
        FROM sold
        INNER JOIN "Product" p ON p.id = sold."productId"
        LEFT JOIN "ProductCategory" c ON c.id = p."categoryId"
        LEFT JOIN LATERAL (
          SELECT u.name AS name
          FROM "ProductUnit" pu2
          INNER JOIN "Unit" u ON u.id = pu2."unitId"
          WHERE pu2."productId" = p.id
          ORDER BY pu2."isBaseUnit" DESC, pu2."conversionFactor" ASC
          LIMIT 1
        ) bu ON true
        LEFT JOIN stock ON stock."productId" = p.id
        ORDER BY sold."totalQtySold" DESC, sold."totalRevenue" DESC
        LIMIT ${limit}
      `),
    ]);

    const txTotal = Number(statsRows[0]?.txCount || 0);
    const firstSaleAt = statsRows[0]?.firstSaleAt ? new Date(statsRows[0].firstSaleAt) : null;
    const rawSpanDays = firstSaleAt
      ? Math.max(1, Math.ceil((Date.now() - firstSaleAt.getTime()) / (24 * 60 * 60 * 1000)))
      : 0;
    // Divide by real active span within the selected window so fresh stores get accurate daily run-rates
    const activeDays = txTotal > 0 ? Math.min(days, rawSpanDays) : 0;

    const items = rows.map((r) => {
      const totalQtySold = Number(r.totalQtySold || 0);
      const totalRevenue = Math.round(Number(r.totalRevenue || 0));
      const currentStock = Number(r.currentStock || 0);
      const minStock = Number(r.minStock || 0);
      const divisor = activeDays > 0 ? activeDays : days;
      const avgDaily = Math.round((totalQtySold / divisor) * 10) / 10;
      const stockCoverageDays =
        avgDaily > 0 ? Math.max(0, Math.floor(currentStock / avgDaily)) : null;
      const targetStock14Days = Math.ceil(avgDaily * 14);
      const recommendedRestockQty = Math.max(0, targetStock14Days - currentStock);

      return {
        productId: r.productId,
        productName: r.productName,
        category: r.categoryName || "-",
        baseUnit: r.baseUnit || "Pcs",
        totalQtySold: Math.round(totalQtySold * 100) / 100,
        totalRevenue,
        txCount: Number(r.txCount || 0),
        avgDaily,
        currentStock: Math.round(currentStock * 100) / 100,
        minStock,
        stockCoverageDays,
        recommendedRestockQty,
        lastSoldAt: r.lastSoldAt ? new Date(r.lastSoldAt).toISOString() : null,
      };
    });

    return NextResponse.json(
      {
        success: true,
        businessSlug: business.slug,
        days,
        activeDays,
        totalSalesInPeriod: txTotal,
        items,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    console.error("[API Fast-Moving GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat analisis obat laris." },
      { status: 500 }
    );
  }
}
