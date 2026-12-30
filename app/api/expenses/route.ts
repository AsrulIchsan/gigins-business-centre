/**
 * API /api/expenses
 * OWNER-only CRUD for real Operating Expenses (DAILY & MONTHLY) backed by Neon Postgres.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory, ExpensePeriodType } from "@prisma/client";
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

const periodEnum = z.enum(["DAILY", "MONTHLY"]);
const categoryEnum = z.enum(["GAJI", "UTILITAS", "PENYUSUTAN", "SEWA", "LAINNYA"]);

const createExpenseSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).optional(),
  periodType: periodEnum,
  category: categoryEnum,
  title: z.string().trim().min(1, "Keterangan beban wajib diisi").max(200),
  amount: z.number().positive("Nominal beban harus lebih dari 0").max(10_000_000_000),
  expenseDate: z.string().trim().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Format tanggal tidak valid"),
  notes: z.string().max(1000).optional(),
});

const updateExpenseSchema = z.object({
  id: z.string().trim().min(1).max(120),
  periodType: periodEnum.optional(),
  category: categoryEnum.optional(),
  title: z.string().trim().min(1, "Keterangan beban wajib diisi").max(200).optional(),
  amount: z.number().positive("Nominal beban harus lebih dari 0").max(10_000_000_000).optional(),
  expenseDate: z.string().trim().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Format tanggal tidak valid").optional(),
  notes: z.string().max(1000).nullable().optional(),
});

function normalizeExpenseDate(raw: string, periodType: "DAILY" | "MONTHLY"): Date {
  const parts = raw.slice(0, 10).split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = periodType === "MONTHLY" ? 1 : Number(parts[2] || 1);
  if (!year || !month || month < 1 || month > 12 || !day || day < 1 || day > 31) {
    throw new Error("Tanggal beban tidak valid.");
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new Error("Tanggal beban tidak valid.");
  }
  return dt;
}

function serializeExpense(row: any) {
  return {
    id: row.id,
    businessId: row.businessId,
    periodType: row.periodType,
    category: row.category,
    title: row.title,
    amount: Number(row.amount),
    expenseDate: row.expenseDate.toISOString().slice(0, 10),
    notes: row.notes || "",
    createdBy: row.createdBy?.name || "-",
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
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
        { success: false, message: "Akses ditolak: beban operasional hanya untuk role OWNER." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";
    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });

    if (!business) {
      return NextResponse.json(
        { success: true, expenses: [] },
        { headers: NO_CACHE_HEADERS }
      );
    }

    const rows = await prisma.operatingExpense.findMany({
      where: { businessId: business.id },
      include: { createdBy: { select: { name: true } } },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 1000,
    });

    return NextResponse.json(
      { success: true, expenses: rows.map(serializeExpense) },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API Expenses GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat data beban operasional." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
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
        { success: false, message: "Akses ditolak: hanya OWNER yang dapat mencatat beban operasional." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = createExpenseSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data beban tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const slug = body.businessSlug || "apotik-tamansari";
    const business = await prisma.business.findUnique({ where: { slug } });
    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan." },
        { status: 400 }
      );
    }

    let normalizedDate: Date;
    try {
      normalizedDate = normalizeExpenseDate(body.expenseDate, body.periodType);
    } catch (err: any) {
      return NextResponse.json({ success: false, message: err.message }, { status: 400 });
    }

    const created = await prisma.operatingExpense.create({
      data: {
        businessId: business.id,
        periodType: body.periodType as ExpensePeriodType,
        category: body.category as ExpenseCategory,
        title: body.title,
        amount: body.amount,
        expenseDate: normalizedDate,
        notes: body.notes?.trim() || null,
        createdById: session.user.id,
      },
      include: { createdBy: { select: { name: true } } },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      module: "FINANCE",
      action: "CREATE",
      entityId: created.id,
      entityName: created.title,
      newData: {
        periodType: created.periodType,
        category: created.category,
        amount: Number(created.amount),
        expenseDate: created.expenseDate.toISOString().slice(0, 10),
      },
      description: `Beban operasional (${created.periodType}) ditambahkan: ${created.title} — Rp ${Number(created.amount).toLocaleString("id-ID")}`,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        message: "Beban operasional berhasil disimpan!",
        expense: serializeExpense(created),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API Expenses POST Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan beban operasional." },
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
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = updateExpenseSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data update beban tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const existing = await prisma.operatingExpense.findUnique({
      where: { id: body.id },
      include: { business: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, message: "Data beban operasional tidak ditemukan." },
        { status: 404 }
      );
    }

    const nextPeriodType = (body.periodType || existing.periodType) as "DAILY" | "MONTHLY";
    let nextDate: Date | undefined;
    if (body.expenseDate || body.periodType) {
      const sourceDate = body.expenseDate || existing.expenseDate.toISOString().slice(0, 10);
      try {
        nextDate = normalizeExpenseDate(sourceDate, nextPeriodType);
      } catch (err: any) {
        return NextResponse.json({ success: false, message: err.message }, { status: 400 });
      }
    }

    const updated = await prisma.operatingExpense.update({
      where: { id: existing.id },
      data: {
        ...(body.periodType ? { periodType: body.periodType as ExpensePeriodType } : {}),
        ...(body.category ? { category: body.category as ExpenseCategory } : {}),
        ...(body.title ? { title: body.title } : {}),
        ...(body.amount !== undefined ? { amount: body.amount } : {}),
        ...(nextDate ? { expenseDate: nextDate } : {}),
        ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
      },
      include: { createdBy: { select: { name: true } } },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: existing.business.id,
      businessName: existing.business.name,
      businessSlug: existing.business.slug,
      module: "FINANCE",
      action: "UPDATE",
      entityId: updated.id,
      entityName: updated.title,
      oldData: {
        periodType: existing.periodType,
        category: existing.category,
        amount: Number(existing.amount),
        expenseDate: existing.expenseDate.toISOString().slice(0, 10),
      },
      newData: {
        periodType: updated.periodType,
        category: updated.category,
        amount: Number(updated.amount),
        expenseDate: updated.expenseDate.toISOString().slice(0, 10),
      },
      description: `Beban operasional diperbarui: ${updated.title} — Rp ${Number(updated.amount).toLocaleString("id-ID")}`,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        message: "Beban operasional berhasil diperbarui.",
        expense: serializeExpense(updated),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API Expenses PUT Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui beban operasional." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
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
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const id = (searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json(
        { success: false, message: "ID beban wajib diisi." },
        { status: 400 }
      );
    }

    const existing = await prisma.operatingExpense.findUnique({
      where: { id },
      include: { business: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, message: "Data beban operasional tidak ditemukan." },
        { status: 404 }
      );
    }

    await prisma.operatingExpense.delete({ where: { id: existing.id } });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: existing.business.id,
      businessName: existing.business.name,
      businessSlug: existing.business.slug,
      module: "FINANCE",
      action: "DELETE",
      entityId: existing.id,
      entityName: existing.title,
      oldData: {
        periodType: existing.periodType,
        category: existing.category,
        amount: Number(existing.amount),
        expenseDate: existing.expenseDate.toISOString().slice(0, 10),
      },
      description: `Beban operasional dihapus: ${existing.title} — Rp ${Number(existing.amount).toLocaleString("id-ID")}`,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, message: "Beban operasional berhasil dihapus." },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API Expenses DELETE Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus beban operasional." },
      { status: 500 }
    );
  }
}
