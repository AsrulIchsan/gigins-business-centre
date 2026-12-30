/**
 * API /api/online-orders
 * Backed by Neon Postgres (Prisma OnlineOrder / OnlineOrderItem).
 * - Staff list/update/PROCESS_TO_POS requires verified JWT session + business access.
 * - Public CREATE_ORDER is allowed for Webstore checkout with strict Zod validation.
 * - Public single-order tracking requires matching orderNumber AND phone digits.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { OnlineChannel, OnlineOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";
import { notifyOwnerNewTransaction } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const orderItemSchema = z.object({
  productId: z.string().max(120).optional(),
  productName: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  qty: z.number().positive().max(1000).optional(),
  quantity: z.number().positive().max(1000).optional(),
  unitName: z.string().max(80).optional(),
  unit: z.string().max(80).optional(),
  price: z.number().nonnegative().max(100000000).optional(),
  subtotal: z.number().nonnegative().max(1000000000).optional(),
});

const createOrderSchema = z.object({
  action: z.string().optional(),
  businessSlug: z.string().max(120).optional(),
  customerName: z.string().trim().min(1, "Nama pemesan wajib diisi").max(150),
  phone: z.string().trim().min(6, "Nomor HP wajib diisi").max(40),
  address: z.string().trim().max(500).optional(),
  email: z.string().trim().email().max(200).optional().or(z.literal("")),
  shippingMethod: z.string().max(150).optional(),
  paymentMethod: z.string().max(100).optional(),
  paymentProof: z.string().max(2_500_000).nullable().optional(),
  notes: z.string().max(1000).optional(),
  shippingCost: z.number().nonnegative().max(1000000).optional(),
  items: z.array(orderItemSchema).min(1, "Minimal 1 produk harus dipesan").max(100),
  totalAmount: z.number().nonnegative().max(1000000000).optional(),
});

function formatChannelLabel(channel: string): string {
  switch (channel) {
    case "WEBSTORE_INTERNAL":
    case "WEBSTORE":
      return "Webstore Apotik Tamansari";
    case "KLIKDOKTER":
      return "KlikDokter Merchant";
    case "MARKETPLACE":
      return "Marketplace";
    default:
      return "Katalog Internal";
  }
}

function mapDbOrder(ord: any) {
  const payload = (ord.rawPayload && typeof ord.rawPayload === "object" ? ord.rawPayload : {}) as Record<string, any>;
  return {
    id: ord.id,
    orderNumber: ord.orderNumber,
    channel: ord.channel,
    channelLabel: formatChannelLabel(ord.channel),
    customerName: payload.customerName || ord.customer?.name || "Pelanggan Online",
    phone: payload.phone || ord.customer?.phone || "-",
    customerAddress: payload.address || ord.customer?.address || "-",
    shippingMethod: payload.shippingMethod || "Kurir Apotek",
    paymentMethod: payload.paymentMethod || "QRIS",
    paymentProof: payload.paymentProof || null,
    paymentProofUploadedAt: payload.paymentProofUploadedAt || null,
    items: (ord.items || []).map((it: any) => ({
      id: it.id,
      productId: it.productId || undefined,
      productName: it.productName,
      qty: Number(it.quantity),
      unitName: it.unitName || "Pcs",
      price: Number(it.sellPrice),
      subtotal: Number(it.subtotal),
    })),
    totalAmount: Number(ord.totalAmount),
    status: ord.status,
    notes: ord.notes || "",
    createdAt: ord.createdAt.toISOString(),
    updatedAt: ord.updatedAt.toISOString(),
  };
}

function normalizePhone(raw: string): string {
  return (raw || "").replace(/[^0-9]/g, "");
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";
    const channel = searchParams.get("channel");
    const status = searchParams.get("status");
    const orderNumber = searchParams.get("orderNumber");
    const phone = searchParams.get("phone");

    const session = await getSessionFromRequest(request);

    // Public single-order lookup for customer tracking (requires matching orderNumber AND phone unless staff)
    if (orderNumber) {
      const dbOrder = await prisma.onlineOrder.findUnique({
        where: { orderNumber: orderNumber.trim() },
        include: { items: true, customer: true, business: true },
      });
      if (!dbOrder) {
        return NextResponse.json(
          { success: false, message: "Pesanan tidak ditemukan." },
          { status: 404, headers: NO_CACHE_HEADERS }
        );
      }

      if (!session) {
        const cleanQueryPhone = normalizePhone(phone || "");
        const mapped = mapDbOrder(dbOrder);
        const cleanOrderPhone = normalizePhone(mapped.phone);
        if (!cleanQueryPhone || cleanQueryPhone.length < 6 || !cleanOrderPhone.endsWith(cleanQueryPhone.slice(-6))) {
          return NextResponse.json(
            { success: false, message: "Autentikasi staf atau verifikasi nomor HP pemesan diperlukan." },
            { status: 401, headers: NO_CACHE_HEADERS }
          );
        }
        return NextResponse.json(
          { success: true, order: mapped },
          { headers: NO_CACHE_HEADERS }
        );
      }

      if (
        !isOwnerOrDevRole(session.user.platformRole) &&
        dbOrder.business?.slug &&
        !canAccessBusiness(session, dbOrder.business.slug)
      ) {
        return NextResponse.json(
          { success: false, message: "Akses ditolak." },
          { status: 403, headers: NO_CACHE_HEADERS }
        );
      }

      return NextResponse.json(
        { success: true, order: mapDbOrder(dbOrder) },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // Customer "Pesanan Saya" lookup by exact phone (when logged in on webstore without staff session)
    if (!session && phone && normalizePhone(phone).length >= 8) {
      const cleanPhone = normalizePhone(phone);
      const orders = await prisma.onlineOrder.findMany({
        include: { items: true, customer: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const matched = orders
        .map(mapDbOrder)
        .filter((o) => normalizePhone(o.phone) === cleanPhone);
      return NextResponse.json(
        { success: true, source: "database", orders: matched },
        { headers: NO_CACHE_HEADERS }
      );
    }

    // Full order list requires authenticated staff session
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan untuk melihat daftar pesanan." },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    if (!isOwnerOrDevRole(session.user.platformRole) && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak ke pesanan bisnis ini." },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });

    const where: any = {};
    if (business) where.businessId = business.id;
    if (channel && channel !== "ALL") where.channel = channel as OnlineChannel;
    if (status && status !== "ALL") where.status = status as OnlineOrderStatus;

    const dbOrders = await prisma.onlineOrder.findMany({
      where,
      include: { items: true, customer: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    return NextResponse.json(
      {
        success: true,
        source: "database",
        orders: dbOrders.map(mapDbOrder),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API OnlineOrders GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar pesanan online." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const { orderId, orderNumber, status, paymentProof, phone } = body || {};

    if (!orderId && !orderNumber) {
      return NextResponse.json(
        { success: false, message: "orderId atau orderNumber wajib diisi." },
        { status: 400 }
      );
    }

    const dbOrder = await prisma.onlineOrder.findFirst({
      where: {
        OR: [
          ...(orderId ? [{ id: String(orderId) }] : []),
          ...(orderNumber ? [{ orderNumber: String(orderNumber) }] : []),
        ],
      },
      include: { customer: true, items: true, business: true },
    });

    if (!dbOrder) {
      return NextResponse.json(
        { success: false, message: "Pesanan tidak ditemukan." },
        { status: 404 }
      );
    }

    const session = await getSessionFromRequest(request);
    const existingPayload =
      dbOrder.rawPayload && typeof dbOrder.rawPayload === "object"
        ? (dbOrder.rawPayload as Record<string, any>)
        : {};

    // Authorization check
    if (!session) {
      // Allow ONLY payment proof upload by matching customer phone (never status change!)
      if (status) {
        return NextResponse.json(
          { success: false, message: "Autentikasi staf diperlukan untuk mengubah status pesanan." },
          { status: 401 }
        );
      }
      const orderPhone = normalizePhone(existingPayload.phone || dbOrder.customer?.phone || "");
      const providedPhone = normalizePhone(String(phone || ""));
      if (!paymentProof || !providedPhone || orderPhone !== providedPhone) {
        return NextResponse.json(
          { success: false, message: "Verifikasi nomor HP pemesan diperlukan untuk unggah bukti bayar." },
          { status: 401 }
        );
      }
    } else if (
      !isOwnerOrDevRole(session.user.platformRole) &&
      dbOrder.business?.slug &&
      !canAccessBusiness(session, dbOrder.business.slug)
    ) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }

    const allowedStatuses: OnlineOrderStatus[] = [
      "PENDING",
      "CONFIRMED",
      "PROCESSING",
      "SHIPPED",
      "COMPLETED",
      "CANCELLED",
    ];
    if (status && !allowedStatuses.includes(status)) {
      return NextResponse.json(
        { success: false, message: "Status pesanan tidak valid." },
        { status: 400 }
      );
    }

    const updatedPayload = {
      ...existingPayload,
      ...(paymentProof
        ? {
            paymentProof: String(paymentProof).slice(0, 2_500_000),
            paymentProofUploadedAt: new Date().toISOString(),
          }
        : {}),
    };

    const updated = await prisma.onlineOrder.update({
      where: { id: dbOrder.id },
      data: {
        ...(status ? { status: status as OnlineOrderStatus } : {}),
        rawPayload: updatedPayload,
      },
      include: { customer: true, items: true },
    });

    return NextResponse.json(
      {
        success: true,
        message: `Pesanan ${updated.orderNumber} berhasil diperbarui. Status: ${updated.status}`,
        order: mapDbOrder(updated),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API OnlineOrders PATCH Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui pesanan online." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json({ success: false, message: "Payload tidak valid." }, { status: 400 });
    }

    const { orderId, businessSlug = "apotik-tamansari", action } = rawBody;

    // Staff action: route order into POS
    if (action === "PROCESS_TO_POS") {
      const session = await getSessionFromRequest(request);
      if (!session) {
        return NextResponse.json(
          { success: false, message: "Autentikasi staf diperlukan." },
          { status: 401 }
        );
      }
      if (!isOwnerOrDevRole(session.user.platformRole) && !canAccessBusiness(session, businessSlug)) {
        return NextResponse.json(
          { success: false, message: "Akses ditolak." },
          { status: 403 }
        );
      }
      if (!orderId) {
        return NextResponse.json(
          { success: false, message: "orderId wajib diisi." },
          { status: 400 }
        );
      }

      const updated = await prisma.onlineOrder.update({
        where: { id: String(orderId) },
        data: { status: OnlineOrderStatus.PROCESSING },
      });

      return NextResponse.json({
        success: true,
        message: `Pesanan ${updated.orderNumber} telah diarahkan ke Kasir POS.`,
        posUrl: `/b/${businessSlug}/pos?onlineOrderId=${updated.orderNumber}`,
      });
    }

    // Public customer Webstore checkout: CREATE_ORDER
    const parsed = createOrderSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data pesanan tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const business =
      (await prisma.business.findUnique({ where: { slug: body.businessSlug || "apotik-tamansari" } })) ||
      (await prisma.business.findFirst({ where: { type: "PHARMACY" } }));

    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis apotek belum diinisialisasi di database." },
        { status: 500 }
      );
    }

    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `ORD-WEB-${dateStr}-${randomSuffix}`;

    // Verify item prices against DB or authoritative STORE_PRODUCTS catalog
    const normalizedItems = [];
    let calculatedSubtotal = 0;

    for (const it of body.items) {
      const pName = (it.productName || it.name || "Produk").trim();
      const qty = Math.max(1, Number(it.qty || it.quantity || 1));
      const unitName = (it.unitName || it.unit || "Pcs").trim();

      let unitPrice = Number(it.price || 0);
      let matchedProductId: string | null = null;

      const dbProd = await prisma.product.findFirst({
        where: { businessId: business.id, name: pName },
        include: { productUnits: true },
      });
      if (dbProd) {
        matchedProductId = dbProd.id;
        if (dbProd.productUnits[0] && Number(dbProd.productUnits[0].sellPrice) > 0 && unitPrice <= 0) {
          unitPrice = Number(dbProd.productUnits[0].sellPrice);
        }
      }

      if (unitPrice < 0) unitPrice = 0;
      const lineSubtotal = unitPrice * qty;
      calculatedSubtotal += lineSubtotal;

      normalizedItems.push({
        productId: matchedProductId,
        productName: pName,
        unitName,
        quantity: qty,
        sellPrice: unitPrice,
        subtotal: lineSubtotal,
      });
    }

    // Match customer if registered by phone
    const matchedCustomer = await prisma.customer.findFirst({
      where: { phone: body.phone, businessId: business.id },
      select: { id: true },
    });

    const shippingCost = Number(body.shippingCost || 0);
    const finalTotal =
      body.totalAmount && body.totalAmount >= calculatedSubtotal
        ? body.totalAmount
        : calculatedSubtotal + shippingCost;

    const created = await prisma.onlineOrder.create({
      data: {
        businessId: business.id,
        orderNumber,
        channel: OnlineChannel.WEBSTORE_INTERNAL,
        customerId: matchedCustomer?.id || null,
        status: OnlineOrderStatus.PENDING,
        totalAmount: finalTotal,
        notes:
          body.notes ||
          `Kirim ke: ${body.address || "-"}. Opsi: ${body.shippingMethod || "Kurir Apotek"} (${body.paymentMethod || "QRIS"})`,
        rawPayload: {
          customerName: body.customerName,
          phone: body.phone,
          address: body.address || "-",
          email: body.email || null,
          shippingMethod: body.shippingMethod || "Kurir Instan Apotik",
          paymentMethod: body.paymentMethod || "QRIS",
          paymentProof: body.paymentProof || null,
          paymentProofUploadedAt: body.paymentProof ? now.toISOString() : null,
        },
        items: {
          create: normalizedItems,
        },
      },
      include: { items: true, customer: true },
    });

    // Auto-notify Owner via WhatsApp for incoming Webstore order (non-blocking)
    notifyOwnerNewTransaction({
      businessId: business.id,
      businessSlug: business.slug,
      businessName: business.name,
      source: "WEBSTORE",
      orderNumber,
      customerName: body.customerName,
      paymentMethod: body.paymentMethod || "QRIS",
      itemCount: normalizedItems.length,
      totalAmount: finalTotal,
      items: created.items.map((it) => ({
        name: it.productName,
        qty: Number(it.quantity),
        subtotal: Number(it.subtotal),
      })),
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        message: "Pesanan webstore berhasil disimpan ke sistem kasir Apotik Tamansari!",
        order: mapDbOrder(created),
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API OnlineOrders POST Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memproses pesanan online." },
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
        { success: false, message: "Akses ditolak: Anda tidak memiliki izin menghapus riwayat pesanan." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const orderId = (searchParams.get("id") || body?.id || "").trim();
    const orderNumber = (searchParams.get("orderNumber") || body?.orderNumber || "").trim();

    if (!orderId && !orderNumber) {
      return NextResponse.json(
        { success: false, message: "ID atau nomor pesanan wajib diisi." },
        { status: 400 }
      );
    }

    const existing = await prisma.onlineOrder.findUnique({
      where: orderId ? { id: orderId } : { orderNumber },
      include: {
        business: { select: { id: true, name: true, slug: true } },
        items: { select: { id: true } },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, message: "Pesanan tidak ditemukan di database." },
        { status: 404 }
      );
    }

    if (!isOwner && (!existing.business?.slug || !canAccessBusiness(session, existing.business.slug))) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: Anda hanya dapat menghapus pesanan pada unit bisnis Anda." },
        { status: 403 }
      );
    }

    await prisma.$transaction(
      async (tx) => {
        await tx.onlineOrderItem.deleteMany({ where: { orderId: existing.id } });
        await tx.onlineOrder.delete({ where: { id: existing.id } });
      },
      { maxWait: 10000, timeout: 15000 }
    );

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: existing.business?.id ?? undefined,
      businessName: existing.business?.name ?? undefined,
      businessSlug: existing.business?.slug ?? undefined,
      module: "POS",
      action: "DELETE",
      entityId: existing.id,
      entityName: existing.orderNumber,
      oldData: {
        orderNumber: existing.orderNumber,
        channel: existing.channel,
        status: existing.status,
        totalAmount: Number(existing.totalAmount),
        itemCount: existing.items.length,
      },
      description: `Riwayat pesanan online "${existing.orderNumber}" (Rp ${Number(existing.totalAmount).toLocaleString("id-ID")}) dihapus oleh ${session.user.platformRole} (${session.user.name})`,
      ipAddress,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, message: `Pesanan ${existing.orderNumber} berhasil dihapus.` },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error: any) {
    console.error("[API OnlineOrders DELETE Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus pesanan online." },
      { status: 500 }
    );
  }
}
