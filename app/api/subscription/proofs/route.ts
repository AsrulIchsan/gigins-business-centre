/**
 * API /api/subscription/proofs
 * Allows OWNER (and DEVELOPER) to submit and track transfer payment proofs.
 * - GET: lists metadata (no inline base64 image) + auto-generated token once APPROVED
 * - POST: validates compressed image (<1MB JPEG/PNG/WebP), anti-spam max 3 PENDING, saves proof
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole, isDeveloperRole } from "@/lib/auth";
import { getSubscriptionAccessStatus } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const MAX_BYTES = 1024 * 1024;
const DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

const submitSchema = z.object({
  proofDataUrl: z.string().min(30, "Foto bukti transfer wajib diunggah.").max(1_600_000, "Ukuran foto melebihi batas 1 MB."),
  amountRupiah: z.number().int().nonnegative().max(100_000_000).optional(),
  notes: z.string().trim().max(400).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }

    const where = isDeveloperRole(session.user.platformRole)
      ? {}
      : { submittedById: session.user.id };

    const proofs = await prisma.subscriptionPaymentProof.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        submittedByName: true,
        amountRupiah: true,
        proofSizeBytes: true,
        notes: true,
        status: true,
        reviewedAt: true,
        reviewNotes: true,
        issuedTokenId: true,
        issuedTokenCode: true,
        issuedDuration: true,
        createdAt: true,
      },
    });

    const tokenIds = proofs.map((p) => p.issuedTokenId).filter((id): id is string => Boolean(id));
    const tokenStatuses = tokenIds.length
      ? await prisma.subscriptionToken.findMany({
          where: { id: { in: tokenIds } },
          select: { id: true, status: true, redeemedAt: true },
        })
      : [];
    const statusMap = new Map(tokenStatuses.map((t) => [t.id, t]));

    return NextResponse.json({
      success: true,
      proofs: proofs.map((p) => {
        const linked = p.issuedTokenId ? statusMap.get(p.issuedTokenId) : undefined;
        return {
          ...p,
          imageUrl: `/api/subscription/proof-image/${p.id}`,
          // Only reveal the issued token code when APPROVED
          issuedTokenCode: p.status === "APPROVED" ? p.issuedTokenCode : null,
          issuedTokenStatus: linked?.status ?? null,
          issuedTokenRedeemedAt: linked?.redeemedAt ?? null,
        };
      }),
    });
  } catch (err: any) {
    console.error("[Subscription Proofs GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat riwayat bukti transfer." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Hanya Owner yang dapat mengirim bukti transfer." },
        { status: 403 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = submitSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data bukti transfer tidak valid." },
        { status: 400 }
      );
    }

    const match = DATA_URL_RE.exec(parsed.data.proofDataUrl);
    if (!match) {
      return NextResponse.json(
        { success: false, message: "Format foto bukti transfer harus JPG, PNG, atau WebP." },
        { status: 400 }
      );
    }
    const sizeBytes = Buffer.byteLength(match[1], "base64");
    if (sizeBytes <= 0 || sizeBytes >= MAX_BYTES) {
      return NextResponse.json(
        { success: false, message: "Ukuran foto bukti transfer harus di bawah 1 MB." },
        { status: 400 }
      );
    }

    // Anti-spam: limit pending submissions per user
    const pendingCount = await prisma.subscriptionPaymentProof.count({
      where: { submittedById: session.user.id, status: "PENDING" },
    });
    if (pendingCount >= 3) {
      return NextResponse.json(
        {
          success: false,
          message: "Masih ada 3 bukti transfer yang menunggu verifikasi Developer. Harap tunggu konfirmasi terlebih dahulu.",
        },
        { status: 429 }
      );
    }

    const sub = await getSubscriptionAccessStatus();
    const amountRupiah =
      parsed.data.amountRupiah !== undefined && parsed.data.amountRupiah > 0
        ? parsed.data.amountRupiah
        : sub.priceRupiah;

    const created = await prisma.subscriptionPaymentProof.create({
      data: {
        submittedById: session.user.id,
        submittedByName: session.user.name,
        amountRupiah,
        proofDataUrl: parsed.data.proofDataUrl,
        proofSizeBytes: sizeBytes,
        notes: parsed.data.notes || null,
        status: "PENDING",
      },
      select: {
        id: true,
        submittedByName: true,
        amountRupiah: true,
        proofSizeBytes: true,
        notes: true,
        status: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Bukti transfer berhasil dikirim! Menunggu verifikasi & persetujuan Developer.",
      proof: {
        ...created,
        imageUrl: `/api/subscription/proof-image/${created.id}`,
      },
    });
  } catch (err: any) {
    console.error("[Subscription Proofs POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal mengirim bukti transfer." },
      { status: 500 }
    );
  }
}
