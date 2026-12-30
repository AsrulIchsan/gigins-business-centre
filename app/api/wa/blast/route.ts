/**
 * API /api/wa/blast
 * Safe anti-ban batch WhatsApp sender.
 * Strictly caps each request to max 25 recipients (default batch size 10–15)
 * and logs real per-recipient status in Neon `WaLog`.
 * Never fakes delivery when gateway is offline — returns sequential `wa.me` queue instead.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { getWaConfig, sendWhatsAppText, buildWaMeUrl, normalizeWaPhone } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const recipientSchema = z.object({
  customerId: z.string().max(120).nullable().optional(),
  name: z.string().trim().min(1).max(150),
  phone: z.string().trim().min(8).max(40),
});

const blastSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  template: z.string().trim().min(1, "Isi pesan blast wajib diisi.").max(2000),
  recipients: z.array(recipientSchema).min(1, "Pilih minimal 1 customer.").max(25, "Maksimal 25 customer per batch agar nomor aman dari blokir WhatsApp."),
  delaySeconds: z.number().int().min(1).max(20).optional(),
});

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = blastSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Payload blast tidak valid." },
        { status: 400 }
      );
    }

    const { businessSlug, template, recipients } = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true, name: true },
    });
    const cfg = await getWaConfig(businessSlug);
    const hasActiveGateway =
      (cfg.mode === "BRIDGE" && Boolean(cfg.bridgeUrl)) ||
      (cfg.mode === "FONNTE" && Boolean(cfg.fonnteToken));

    const results: Array<{
      name: string;
      phone: string;
      status: "SENT" | "FAILED" | "MANUAL";
      error?: string;
      waMeUrl: string;
    }> = [];

    // Keep serverless execution safe: cap server-side delay at 2s/item when batch > 10
    const delayMs = hasActiveGateway
      ? Math.min(2500, Math.max(800, (parsed.data.delaySeconds ?? 2) * 1000))
      : 0;

    for (let i = 0; i < recipients.length; i++) {
      const r = recipients[i];
      const normPhone = normalizeWaPhone(r.phone);
      const personalized = template
        .replace(/\{nama\}|\{nama_pasien\}/gi, r.name)
        .replace(/\{bisnis\}/gi, business?.name || businessSlug);

      if (!hasActiveGateway) {
        results.push({
          name: r.name,
          phone: normPhone || r.phone,
          status: "MANUAL",
          waMeUrl: buildWaMeUrl(normPhone || r.phone, personalized),
        });
        continue;
      }

      if (i > 0 && delayMs > 0) {
        await sleep(delayMs);
      }

      const validCustomerId =
        r.customerId && !r.customerId.startsWith("ord-") ? r.customerId : null;
      const sendRes = await sendWhatsAppText({
        businessId: business?.id ?? null,
        businessSlug,
        phone: normPhone || r.phone,
        message: personalized,
        customerId: validCustomerId,
      });

      results.push({
        name: r.name,
        phone: normPhone || r.phone,
        status: sendRes.status,
        error: sendRes.error,
        waMeUrl: sendRes.waMeUrl,
      });
    }

    const sentCount = results.filter((x) => x.status === "SENT").length;
    const failedCount = results.filter((x) => x.status === "FAILED").length;
    const manualCount = results.filter((x) => x.status === "MANUAL").length;

    return NextResponse.json({
      success: true,
      mode: cfg.mode,
      summary: { total: results.length, sent: sentCount, failed: failedCount, manual: manualCount },
      results,
      message: hasActiveGateway
        ? `Batch selesai: ${sentCount} terkirim, ${failedCount} gagal.`
        : `Gateway belum aktif — disiapkan ${manualCount} tautan kirim manual wa.me bertahap.`,
    });
  } catch (err: any) {
    console.error("[WA Blast POST Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal memproses batch WhatsApp." }, { status: 500 });
  }
}
