/**
 * API /api/wa/logs
 * Reads real message delivery history from Neon `WaLog`.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });
    if (!business) {
      return NextResponse.json({ success: true, logs: [] });
    }

    const logs = await prisma.waLog.findMany({
      where: { businessId: business.id },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return NextResponse.json({
      success: true,
      logs: logs.map((l) => ({
        id: l.id,
        recipientName: l.customer?.name || "Kontak",
        phoneNumber: l.phoneNumber,
        message: l.message,
        status: l.status,
        error: l.error,
        sentAt: l.sentAt?.toISOString() || null,
        createdAt: l.createdAt.toISOString(),
      })),
    });
  } catch (err: any) {
    console.error("[WA Logs GET Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal memuat riwayat WhatsApp." }, { status: 500 });
  }
}
