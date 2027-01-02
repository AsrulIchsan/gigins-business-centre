/**
 * API /api/pos/sales
 * Authenticated read endpoint backed strictly by Neon Postgres (Prisma).
 */

import { NextRequest, NextResponse } from "next/server";
import { StockTransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";
import type { PosSaleRecord } from "@/lib/pos-sales-data";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function parseSaleNotes(notes: string | null | undefined) {
  if (!notes) return {};
  try {
    return JSON.parse(notes);
  } catch {
    return { paymentNote: notes };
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

    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";
    const saleNumber = searchParams.get("saleNumber");
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    if (!isOwner && businessSlug !== "all" && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak ke data penjualan bisnis ini." },
        { status: 403 }
      );
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
    });

    if (saleNumber) {
      const single = await prisma.sale.findUnique({
        where: { saleNumber },
        include: {
          business: true,
          customer: true,
          doctor: true,
          createdBy: { select: { id: true, name: true } },
          items: {
            include: {
              product: { select: { name: true } },
              productUnit: { include: { unit: { select: { name: true } } } },
              batch: { select: { batchNumber: true, buyPrice: true } },
            },
          },
          payments: true,
        },
      });

      if (!single) {
        return NextResponse.json(
          { success: false, message: "Transaksi tidak ditemukan." },
          { status: 404, headers: NO_CACHE_HEADERS }
        );
      }

      if (!isOwner && single.business?.slug && !canAccessBusiness(session, single.business.slug)) {
        return NextResponse.json(
          { success: false, message: "Akses ditolak." },
          { status: 403 }
        );
      }

      const meta = parseSaleNotes(single.notes);
      const singleItemsMapped = single.items.map((it) => {
        const qty = Number(it.quantity);
        const storedCost = Number(it.costPrice);
        const batchBuy = Number(it.batch?.buyPrice || 0);
        const unitBuy = Number(it.productUnit?.buyPrice || 0);
        const realUnitCost = storedCost > 0 ? storedCost : batchBuy > 0 ? batchBuy : unitBuy;
        return {
          productId: it.productId,
          name: it.product?.name || "Obat",
          unitName: it.productUnit?.unit?.name || "Pcs",
          qty,
          sellPrice: Number(it.sellPrice),
          ...(isOwner ? { costPrice: realUnitCost } : {}),
          subtotal: Number(it.subtotal),
          batchNumber: it.batch?.batchNumber || undefined,
          isCompounding: it.isCompoundingComponent,
        };
      });
      const singleTotalCOGS = isOwner
        ? single.items.reduce((sum, it) => {
            const qty = Number(it.quantity);
            const storedCost = Number(it.costPrice);
            const batchBuy = Number(it.batch?.buyPrice || 0);
            const unitBuy = Number(it.productUnit?.buyPrice || 0);
            const realUnitCost = storedCost > 0 ? storedCost : batchBuy > 0 ? batchBuy : unitBuy;
            return sum + qty * realUnitCost;
          }, 0)
        : undefined;

      const record: PosSaleRecord = {
        id: single.id,
        saleNumber: single.saleNumber,
        date: single.createdAt.toISOString(),
        saleType: single.saleType,
        prescriptionNumber: single.prescriptionNumber || undefined,
        customer: single.customer
          ? {
              id: single.customer.id,
              name: single.customer.name,
              phone: single.customer.phone || undefined,
              tier: single.customer.tier || undefined,
              memberCode: single.customer.memberCode || undefined,
            }
          : null,
        doctor: single.doctor
          ? {
              id: single.doctor.id,
              name: single.doctor.name,
              clinic: single.doctor.address || undefined,
              sip: single.doctor.licenseNumber || undefined,
            }
          : null,
        items: singleItemsMapped,
        subtotal: Number(single.subtotal),
        compoundingFee: Number(single.compoundingFee),
        embalaseFee: Number(single.embalaseFee),
        discountAmount: Number(single.discountAmount),
        totalAmount: Number(single.totalAmount),
        ...(isOwner ? { totalCOGS: singleTotalCOGS } : {}),
        paymentMethod: meta.paymentLabel || single.payments?.[0]?.paymentMethod || "CASH",
        paymentNote: meta.paymentNote || single.payments?.[0]?.referenceNumber || undefined,
        cashGiven: Number(meta.cashGiven ?? single.totalAmount),
        roundingAmount: Number(meta.roundingAmount ?? 0),
        change: Number(meta.change ?? 0),
        cashier: single.createdBy?.name || "Kasir",
        businessName: single.business?.name || "Apotik Tamansari",
        businessAddress:
          single.business?.address ||
          (single.business?.type === "PHARMACY"
            ? "Jl. Raya Lelea - Tugu RT 12 RW 03 Desa Lelea, Kecamatan Lelea, Kabupaten Indramayu, Provinsi Jawa Barat, Indonesia."
            : ""),
        businessPhone:
          single.business?.phone ||
          (single.business?.type === "PHARMACY" ? "083121415683" : ""),
        status: single.status as PosSaleRecord["status"],
        createdAt: single.createdAt.toISOString(),
      };

      return NextResponse.json({ success: true, sale: record }, { headers: NO_CACHE_HEADERS });
    }

    const whereClause = business ? { businessId: business.id } : {};
    const dbSales = await prisma.sale.findMany({
      where: whereClause,
      include: {
        business: true,
        customer: true,
        doctor: true,
        createdBy: { select: { id: true, name: true } },
        items: {
          include: {
            product: { select: { name: true } },
            productUnit: { include: { unit: { select: { name: true } } } },
            batch: { select: { batchNumber: true, buyPrice: true } },
          },
        },
        payments: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    const mapped: PosSaleRecord[] = dbSales.map((s) => {
      const meta = parseSaleNotes(s.notes);
      const itemsMapped = s.items.map((it) => {
        const qty = Number(it.quantity);
        const storedCost = Number(it.costPrice);
        const batchBuy = Number(it.batch?.buyPrice || 0);
        const unitBuy = Number(it.productUnit?.buyPrice || 0);
        const realUnitCost = storedCost > 0 ? storedCost : batchBuy > 0 ? batchBuy : unitBuy;
        return {
          productId: it.productId,
          name: it.product?.name || "Obat",
          unitName: it.productUnit?.unit?.name || "Pcs",
          qty,
          sellPrice: Number(it.sellPrice),
          ...(isOwner ? { costPrice: realUnitCost } : {}),
          subtotal: Number(it.subtotal),
          batchNumber: it.batch?.batchNumber || undefined,
          isCompounding: it.isCompoundingComponent,
        };
      });
      const saleTotalCOGS = isOwner
        ? s.items.reduce((sum, it) => {
            const qty = Number(it.quantity);
            const storedCost = Number(it.costPrice);
            const batchBuy = Number(it.batch?.buyPrice || 0);
            const unitBuy = Number(it.productUnit?.buyPrice || 0);
            const realUnitCost = storedCost > 0 ? storedCost : batchBuy > 0 ? batchBuy : unitBuy;
            return sum + qty * realUnitCost;
          }, 0)
        : undefined;

      return {
        id: s.id,
        saleNumber: s.saleNumber,
        date: s.createdAt.toISOString(),
        saleType: s.saleType,
        prescriptionNumber: s.prescriptionNumber || undefined,
        customer: s.customer
          ? {
              id: s.customer.id,
              name: s.customer.name,
              phone: s.customer.phone || undefined,
              tier: s.customer.tier || undefined,
              memberCode: s.customer.memberCode || undefined,
            }
          : null,
        doctor: s.doctor
          ? {
              id: s.doctor.id,
              name: s.doctor.name,
              clinic: s.doctor.address || undefined,
              sip: s.doctor.licenseNumber || undefined,
            }
          : null,
        items: itemsMapped,
        subtotal: Number(s.subtotal),
        compoundingFee: Number(s.compoundingFee),
        embalaseFee: Number(s.embalaseFee),
        discountAmount: Number(s.discountAmount),
        totalAmount: Number(s.totalAmount),
        ...(isOwner ? { totalCOGS: saleTotalCOGS } : {}),
        paymentMethod: meta.paymentLabel || s.payments?.[0]?.paymentMethod || "CASH",
        paymentNote: meta.paymentNote || s.payments?.[0]?.referenceNumber || undefined,
        cashGiven: Number(meta.cashGiven ?? s.totalAmount),
        roundingAmount: Number(meta.roundingAmount ?? 0),
        change: Number(meta.change ?? 0),
        cashier: s.createdBy?.name || "Kasir",
        businessName: s.business?.name || "Apotik Tamansari",
        businessAddress:
          s.business?.address ||
          (s.business?.type === "PHARMACY"
            ? "Jl. Raya Lelea - Tugu RT 12 RW 03 Desa Lelea, Kecamatan Lelea, Kabupaten Indramayu, Provinsi Jawa Barat, Indonesia."
            : ""),
        businessPhone:
          s.business?.phone ||
          (s.business?.type === "PHARMACY" ? "083121415683" : ""),
        status: s.status as PosSaleRecord["status"],
        createdAt: s.createdAt.toISOString(),
      };
    });

    return NextResponse.json(
      { success: true, source: "database", sales: mapped },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[POS Sales GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal mengambil riwayat penjualan." },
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
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;
    const allowedRoles = ["DEVELOPER", "OWNER", "KASIR", "MANAGER", "MANAJER"];
    if (!allowedRoles.includes(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: Anda tidak memiliki izin menghapus riwayat transaksi." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const saleId = (searchParams.get("id") || body?.id || "").trim();
    const saleNumber = (searchParams.get("saleNumber") || body?.saleNumber || "").trim();
    const restoreStock =
      searchParams.get("restoreStock") !== "false" && body?.restoreStock !== false;

    if (!saleId && !saleNumber) {
      return NextResponse.json(
        { success: false, message: "ID atau nomor transaksi wajib diisi." },
        { status: 400 }
      );
    }

    const sale = await prisma.sale.findUnique({
      where: saleId ? { id: saleId } : { saleNumber },
      include: {
        business: { select: { id: true, name: true, slug: true } },
        items: { select: { id: true } },
        saleReturns: { select: { id: true } },
      },
    });

    if (!sale) {
      return NextResponse.json(
        { success: false, message: "Transaksi tidak ditemukan di database." },
        { status: 404 }
      );
    }

    if (!isOwner && (!sale.business?.slug || !canAccessBusiness(session, sale.business.slug))) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: Anda hanya dapat menghapus transaksi pada unit bisnis Anda." },
        { status: 403 }
      );
    }

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    const result = await prisma.$transaction(
      async (tx) => {
        let restoredBatches = 0;

        // 1. Restore FIFO stock from StockCard SALE rows & remove those stock cards
        const saleStockCards = await tx.stockCard.findMany({
          where: {
            transactionRef: sale.saleNumber,
            transactionType: StockTransactionType.SALE,
          },
          select: { id: true, batchId: true, quantityOut: true },
        });

        if (restoreStock) {
          for (const sc of saleStockCards) {
            const qtyOut = Number(sc.quantityOut || 0);
            if (sc.batchId && qtyOut > 0) {
              await tx.productBatch.updateMany({
                where: { id: sc.batchId },
                data: { quantity: { increment: qtyOut } },
              });
              restoredBatches += 1;
            }
          }
        }

        if (saleStockCards.length > 0) {
          await tx.stockCard.deleteMany({
            where: { id: { in: saleStockCards.map((sc) => sc.id) } },
          });
        }

        // 2. Remove related journals (if any)
        const journals = await tx.journalEntry.findMany({
          where: { reference: sale.saleNumber },
          select: { id: true },
        });
        if (journals.length > 0) {
          const jIds = journals.map((j) => j.id);
          await tx.journalLine.deleteMany({ where: { journalId: { in: jIds } } });
          await tx.journalEntry.deleteMany({ where: { id: { in: jIds } } });
        }

        // 3. Remove returns, payments, items, then sale
        const returnIds = sale.saleReturns.map((r) => r.id);
        if (returnIds.length > 0) {
          await tx.saleReturnItem.deleteMany({ where: { returnId: { in: returnIds } } });
          await tx.saleReturn.deleteMany({ where: { id: { in: returnIds } } });
        }
        await tx.salePayment.deleteMany({ where: { saleId: sale.id } });
        await tx.saleItem.deleteMany({ where: { saleId: sale.id } });
        await tx.sale.delete({ where: { id: sale.id } });

        return { restoredBatches };
      },
      { maxWait: 10000, timeout: 15000 }
    );

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: sale.business?.id ?? undefined,
      businessName: sale.business?.name ?? undefined,
      businessSlug: sale.business?.slug ?? undefined,
      module: "POS",
      action: "DELETE",
      entityId: sale.id,
      entityName: sale.saleNumber,
      oldData: {
        saleNumber: sale.saleNumber,
        totalAmount: Number(sale.totalAmount),
        itemCount: sale.items.length,
        restoredStock: restoreStock,
        restoredBatches: result.restoredBatches,
      },
      description: `Riwayat transaksi POS "${sale.saleNumber}" (Rp ${Number(sale.totalAmount).toLocaleString("id-ID")}) dihapus oleh ${session.user.platformRole} (${session.user.name})${result.restoredBatches > 0 ? ` — ${result.restoredBatches} batch stok dikembalikan` : ""}`,
      ipAddress,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        message: `Transaksi ${sale.saleNumber} berhasil dihapus.${result.restoredBatches > 0 ? ` (${result.restoredBatches} batch stok dikembalikan)` : ""}`,
        restoredBatches: result.restoredBatches,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[POS Sales DELETE Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus transaksi." },
      { status: 500 }
    );
  }
}
