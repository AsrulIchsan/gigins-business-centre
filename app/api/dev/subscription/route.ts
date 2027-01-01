/**
 * API /api/dev/subscription
 * STRICT DEVELOPER-ONLY endpoint (401 unauth, 403 for OWNER / MANAGER / KASIR).
 * - GET: config + live status + masked token history
 * - PATCH: toggle subscription enforcement ON/OFF, update price, QRIS image (<1MB), note, WA
 * - POST: GENERATE_TOKEN (default 30 days, CSPRNG, returns plaintext ONCE), REVOKE_TOKEN, SET_EXPIRY
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest } from "@/lib/auth";
import {
  getSubscriptionAccessStatus,
  saveSubscriptionConfig,
  generateSubscriptionTokenCode,
  resetSubscriptionExpiry,
} from "@/lib/subscription";

export const dynamic = "force-dynamic";

const MAX_QRIS_BYTES = 1024 * 1024; // 1 MB strict
const DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  originalPriceRupiah: z.number().nonnegative().max(100_000_000).optional(),
  priceRupiah: z.number().nonnegative().max(100_000_000).optional(),
  yearlyOriginalPriceRupiah: z.number().nonnegative().max(500_000_000).optional(),
  yearlyPriceRupiah: z.number().nonnegative().max(500_000_000).optional(),
  qrisImageUrl: z.string().max(1_600_000).nullable().optional(),
  paymentNote: z.string().max(600).optional(),
  whatsappContact: z.string().max(40).optional(),
});

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("GENERATE_TOKEN"),
    count: z.number().int().min(1).max(10).default(1),
    durationDays: z.number().int().min(1).max(365).default(30),
    notes: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal("REVOKE_TOKEN"),
    tokenId: z.string().trim().min(1).max(120),
  }),
  z.object({
    action: z.literal("SET_EXPIRY"),
    expiresAt: z.string().trim().max(60).nullable(),
  }),
]);

async function requireDeveloper(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return {
      session: null,
      error: NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      ),
    };
  }
  if (session.user.platformRole !== "DEVELOPER") {
    return {
      session: null,
      error: NextResponse.json(
        { success: false, message: "Akses ditolak: khusus akun Developer." },
        { status: 403 }
      ),
    };
  }
  return { session, error: null };
}

export async function GET(request: NextRequest) {
  try {
    const { error } = await requireDeveloper(request);
    if (error) return error;

    const [status, tokens] = await Promise.all([
      getSubscriptionAccessStatus(true),
      prisma.subscriptionToken.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          codeMasked: true,
          durationDays: true,
          status: true,
          notes: true,
          createdAt: true,
          redeemedByName: true,
          redeemedAt: true,
          periodStart: true,
          periodEnd: true,
          revokedAt: true,
        },
      }),
    ]);

    const counts = {
      total: tokens.length,
      unused: tokens.filter((t) => t.status === "UNUSED").length,
      redeemed: tokens.filter((t) => t.status === "REDEEMED").length,
      revoked: tokens.filter((t) => t.status === "REVOKED").length,
    };

    return NextResponse.json({
      success: true,
      subscription: status,
      counts,
      tokens,
    });
  } catch (err: any) {
    console.error("[Dev Subscription GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat data subscription developer." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { session, error } = await requireDeveloper(request);
    if (error || !session) return error!;

    const rawBody = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data konfigurasi tidak valid." },
        { status: 400 }
      );
    }

    const patch: any = {};
    if (parsed.data.enabled !== undefined) patch.enabled = parsed.data.enabled;
    if (parsed.data.originalPriceRupiah !== undefined) {
      patch.originalPriceRupiah = parsed.data.originalPriceRupiah;
    }
    if (parsed.data.priceRupiah !== undefined) patch.priceRupiah = parsed.data.priceRupiah;
    if (parsed.data.yearlyOriginalPriceRupiah !== undefined) {
      patch.yearlyOriginalPriceRupiah = parsed.data.yearlyOriginalPriceRupiah;
    }
    if (parsed.data.yearlyPriceRupiah !== undefined) {
      patch.yearlyPriceRupiah = parsed.data.yearlyPriceRupiah;
    }
    if (parsed.data.paymentNote !== undefined) patch.paymentNote = parsed.data.paymentNote;
    if (parsed.data.whatsappContact !== undefined) patch.whatsappContact = parsed.data.whatsappContact;

    if (parsed.data.qrisImageUrl !== undefined) {
      if (parsed.data.qrisImageUrl === null || parsed.data.qrisImageUrl === "") {
        patch.qrisImageUrl = "";
      } else {
        const match = DATA_URL_RE.exec(parsed.data.qrisImageUrl);
        if (!match) {
          return NextResponse.json(
            { success: false, message: "Format QRIS harus JPG, PNG, atau WebP." },
            { status: 400 }
          );
        }
        const bytes = Buffer.byteLength(match[1], "base64");
        if (bytes <= 0 || bytes >= MAX_QRIS_BYTES) {
          return NextResponse.json(
            { success: false, message: "Ukuran gambar QRIS harus di bawah 1 MB." },
            { status: 400 }
          );
        }
        patch.qrisImageUrl = parsed.data.qrisImageUrl;
      }
    }

    await saveSubscriptionConfig(patch, session.user.id);
    const status = await getSubscriptionAccessStatus(true);

    return NextResponse.json({
      success: true,
      message:
        parsed.data.enabled !== undefined
          ? parsed.data.enabled
            ? "Sistem token akses DIAKTIFKAN — Owner wajib menggunakan token valid."
            : "Sistem token akses DINONAKTIFKAN — Owner bebas mengakses seluruh bisnis tanpa token."
          : "Pengaturan QRIS & subscription berhasil disimpan.",
      subscription: status,
    });
  } catch (err: any) {
    console.error("[Dev Subscription PATCH Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui pengaturan subscription." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { session, error } = await requireDeveloper(request);
    if (error || !session) return error!;

    const rawBody = await request.json().catch(() => null);
    const parsed = postSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Perintah tidak valid." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "GENERATE_TOKEN") {
      const { count, durationDays, notes } = parsed.data;
      const generated: Array<{
        id: string;
        code: string;
        codeMasked: string;
        durationDays: number;
        notes: string | null;
      }> = [];

      for (let i = 0; i < count; i++) {
        const { code, codeHash, codePrefix, codeMasked } = generateSubscriptionTokenCode();
        const created = await prisma.subscriptionToken.create({
          data: {
            codeHash,
            codePrefix,
            codeMasked,
            durationDays,
            status: "UNUSED",
            notes: notes || null,
            createdById: session.user.id,
          },
          select: { id: true, codeMasked: true, durationDays: true, notes: true },
        });
        generated.push({
          id: created.id,
          code,
          codeMasked: created.codeMasked,
          durationDays: created.durationDays,
          notes: created.notes,
        });
      }

      return NextResponse.json({
        success: true,
        message: `${generated.length} token akses (${durationDays} hari) berhasil dibuat. Salin sekarang karena kode penuh hanya ditampilkan satu kali.`,
        generatedTokens: generated,
      });
    }

    if (parsed.data.action === "REVOKE_TOKEN") {
      const res = await prisma.subscriptionToken.updateMany({
        where: { id: parsed.data.tokenId, status: "UNUSED" },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      if (res.count === 0) {
        return NextResponse.json(
          { success: false, message: "Token tidak ditemukan atau sudah dipakai/dicabut." },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        message: "Token berhasil dicabut.",
      });
    }

    if (parsed.data.action === "SET_EXPIRY") {
      const raw = parsed.data.expiresAt;
      let validIso: string | null = null;
      if (raw) {
        const d = new Date(raw);
        if (isNaN(d.getTime())) {
          return NextResponse.json(
            { success: false, message: "Format tanggal berakhir tidak valid." },
            { status: 400 }
          );
        }
        validIso = d.toISOString();
      }
      await resetSubscriptionExpiry(validIso, session.user.id);
      const status = await getSubscriptionAccessStatus(true);
      return NextResponse.json({
        success: true,
        message: validIso
          ? `Masa aktif diperbarui hingga ${new Date(validIso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB.`
          : "Masa aktif token dikosongkan (expired jika fitur diaktifkan).",
        subscription: status,
      });
    }

    return NextResponse.json({ success: false, message: "Aksi tidak dikenali." }, { status: 400 });
  } catch (err: any) {
    console.error("[Dev Subscription POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memproses aksi token subscription." },
      { status: 500 }
    );
  }
}
