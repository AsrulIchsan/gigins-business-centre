/**
 * API /api/hub/summary
 * Returns live per-business metrics from Neon Postgres (no mock/dummy numbers).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;
    const { searchParams } = new URL(request.url);
    const filterSlug = searchParams.get("businessSlug") || "";

    const businesses = await prisma.business.findMany({
      where: {
        isActive: true,
        ...(filterSlug ? { slug: filterSlug } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        slug: true,
        name: true,
        type: true,
      },
    });

    const visibleBusinesses = businesses.filter(
      (b) => isOwner || canAccessBusiness(session, b.slug)
    );

    // Compute start of today in WIB (UTC+7) so Vercel UTC runtime matches Indramayu local date
    const now = new Date();
    const wibMs = now.getTime() + 7 * 60 * 60 * 1000;
    const wibDate = new Date(wibMs);
    wibDate.setUTCHours(0, 0, 0, 0);
    const startOfToday = new Date(wibDate.getTime() - 7 * 60 * 60 * 1000);

    const summaries = await Promise.all(
      visibleBusinesses.map(async (biz) => {
        const [stockRows, salesAgg, activeUsers, lastAct] = await Promise.all([
          prisma.$queryRaw<
            Array<{
              product_count: number;
              total_stock_value: string;
              low_stock_count: number;
              neg_stock_count: number;
            }>
          >`
            SELECT
              COUNT(*)::int AS product_count,
              COALESCE(SUM(t.stock_value), 0)::numeric(18,2)::text AS total_stock_value,
              COUNT(*) FILTER (WHERE t.total_qty <= t."minStock" AND t.total_qty > 0)::int AS low_stock_count,
              COUNT(*) FILTER (WHERE t.total_qty < 0)::int AS neg_stock_count
            FROM (
              SELECT
                p.id,
                p."minStock",
                COALESCE(SUM(b.quantity), 0) AS total_qty,
                COALESCE(SUM(b.quantity * b."buyPrice"), 0) AS stock_value
              FROM "Product" p
              LEFT JOIN "ProductBatch" b ON b."productId" = p.id
              WHERE p."businessId" = ${biz.id} AND p."isActive" = true
              GROUP BY p.id, p."minStock"
            ) t
          `,
          prisma.sale.aggregate({
            where: {
              businessId: biz.id,
              status: "COMPLETED",
              createdAt: { gte: startOfToday },
            },
            _sum: { totalAmount: true },
            _count: { id: true },
          }),
          prisma.userBusinessAccess.count({
            where: {
              businessId: biz.id,
              user: { isActive: true, role: { not: "DEVELOPER" } },
            },
          }),
          prisma.activityLog.findFirst({
            where: { businessId: biz.id },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true },
          }),
        ]);

        const s = stockRows[0] || {
          product_count: 0,
          total_stock_value: "0",
          low_stock_count: 0,
          neg_stock_count: 0,
        };

        return {
          id: biz.id,
          slug: biz.slug,
          name: biz.name,
          type: biz.type,
          productCount: Number(s.product_count || 0),
          totalStockValue: Number(s.total_stock_value || 0),
          lowStockCount: Number(s.low_stock_count || 0) + Number(s.neg_stock_count || 0),
          todayRevenue: Number(salesAgg._sum.totalAmount || 0),
          todayTransactions: Number(salesAgg._count.id || 0),
          activeUsers,
          lastActivityAt: lastAct?.createdAt?.toISOString() || null,
        };
      })
    );

    const totalUsers = isOwner
      ? await prisma.user.count({ where: { isActive: true, role: { not: "DEVELOPER" } } })
      : summaries.reduce((max, s) => Math.max(max, s.activeUsers), 0);

    return NextResponse.json({
      success: true,
      businesses: summaries,
      totals: {
        revenue: summaries.reduce((sum, s) => sum + s.todayRevenue, 0),
        transactions: summaries.reduce((sum, s) => sum + s.todayTransactions, 0),
        lowStock: summaries.reduce((sum, s) => sum + s.lowStockCount, 0),
        products: summaries.reduce((sum, s) => sum + s.productCount, 0),
        activeUsers: totalUsers,
      },
    });
  } catch (error: any) {
    console.error("[API Hub Summary Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat ringkasan platform." },
      { status: 500 }
    );
  }
}
