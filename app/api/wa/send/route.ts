/**
 * API /api/wa/send
 * Send a single text-only WhatsApp message (e.g. receipt from POS/Order History or direct CRM chat).
 * Honestly returns `waMeUrl` fallback if gateway is not connected (never fakes delivery!).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { sendWhatsAppText } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const sendSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  phone: z.string().trim().min(8, "Nomor WhatsApp tidak valid.").max(40),
  message: z.string().trim().min(1, "Isi pesan wajib diisi.").max(3000),
  customerId: z.string().trim().max(120).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = sendSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data pesan tidak valid." },
        { status: 400 }
      );
    }

    const { businessSlug, phone, message, customerId } = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });

    const result = await sendWhatsAppText({
      businessId: business?.id ?? null,
      businessSlug,
      phone,
      message,
      customerId: customerId ?? null,
    });

    return NextResponse.json({
      success: result.ok,
      ...result,
      message: result.ok
        ? "Pesan WhatsApp berhasil terkirim!"
        : result.error || "Gateway belum aktif — gunakan tombol Buka WhatsApp (wa.me).",
    });
  } catch (err: any) {
    console.error("[WA Send POST Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal mengirim pesan WhatsApp." }, { status: 500 });
  }
}
