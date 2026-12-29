/**
 * API /api/pos/sales
 * Authenticated read endpoint backed strictly by Neon Postgres (Prisma).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness } from "@/lib/auth";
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
    const isOwner = session.user.platformRole === "OWNER";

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
              batch: { select: { batchNumber: true } },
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
        items: single.items.map((it) => ({
          productId: it.productId,
          name: it.product?.name || "Obat",
          unitName: it.productUnit?.unit?.name || "Pcs",
          qty: Number(it.quantity),
          sellPrice: Number(it.sellPrice),
          subtotal: Number(it.subtotal),
          batchNumber: it.batch?.batchNumber || undefined,
          isCompounding: it.isCompoundingComponent,
        })),
        subtotal: Number(single.subtotal),
        compoundingFee: Number(single.compoundingFee),
        embalaseFee: Number(single.embalaseFee),
        discountAmount: Number(single.discountAmount),
        totalAmount: Number(single.totalAmount),
        paymentMethod: meta.paymentLabel || single.payments?.[0]?.paymentMethod || "CASH",
        paymentNote: meta.paymentNote || single.payments?.[0]?.referenceNumber || undefined,
        cashGiven: Number(meta.cashGiven ?? single.totalAmount),
        roundingAmount: Number(meta.roundingAmount ?? 0),
        change: Number(meta.change ?? 0),
        cashier: single.createdBy?.name || "Kasir",
        businessName: single.business?.name || "Apotik Tamansari",
        businessAddress: single.business?.address || "Jl. Tamansari No. 45, Bandung",
        businessPhone: single.business?.phone || "022-2501234",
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
            batch: { select: { batchNumber: true } },
          },
        },
        payments: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    const mapped: PosSaleRecord[] = dbSales.map((s) => {
      const meta = parseSaleNotes(s.notes);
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
        items: s.items.map((it) => ({
          productId: it.productId,
          name: it.product?.name || "Obat",
          unitName: it.productUnit?.unit?.name || "Pcs",
          qty: Number(it.quantity),
          sellPrice: Number(it.sellPrice),
          subtotal: Number(it.subtotal),
          batchNumber: it.batch?.batchNumber || undefined,
          isCompounding: it.isCompoundingComponent,
        })),
        subtotal: Number(s.subtotal),
        compoundingFee: Number(s.compoundingFee),
        embalaseFee: Number(s.embalaseFee),
        discountAmount: Number(s.discountAmount),
        totalAmount: Number(s.totalAmount),
        paymentMethod: meta.paymentLabel || s.payments?.[0]?.paymentMethod || "CASH",
        paymentNote: meta.paymentNote || s.payments?.[0]?.referenceNumber || undefined,
        cashGiven: Number(meta.cashGiven ?? s.totalAmount),
        roundingAmount: Number(meta.roundingAmount ?? 0),
        change: Number(meta.change ?? 0),
        cashier: s.createdBy?.name || "Kasir",
        businessName: s.business?.name || "Apotik Tamansari",
        businessAddress: s.business?.address || "Jl. Tamansari No. 45, Bandung",
        businessPhone: s.business?.phone || "022-2501234",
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
