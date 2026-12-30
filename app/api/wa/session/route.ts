/**
 * API /api/wa/session
 * Proxies WhatsApp QR login status, connect (QR generation), and logout
 * to the lightweight companion worker (`scripts/wa-bridge`).
 * Zero media/history sync on Vercel or Neon.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { getWaConfig, callWaBridge } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const slugSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
});

function checkManage(
  session: NonNullable<Awaited<ReturnType<typeof getSessionFromRequest>>>,
  businessSlug: string
): boolean {
  if (isOwnerOrDevRole(session.user.platformRole)) return true;
  return session.businessAccesses.some(
    (a) => a.businessSlug === businessSlug && (a.role === "OWNER" || a.role === "MANAGER")
  );
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    if (!checkManage(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const cfg = await getWaConfig(businessSlug);
    if (cfg.mode !== "BRIDGE" || !cfg.bridgeUrl) {
      return NextResponse.json({
        success: true,
        state: cfg.mode === "FONNTE" && cfg.fonnteToken ? "FONNTE_CONFIGURED" : "NOT_CONFIGURED",
        mode: cfg.mode,
        syncMedia: false,
        qrDataUrl: null,
        connectedPhone: null,
        connectedName: null,
      });
    }

    const res = await callWaBridge(cfg, "/status", { method: "GET", timeoutMs: 10000 });
    if (!res.ok) {
      return NextResponse.json({
        success: true,
        state: "UNREACHABLE",
        mode: "BRIDGE",
        syncMedia: false,
        qrDataUrl: null,
        connectedPhone: null,
        connectedName: null,
        message: res.data?.message || "WA Bridge tidak dapat dijangkau.",
      });
    }

    return NextResponse.json({
      success: true,
      mode: "BRIDGE",
      state: res.data?.state || "DISCONNECTED",
      qrDataUrl: res.data?.qrDataUrl || null,
      connectedPhone: res.data?.connectedPhone || null,
      connectedName: res.data?.connectedName || null,
      syncMedia: false,
      lastError: res.data?.lastError || null,
    });
  } catch (err: any) {
    console.error("[WA Session GET Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal memeriksa sesi WhatsApp." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }
    const rawBody = await request.json().catch(() => ({}));
    const parsed = slugSchema.safeParse(rawBody);
    const businessSlug = parsed.success ? parsed.data.businessSlug : "apotik-tamansari";
    if (!checkManage(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const cfg = await getWaConfig(businessSlug);
    if (!cfg.bridgeUrl) {
      return NextResponse.json(
        {
          success: false,
          code: "BRIDGE_NOT_CONFIGURED",
          message:
            "URL WA Bridge (worker QR) belum diisi. Jalankan scripts/wa-bridge di VPS/Railway lalu masukkan URL & secret pada pengaturan.",
        },
        { status: 400 }
      );
    }

    const res = await callWaBridge(cfg, "/connect", { method: "POST", timeoutMs: 15000 });
    if (!res.ok) {
      return NextResponse.json(
        { success: false, message: res.data?.message || "Gagal memulai sesi QR WhatsApp." },
        { status: res.status >= 400 && res.status < 600 ? res.status : 502 }
      );
    }

    return NextResponse.json({
      success: true,
      state: res.data?.state || "CONNECTING",
      qrDataUrl: res.data?.qrDataUrl || null,
      connectedPhone: res.data?.connectedPhone || null,
      connectedName: res.data?.connectedName || null,
      syncMedia: false,
    });
  } catch (err: any) {
    console.error("[WA Session POST Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal meminta QR login WhatsApp." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    if (!checkManage(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const cfg = await getWaConfig(businessSlug);
    if (!cfg.bridgeUrl) {
      return NextResponse.json({ success: true, state: "DISCONNECTED" });
    }

    await callWaBridge(cfg, "/logout", { method: "POST", timeoutMs: 10000 });
    return NextResponse.json({
      success: true,
      state: "DISCONNECTED",
      message: "Sesi WhatsApp berhasil diputuskan.",
    });
  } catch (err: any) {
    console.error("[WA Session DELETE Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal memutuskan sesi WhatsApp." }, { status: 500 });
  }
}
