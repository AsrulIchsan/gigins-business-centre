/**
 * API /api/wa/config
 * Per-business WhatsApp gateway configuration (masked secrets on GET).
 * GET: OWNER / DEVELOPER / MANAGER of business (read-only status flags for KASIR receipt UI).
 * PUT: strictly OWNER / DEVELOPER / branch MANAGER.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { getWaConfig, saveWaConfig, maskWaConfig } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const putSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  mode: z.enum(["BRIDGE", "FONNTE", "MANUAL"]).optional(),
  bridgeUrl: z.string().trim().max(300).optional(),
  bridgeApiKey: z.string().max(300).optional(),
  fonnteToken: z.string().max(300).optional(),
  ownerPhone: z.string().trim().max(40).optional(),
  ownerNotifyEnabled: z.boolean().optional(),
  dailyReportEnabled: z.boolean().optional(),
  dailyReportTime: z.string().regex(/^\d{2}:\d{2}$/, "Format jam harus HH:mm").optional(),
  blastBatchSize: z.number().int().min(1).max(25).optional(),
  blastDelaySeconds: z.number().int().min(3).max(60).optional(),
});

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

    const cfg = await getWaConfig(businessSlug);
    const bizAccess = session.businessAccesses.find((a) => a.businessSlug === businessSlug);
    const canManage = isOwner || bizAccess?.role === "MANAGER";

    if (!canManage) {
      return NextResponse.json({
        success: true,
        config: {
          mode: cfg.mode,
          hasGateway:
            (cfg.mode === "BRIDGE" && Boolean(cfg.bridgeUrl)) ||
            (cfg.mode === "FONNTE" && Boolean(cfg.fonnteToken)),
          syncMedia: false,
        },
      });
    }

    return NextResponse.json({
      success: true,
      config: maskWaConfig(cfg),
    });
  } catch (err: any) {
    console.error("[WA Config GET Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal memuat konfigurasi WhatsApp." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = putSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Konfigurasi tidak valid." },
        { status: 400 }
      );
    }

    const { businessSlug, ...patch } = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const bizAccess = session.businessAccesses.find((a) => a.businessSlug === businessSlug);
    if (!isOwner && bizAccess?.role !== "MANAGER") {
      return NextResponse.json(
        { success: false, message: "Hanya Owner atau Manajer yang dapat mengubah pengaturan WhatsApp." },
        { status: 403 }
      );
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });

    const saved = await saveWaConfig(businessSlug, business?.id ?? null, patch, session.user.id);
    return NextResponse.json({
      success: true,
      message: "Pengaturan WhatsApp berhasil disimpan (sinkronisasi media nonaktif).",
      config: maskWaConfig(saved),
    });
  } catch (err: any) {
    console.error("[WA Config PUT Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal menyimpan konfigurasi WhatsApp." }, { status: 500 });
  }
}
