/**
 * API /api/inventory/pbf
 * Authenticated PBF / Supplier invoice tracker backed by Neon Postgres (Purchase & Supplier tables).
 * Supports optional compressed invoice photo (< 1 MB), nominal tracking, paid status,
 * and H-7 to due-date warning notifications.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { PurchaseStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const createPbfSchema = z.object({
  businessSlug: z.string().trim().max(120).optional(),
  supplierName: z.string().trim().min(1, "Nama PBF / Supplier wajib diisi").max(200),
  supplierPhone: z.string().trim().max(50).optional(),
  invoiceNumber: z.string().trim().min(1, "Nomor invoice/faktur wajib diisi").max(100),
  invoiceDate: z.string().trim().min(1, "Tanggal invoice wajib diisi").max(40),
  dueDate: z.string().trim().min(1, "Tanggal jatuh tempo wajib diisi").max(40),
  totalAmount: z.number().nonnegative("Nominal tidak boleh negatif").max(10_000_000_000),
  paidAmount: z.number().nonnegative().max(10_000_000_000).optional(),
  invoicePhoto: z.string().max(1_500_000).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

const patchPbfSchema = z.object({
  id: z.string().trim().min(1).max(120),
  status: z.enum(["POSTED", "PAID", "PARTIAL_PAID", "DRAFT"]).optional(),
  totalAmount: z.number().nonnegative().max(10_000_000_000).optional(),
  paidAmount: z.number().nonnegative().max(10_000_000_000).optional(),
  dueDate: z.string().trim().max(40).optional(),
  invoiceDate: z.string().trim().max(40).optional(),
  invoiceNumber: z.string().trim().max(100).optional(),
  invoicePhoto: z.string().max(1_500_000).nullable().optional(),
  notes: z.string().max(1000).optional(),
});

function calcDaysUntilDue(dueDate: Date | null): number | null {
  if (!dueDate) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueUtc = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
  return Math.round((dueUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

function validatePhotoDataUrl(photo: string | null | undefined): string | null {
  if (!photo) return null;
  if (!photo.startsWith("data:image/")) {
    throw new Error("Format foto invoice tidak valid (harus gambar JPG/PNG/WebP).");
  }
  const base64Part = photo.split(",")[1] || "";
  const approxBytes = Math.floor((base64Part.length * 3) / 4);
  if (approxBytes > 1024 * 1024) {
    throw new Error("Ukuran foto invoice melebihi batas 1 MB.");
  }
  return photo;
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

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: fitur PBF hanya untuk role OWNER." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";
    const includePhoto = searchParams.get("includePhoto") !== "false";

    const business = await prisma.business.findUnique({ where: { slug: businessSlug } });
    if (!business) {
      return NextResponse.json(
        { success: true, invoices: [], suppliers: [], dueAlerts: [] },
        { headers: NO_CACHE_HEADERS }
      );
    }

    const [purchases, suppliers] = await Promise.all([
      prisma.purchase.findMany({
        where: { businessId: business.id },
        select: {
          id: true,
          purchaseNumber: true,
          invoiceNumber: true,
          invoiceDate: true,
          dueDate: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          invoicePhoto: includePhoto,
          notes: true,
          createdAt: true,
          supplier: { select: { id: true, name: true, code: true, phone: true } },
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      }),
      prisma.supplier.findMany({
        where: { businessId: business.id },
        select: { id: true, name: true, code: true, phone: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const mapped = purchases.map((p) => {
      const daysUntilDue = calcDaysUntilDue(p.dueDate);
      const isPaid = p.status === PurchaseStatus.PAID;
      const isDueSoon = !isPaid && daysUntilDue !== null && daysUntilDue <= 7;
      return {
        id: p.id,
        purchaseNumber: p.purchaseNumber,
        invoiceNumber: p.invoiceNumber || p.purchaseNumber,
        supplierId: p.supplier.id,
        supplierName: p.supplier.name,
        supplierPhone: p.supplier.phone || "",
        invoiceDate: p.invoiceDate ? p.invoiceDate.toISOString() : p.createdAt.toISOString(),
        dueDate: p.dueDate ? p.dueDate.toISOString() : null,
        status: p.status,
        totalAmount: Number(p.totalAmount),
        paidAmount: Number(p.paidAmount),
        remainingAmount: Math.max(0, Number(p.totalAmount) - Number(p.paidAmount)),
        invoicePhoto: includePhoto ? p.invoicePhoto || null : null,
        hasPhoto: includePhoto ? Boolean(p.invoicePhoto) : undefined,
        notes: p.notes || "",
        createdBy: p.createdBy?.name || "-",
        createdAt: p.createdAt.toISOString(),
        daysUntilDue,
        isDueSoon,
      };
    });

    // Due alerts: unpaid invoices within H-7 up to due date (H-0) or overdue (< 0)
    const dueAlerts = mapped
      .filter((inv) => inv.isDueSoon)
      .map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        supplierName: inv.supplierName,
        dueDate: inv.dueDate,
        totalAmount: inv.totalAmount,
        remainingAmount: inv.remainingAmount,
        daysUntilDue: inv.daysUntilDue,
        urgency:
          inv.daysUntilDue !== null && inv.daysUntilDue < 0
            ? "OVERDUE"
            : inv.daysUntilDue === 0
            ? "TODAY"
            : "UPCOMING",
      }));

    return NextResponse.json(
      {
        success: true,
        invoices: mapped,
        suppliers,
        dueAlerts,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API PBF GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat data PBF." },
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

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: fitur PBF hanya untuk role OWNER." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = createPbfSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data invoice PBF tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const slug = body.businessSlug || "apotik-tamansari";

    const business = await prisma.business.findUnique({ where: { slug } });
    if (!business) {
      return NextResponse.json({ success: false, message: "Unit bisnis tidak ditemukan." }, { status: 400 });
    }

    let validPhoto: string | null = null;
    try {
      validPhoto = validatePhotoDataUrl(body.invoicePhoto);
    } catch (photoErr: any) {
      return NextResponse.json(
        { success: false, message: photoErr.message || "Foto invoice tidak valid." },
        { status: 400 }
      );
    }

    const invDate = new Date(body.invoiceDate);
    const dueDate = new Date(body.dueDate);
    if (isNaN(invDate.getTime()) || isNaN(dueDate.getTime())) {
      return NextResponse.json(
        { success: false, message: "Format tanggal invoice atau jatuh tempo tidak valid." },
        { status: 400 }
      );
    }

    const created = await prisma.$transaction(
      async (tx) => {
        let supplier = await tx.supplier.findFirst({
          where: {
            businessId: business.id,
            name: { equals: body.supplierName, mode: "insensitive" },
          },
        });
        if (!supplier) {
          const baseCode = body.supplierName
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "")
            .slice(0, 6) || "PBF";
          const code = `${baseCode}-${Date.now().toString().slice(-5)}`;
          supplier = await tx.supplier.create({
            data: {
              businessId: business.id,
              name: body.supplierName,
              code,
              phone: body.supplierPhone || null,
            },
          });
        }

        const purchaseNumber = `PBF-${Date.now().toString().slice(-7)}-${Math.floor(10 + Math.random() * 89)}`;
        const paid = body.paidAmount ?? 0;
        const status =
          paid >= body.totalAmount && body.totalAmount > 0
            ? PurchaseStatus.PAID
            : paid > 0
            ? PurchaseStatus.PARTIAL_PAID
            : PurchaseStatus.POSTED;

        return tx.purchase.create({
          data: {
            businessId: business.id,
            purchaseNumber,
            supplierId: supplier.id,
            invoiceNumber: body.invoiceNumber,
            invoiceDate: invDate,
            dueDate,
            status,
            subtotal: body.totalAmount,
            totalAmount: body.totalAmount,
            paidAmount: paid,
            invoicePhoto: validPhoto,
            notes: body.notes || null,
            createdById: session.user.id,
          },
          include: { supplier: { select: { id: true, name: true, code: true, phone: true } } },
        });
      },
      { maxWait: 10000, timeout: 15000 }
    );

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      module: "PURCHASE",
      action: "CREATE",
      entityId: created.id,
      entityName: created.invoiceNumber || created.purchaseNumber,
      newData: {
        supplier: created.supplier.name,
        invoiceNumber: created.invoiceNumber,
        totalAmount: Number(created.totalAmount),
        dueDate: created.dueDate?.toISOString(),
        hasPhoto: Boolean(validPhoto),
      },
      description: `Tagihan PBF baru: ${created.supplier.name} (${created.invoiceNumber}) — Nominal Rp ${Number(created.totalAmount).toLocaleString("id-ID")}, jatuh tempo ${dueDate.toISOString().slice(0, 10)}`,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        message: "Tagihan PBF berhasil disimpan!",
        id: created.id,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API PBF POST Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan tagihan PBF." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: fitur PBF hanya untuk role OWNER." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = patchPbfSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data update PBF tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const existing = await prisma.purchase.findUnique({
      where: { id: body.id },
      include: { business: true, supplier: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Data PBF tidak ditemukan." }, { status: 404 });
    }

    const nextTotal = body.totalAmount ?? Number(existing.totalAmount);
    let nextPaid = body.paidAmount ?? Number(existing.paidAmount);
    let nextStatus = (body.status as PurchaseStatus) || existing.status;

    if (body.status === "PAID" && body.paidAmount === undefined) {
      nextPaid = nextTotal;
    } else if (body.status === "POSTED" && body.paidAmount === undefined) {
      nextPaid = 0;
    }

    let validPhotoUpdate: string | null | undefined = undefined;
    if (body.invoicePhoto !== undefined) {
      try {
        validPhotoUpdate = validatePhotoDataUrl(body.invoicePhoto);
      } catch (photoErr: any) {
        return NextResponse.json(
          { success: false, message: photoErr.message || "Foto invoice tidak valid." },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.purchase.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        totalAmount: nextTotal,
        subtotal: nextTotal,
        paidAmount: nextPaid,
        ...(body.invoiceNumber ? { invoiceNumber: body.invoiceNumber } : {}),
        ...(body.invoiceDate ? { invoiceDate: new Date(body.invoiceDate) } : {}),
        ...(body.dueDate ? { dueDate: new Date(body.dueDate) } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(validPhotoUpdate !== undefined ? { invoicePhoto: validPhotoUpdate } : {}),
      },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: existing.business?.id ?? undefined,
      businessName: existing.business?.name ?? undefined,
      businessSlug: existing.business?.slug ?? undefined,
      module: "PURCHASE",
      action: "UPDATE",
      entityId: existing.id,
      entityName: updated.invoiceNumber || updated.purchaseNumber,
      description: `Status/data tagihan PBF "${existing.supplier.name}" (${updated.invoiceNumber}) diperbarui → ${updated.status} (Rp ${Number(updated.totalAmount).toLocaleString("id-ID")})`,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, message: "Tagihan PBF diperbarui." },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API PBF PATCH Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui tagihan PBF." },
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

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: fitur PBF hanya untuk role OWNER." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const id = (searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ success: false, message: "ID tagihan PBF wajib diisi." }, { status: 400 });
    }

    const existing = await prisma.purchase.findUnique({
      where: { id },
      include: { business: true, supplier: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Data PBF tidak ditemukan." }, { status: 404 });
    }

    await prisma.$transaction(
      async (tx) => {
        await tx.purchasePayment.deleteMany({ where: { purchaseId: existing.id } });
        await tx.purchaseItem.deleteMany({ where: { purchaseId: existing.id } });
        await tx.purchase.delete({ where: { id: existing.id } });
      },
      { maxWait: 10000, timeout: 15000 }
    );

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: existing.business?.id ?? undefined,
      businessName: existing.business?.name ?? undefined,
      businessSlug: existing.business?.slug ?? undefined,
      module: "PURCHASE",
      action: "DELETE",
      entityId: existing.id,
      entityName: existing.invoiceNumber || existing.purchaseNumber,
      description: `Tagihan PBF "${existing.supplier.name}" (${existing.invoiceNumber}) dihapus oleh ${session.user.name}`,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, message: "Tagihan PBF berhasil dihapus." },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API PBF DELETE Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus tagihan PBF." },
      { status: 500 }
    );
  }
}
