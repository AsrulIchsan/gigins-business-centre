/**
 * API /api/balance-sheet
 * OWNER-only real Balance Sheet (Neraca Keuangan) backed by Neon Postgres:
 * - Persediaan: live SUM(quantity * buyPrice) from ProductBatch (active products)
 * - Hutang PBF & Pembayaran PBF: live aggregates from Purchase
 * - Kas / Bank / Piutang / Laba Berjalan: live cumulative aggregates from Sale, SaleItem, SalePayment, OperatingExpense
 * - Saldo Awal (Kas, Bank, Piutang, Konsinyasi, Hutang Lain, Modal Disetor, Laba Ditahan): persisted per business in AppSetting
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const openingBalanceSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).optional(),
  asOfDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  openingCash: z.number().min(0).max(100_000_000_000).default(0),
  openingBank: z.number().min(0).max(100_000_000_000).default(0),
  openingReceivables: z.number().min(0).max(100_000_000_000).default(0),
  openingConsignmentLiability: z.number().min(0).max(100_000_000_000).default(0),
  openingOtherPayables: z.number().min(0).max(100_000_000_000).default(0),
  paidInCapital: z.number().min(0).max(100_000_000_000).default(0),
  retainedEarnings: z.number().min(-100_000_000_000).max(100_000_000_000).default(0),
  notes: z.string().max(1000).optional(),
});

interface OpeningBalances {
  asOfDate: string;
  openingCash: number;
  openingBank: number;
  openingReceivables: number;
  openingConsignmentLiability: number;
  openingOtherPayables: number;
  paidInCapital: number;
  retainedEarnings: number;
  notes: string;
  isConfigured: boolean;
  updatedAt: string | null;
}

function getSettingKey(businessSlug: string): string {
  return `balance_sheet_opening:${businessSlug}`;
}

function defaultOpeningBalances(): OpeningBalances {
  return {
    asOfDate: new Date().toISOString().slice(0, 10),
    openingCash: 0,
    openingBank: 0,
    openingReceivables: 0,
    openingConsignmentLiability: 0,
    openingOtherPayables: 0,
    paidInCapital: 0,
    retainedEarnings: 0,
    notes: "",
    isConfigured: false,
    updatedAt: null,
  };
}

function parseOpeningBalances(raw: string | null | undefined, updatedAt?: Date | null): OpeningBalances {
  const base = defaultOpeningBalances();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw);
    return {
      asOfDate: typeof parsed.asOfDate === "string" ? parsed.asOfDate : base.asOfDate,
      openingCash: Number(parsed.openingCash) || 0,
      openingBank: Number(parsed.openingBank) || 0,
      openingReceivables: Number(parsed.openingReceivables) || 0,
      openingConsignmentLiability: Number(parsed.openingConsignmentLiability) || 0,
      openingOtherPayables: Number(parsed.openingOtherPayables) || 0,
      paidInCapital: Number(parsed.paidInCapital) || 0,
      retainedEarnings: Number(parsed.retainedEarnings) || 0,
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
      isConfigured: true,
      updatedAt: updatedAt ? updatedAt.toISOString() : null,
    };
  } catch {
    return base;
  }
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
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: Neraca Keuangan hanya untuk role OWNER." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true, name: true, slug: true },
    });

    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan." },
        { status: 404 }
      );
    }

    const settingKey = getSettingKey(business.slug);

    const [openingRow, inventoryRows, purchases, sales, expenseAgg] = await Promise.all([
      prisma.appSetting.findUnique({
        where: { key: settingKey },
      }),
      prisma.$queryRaw<
        Array<{
          batch_count: number;
          total_cost_value: number;
          total_qty: number;
          neg_batch_count: number;
        }>
      >`
        SELECT
          COUNT(*)::int AS batch_count,
          COALESCE(SUM(b.quantity * b."buyPrice"), 0)::float8 AS total_cost_value,
          COALESCE(SUM(b.quantity), 0)::float8 AS total_qty,
          COALESCE(SUM(CASE WHEN b.quantity < 0 THEN 1 ELSE 0 END), 0)::int AS neg_batch_count
        FROM "ProductBatch" b
        JOIN "Product" p ON p.id = b."productId"
        WHERE b."businessId" = ${business.id}
          AND p."isActive" = true
      `,
      prisma.purchase.findMany({
        where: { businessId: business.id },
        select: {
          status: true,
          totalAmount: true,
          paidAmount: true,
        },
      }),
      prisma.sale.findMany({
        where: { businessId: business.id },
        select: {
          totalAmount: true,
          payments: { select: { paymentMethod: true, amount: true } },
          items: {
            select: {
              quantity: true,
              costPrice: true,
              batch: { select: { buyPrice: true } },
              productUnit: { select: { buyPrice: true } },
            },
          },
        },
      }),
      prisma.operatingExpense.aggregate({
        where: { businessId: business.id },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const opening = parseOpeningBalances(openingRow?.value, openingRow?.updatedAt);

    // 1. Live inventory asset value from ProductBatch
    const inv = inventoryRows[0] || {
      batch_count: 0,
      total_cost_value: 0,
      total_qty: 0,
      neg_batch_count: 0,
    };
    const inventoryValue = Number(inv.total_cost_value || 0);

    // 2. Live PBF payables & paid-out from Purchase
    let pbfPayables = 0;
    let pbfPaidOut = 0;
    let unpaidInvoiceCount = 0;
    let pbfTotalAll = 0;
    for (const p of purchases) {
      const total = Number(p.totalAmount || 0);
      const paid = Number(p.paidAmount || 0);
      pbfTotalAll += total;
      pbfPaidOut += paid;
      if (p.status !== "PAID") {
        const remaining = Math.max(0, total - paid);
        pbfPayables += remaining;
        if (remaining > 0) unpaidInvoiceCount += 1;
      }
    }

    // 3. Live cumulative sales & FIFO COGS
    let cashSales = 0;
    let nonCashSales = 0;
    let creditSales = 0;
    let totalRevenue = 0;
    let totalCOGS = 0;

    for (const s of sales) {
      const amt = Number(s.totalAmount || 0);
      totalRevenue += amt;
      const pm = s.payments?.[0]?.paymentMethod;
      if (pm === "CREDIT") {
        creditSales += amt;
      } else if (pm === "CASH" || !pm) {
        cashSales += amt;
      } else {
        nonCashSales += amt;
      }

      for (const it of s.items) {
        const qty = Number(it.quantity || 0);
        const storedCost = Number(it.costPrice || 0);
        const batchBuy = Number(it.batch?.buyPrice || 0);
        const unitBuy = Number(it.productUnit?.buyPrice || 0);
        const unitCost = storedCost > 0 ? storedCost : batchBuy > 0 ? batchBuy : unitBuy;
        totalCOGS += qty * unitCost;
      }
    }

    // 4. Live cumulative operating expenses
    const totalOperatingExpenses = Number(expenseAgg._sum.amount || 0);
    const expenseCount = expenseAgg._count.id || 0;

    // 5. Compute Balance Sheet lines (exact accounting identity)
    const cashOnHand = opening.openingCash + cashSales;
    const bankBalance = opening.openingBank + nonCashSales - totalOperatingExpenses - pbfPaidOut;
    const accountsReceivable = opening.openingReceivables + creditSales;
    const totalAssets = cashOnHand + bankBalance + accountsReceivable + inventoryValue;

    const totalLiabilities =
      pbfPayables + opening.openingConsignmentLiability + opening.openingOtherPayables;

    const grossProfitAllTime = totalRevenue - totalCOGS;
    const currentEarnings = grossProfitAllTime - totalOperatingExpenses;
    const totalEquity = opening.paidInCapital + opening.retainedEarnings + currentEarnings;

    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
    const difference = totalAssets - totalLiabilitiesAndEquity;
    const isBalanced = Math.abs(difference) < 1;

    // Exact paid-in capital needed so Aktiva == Kewajiban + Ekuitas
    // Invariant across sales & operating expenses!
    const suggestedOpeningCapital =
      opening.openingCash +
      opening.openingBank +
      opening.openingReceivables +
      inventoryValue +
      totalCOGS -
      pbfPaidOut -
      pbfPayables -
      opening.openingConsignmentLiability -
      opening.openingOtherPayables -
      opening.retainedEarnings;

    return NextResponse.json(
      {
        success: true,
        business: { id: business.id, name: business.name, slug: business.slug },
        opening,
        assets: {
          cashOnHand,
          bankBalance,
          accountsReceivable,
          inventoryValue,
          totalAssets,
        },
        liabilities: {
          pbfPayables,
          unpaidInvoiceCount,
          consignmentLiability: opening.openingConsignmentLiability,
          otherPayables: opening.openingOtherPayables,
          totalLiabilities,
        },
        equity: {
          paidInCapital: opening.paidInCapital,
          retainedEarnings: opening.retainedEarnings,
          currentEarnings,
          totalEquity,
        },
        totals: {
          totalAssets,
          totalLiabilitiesAndEquity,
          difference,
          isBalanced,
          suggestedOpeningCapital,
        },
        meta: {
          salesCount: sales.length,
          cashSales,
          nonCashSales,
          creditSales,
          totalRevenue,
          totalCOGS,
          grossProfitAllTime,
          totalOperatingExpenses,
          expenseCount,
          purchaseCount: purchases.length,
          pbfTotalAll,
          pbfPaidOut,
          batchCount: inv.batch_count,
          totalStockQty: Number(inv.total_qty || 0),
          negBatchCount: inv.neg_batch_count,
          generatedAt: new Date().toISOString(),
        },
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API BalanceSheet GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat data Neraca Keuangan." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: hanya OWNER yang dapat mengatur saldo awal neraca." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = openingBalanceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data saldo awal tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const slug = body.businessSlug || "apotik-tamansari";
    const business = await prisma.business.findUnique({ where: { slug } });
    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan." },
        { status: 404 }
      );
    }

    const settingKey = getSettingKey(business.slug);
    const payload = {
      asOfDate: body.asOfDate || new Date().toISOString().slice(0, 10),
      openingCash: body.openingCash,
      openingBank: body.openingBank,
      openingReceivables: body.openingReceivables,
      openingConsignmentLiability: body.openingConsignmentLiability,
      openingOtherPayables: body.openingOtherPayables,
      paidInCapital: body.paidInCapital,
      retainedEarnings: body.retainedEarnings,
      notes: body.notes?.trim() || "",
    };

    await prisma.appSetting.upsert({
      where: { key: settingKey },
      update: {
        businessId: business.id,
        value: JSON.stringify(payload),
        description: `Saldo awal Neraca Keuangan ${business.name}`,
        updatedById: session.user.id,
      },
      create: {
        businessId: business.id,
        key: settingKey,
        value: JSON.stringify(payload),
        description: `Saldo awal Neraca Keuangan ${business.name}`,
        updatedById: session.user.id,
      },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      module: "FINANCE",
      action: "UPDATE",
      entityId: settingKey,
      entityName: `Saldo Awal Neraca (${business.name})`,
      newData: payload,
      description: `Saldo awal Neraca Keuangan diperbarui — Kas Rp ${payload.openingCash.toLocaleString("id-ID")}, Bank Rp ${payload.openingBank.toLocaleString("id-ID")}, Modal Disetor Rp ${payload.paidInCapital.toLocaleString("id-ID")}`,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, message: "Saldo awal Neraca Keuangan berhasil disimpan!", opening: payload },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API BalanceSheet PUT Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan saldo awal Neraca Keuangan." },
      { status: 500 }
    );
  }
}
