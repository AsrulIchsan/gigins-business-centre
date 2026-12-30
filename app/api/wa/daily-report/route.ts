/**
 * API /api/wa/daily-report
 * STRICT OWNER/DEVELOPER ONLY endpoint.
 * Aggregates REAL daily revenue, FIFO HPP, OperatingExpense (pro-rata), net profit,
 * payment method breakdown, and top products from Neon Postgres for a given date.
 * - GET: returns report preview text + metrics + owner WA target
 * - POST: sends the daily financial report text to Owner's configured WA number (or returns wa.me fallback)
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import {
  allocateExpensesForRange,
  ExpenseCategory,
  ExpensePeriodType,
} from "@/lib/operating-expense";
import {
  getWaConfig,
  sendWhatsAppText,
  formatDailyFinancialReport,
  buildWaMeUrl,
} from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

function getTodayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function buildRealDailyReport(businessSlug: string, targetDate: string) {
  const business = await prisma.business.findUnique({
    where: { slug: businessSlug },
    select: { id: true, name: true, slug: true },
  });
  if (!business) {
    return null;
  }

  // Exact WIB calendar day boundaries
  const start = new Date(`${targetDate}T00:00:00.000+07:00`);
  const end = new Date(`${targetDate}T23:59:59.999+07:00`);

  const [sales, expenses] = await Promise.all([
    prisma.sale.findMany({
      where: {
        businessId: business.id,
        status: "COMPLETED",
        createdAt: { gte: start, lte: end },
      },
      include: {
        payments: true,
        items: {
          include: {
            product: { select: { name: true } },
            batch: { select: { buyPrice: true } },
            productUnit: { select: { buyPrice: true } },
          },
        },
      },
    }),
    prisma.operatingExpense.findMany({
      where: { businessId: business.id },
    }),
  ]);

  let totalRevenue = 0;
  let totalCOGS = 0;
  let cashTotal = 0;
  let qrisTotal = 0;
  let transferTotal = 0;
  let otherTotal = 0;
  const prodAgg = new Map<string, { name: string; qty: number; revenue: number }>();

  for (const s of sales) {
    totalRevenue += Number(s.totalAmount || 0);
    for (const p of s.payments) {
      const amt = Number(p.amount || 0);
      if (p.paymentMethod === "CASH") cashTotal += amt;
      else if (p.paymentMethod === "QRIS") qrisTotal += amt;
      else if (p.paymentMethod === "DEBIT_CARD" || p.paymentMethod === "CREDIT_CARD") {
        transferTotal += amt;
      } else otherTotal += amt;
    }
    for (const it of s.items) {
      const qty = Number(it.quantity || 0);
      const rev = Number(it.subtotal || 0);
      const unitCost =
        Number(it.costPrice || 0) > 0
          ? Number(it.costPrice)
          : Number(it.batch?.buyPrice || 0) > 0
          ? Number(it.batch?.buyPrice)
          : Number(it.productUnit?.buyPrice || 0);
      totalCOGS += unitCost * qty;

      const pname = it.product?.name || "Produk";
      const prev = prodAgg.get(pname) || { name: pname, qty: 0, revenue: 0 };
      prev.qty += qty;
      prev.revenue += rev;
      prodAgg.set(pname, prev);
    }
  }

  const [tYear, tMonth, tDay] = targetDate.split("-").map(Number);
  const localDayDate = new Date(tYear, (tMonth || 1) - 1, tDay || 1);
  const expSummary = allocateExpensesForRange(
    expenses.map((e) => ({
      id: e.id,
      businessId: e.businessId,
      periodType: e.periodType as ExpensePeriodType,
      category: e.category as ExpenseCategory,
      title: e.title,
      amount: Number(e.amount),
      expenseDate: e.expenseDate.toISOString().slice(0, 10),
      notes: e.notes || "",
      createdBy: e.createdById || "",
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    })),
    localDayDate,
    localDayDate
  );

  const operatingExpense = Math.round(expSummary.totalAllocated);
  const grossProfit = Math.round(totalRevenue - totalCOGS);
  const netProfit = Math.round(grossProfit - operatingExpense);

  const topProducts = Array.from(prodAgg.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  const dateLabel = new Date(`${targetDate}T00:00:00.000Z`).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const text = formatDailyFinancialReport({
    businessName: business.name,
    dateLabel,
    txCount: sales.length,
    totalRevenue,
    cashTotal,
    qrisTotal,
    transferTotal,
    otherTotal,
    totalCOGS: Math.round(totalCOGS),
    grossProfit,
    operatingExpense,
    netProfit,
    topProducts,
  });

  const cfg = await getWaConfig(business.slug);

  return {
    business,
    targetDate,
    ownerPhone: cfg.ownerPhone,
    metrics: {
      txCount: sales.length,
      totalRevenue,
      totalCOGS: Math.round(totalCOGS),
      grossProfit,
      operatingExpense,
      netProfit,
      cashTotal,
      qrisTotal,
      transferTotal,
      otherTotal,
    },
    text,
    waMeUrl: cfg.ownerPhone ? buildWaMeUrl(cfg.ownerPhone, text) : "",
  };
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json({ success: false, message: "Khusus role OWNER." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const rawDate = (searchParams.get("date") || "").trim();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getTodayJakarta();

    const report = await buildRealDailyReport(businessSlug, targetDate);
    if (!report) {
      return NextResponse.json({ success: false, message: "Unit bisnis tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({ success: true, ...report });
  } catch (err: any) {
    console.error("[WA Daily Report GET Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal menyusun laporan harian WA." }, { status: 500 });
  }
}

const sendBodySchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  phone: z.string().trim().max(40).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json({ success: false, message: "Khusus role OWNER." }, { status: 403 });
    }

    const rawBody = await request.json().catch(() => ({}));
    const parsed = sendBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Input tanggal/nomor tidak valid." }, { status: 400 });
    }

    const targetDate = parsed.data.date || getTodayJakarta();
    const report = await buildRealDailyReport(parsed.data.businessSlug, targetDate);
    if (!report) {
      return NextResponse.json({ success: false, message: "Unit bisnis tidak ditemukan." }, { status: 404 });
    }

    const targetPhone = (parsed.data.phone || report.ownerPhone || "").trim();
    if (!targetPhone) {
      return NextResponse.json(
        {
          success: false,
          message: "Nomor WhatsApp Owner belum diisi. Atur di menu WhatsApp Marketing atau isi langsung pada formulir.",
        },
        { status: 400 }
      );
    }

    const res = await sendWhatsAppText({
      businessId: report.business.id,
      businessSlug: report.business.slug,
      phone: targetPhone,
      message: report.text,
    });

    return NextResponse.json({
      success: res.ok,
      ...res,
      text: report.text,
      message: res.ok
        ? `Laporan harian ${targetDate} berhasil dikirim ke WhatsApp Owner!`
        : res.error || "Gateway WA belum aktif — gunakan tombol Buka di WhatsApp (wa.me).",
    });
  } catch (err: any) {
    console.error("[WA Daily Report POST Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal mengirim laporan harian WA." }, { status: 500 });
  }
}
