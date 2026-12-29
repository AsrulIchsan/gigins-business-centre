/**
 * API /api/webhooks/online-order
 * Fail-closed webhook receiver with secret validation & Neon Postgres persistence.
 */

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { z } from "zod";
import { OnlineChannel, OnlineOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const webhookSchema = z.object({
  channel: z.enum(["WEBSTORE_INTERNAL", "KLIKDOKTER", "MARKETPLACE", "WEBSTORE", "OTHER"]),
  externalOrderId: z.string().trim().min(1).max(120),
  customerName: z.string().trim().max(150).optional(),
  phone: z.string().trim().max(40).optional(),
  items: z
    .array(
      z.object({
        productName: z.string().trim().min(1).max(200),
        unitName: z.string().max(60).optional(),
        qty: z.number().positive().max(10000),
        price: z.number().nonnegative().max(1000000000),
      })
    )
    .max(100)
    .optional(),
  totalAmount: z.number().nonnegative().max(1000000000).optional(),
});

function verifySecret(provided: string | null, expected: string | null | undefined): boolean {
  if (!provided || !expected || expected.length < 12) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = webhookSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Payload webhook tidak valid." },
        { status: 400 }
      );
    }

    const { channel, externalOrderId, customerName, phone, items = [], totalAmount } = parsed.data;
    const providedSecret =
      request.headers.get("x-webhook-secret") ||
      request.headers.get("x-signature") ||
      null;

    // Look up per-channel secret or fall back to env var (fail-closed if neither configured)
    const channelConfig = await prisma.onlineChannelConfig
      .findUnique({ where: { channel: channel as OnlineChannel } })
      .catch(() => null);
    const expectedSecret = channelConfig?.webhookSecret || process.env.ONLINE_ORDER_WEBHOOK_SECRET;

    if (!expectedSecret) {
      return NextResponse.json(
        { success: false, message: "Webhook secret belum dikonfigurasi di server." },
        { status: 503 }
      );
    }
    if (!verifySecret(providedSecret, expectedSecret)) {
      return NextResponse.json(
        { success: false, message: "Signature webhook tidak valid." },
        { status: 401 }
      );
    }

    const business = await prisma.business.findFirst({ where: { type: "PHARMACY" } });
    if (!business) {
      return NextResponse.json({ success: false, message: "Bisnis apotek tidak ditemukan." }, { status: 500 });
    }

    const orderNumber = `ORD-${channel.slice(0, 3).toUpperCase()}-${externalOrderId.slice(-12)}`;
    const computedTotal =
      totalAmount !== undefined
        ? totalAmount
        : items.reduce((sum, it) => sum + it.qty * it.price, 0);

    const created = await prisma.onlineOrder.upsert({
      where: { orderNumber },
      update: {},
      create: {
        businessId: business.id,
        orderNumber,
        channel: channel as OnlineChannel,
        externalOrderId,
        status: OnlineOrderStatus.PENDING,
        totalAmount: computedTotal,
        rawPayload: {
          customerName: customerName || "Pelanggan Online",
          phone: phone || "-",
          externalOrderId,
        },
        items: {
          create: items.map((it) => ({
            productName: it.productName,
            unitName: it.unitName || "Pcs",
            quantity: it.qty,
            sellPrice: it.price,
            subtotal: it.qty * it.price,
          })),
        },
      },
    });

    return NextResponse.json({
      success: true,
      message: `Pesanan dari kanal ${channel} berhasil diterima dan disimpan.`,
      order: {
        id: created.id,
        orderNumber: created.orderNumber,
        channel: created.channel,
        externalOrderId: created.externalOrderId,
        totalAmount: Number(created.totalAmount),
        status: created.status,
        receivedAt: created.createdAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error("[Webhook OnlineOrder Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memproses webhook." },
      { status: 500 }
    );
  }
}
