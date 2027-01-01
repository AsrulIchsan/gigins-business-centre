/**
 * API /api/dev/payment-proofs
 * STRICT DEVELOPER-ONLY endpoint (401 unauth, 403 for OWNER / MANAGER / KASIR).
 * - GET: list all transfer payment proofs + status counts
 * - POST: APPROVE (atomically generates a CSPRNG SubscriptionToken and attaches it to the proof) or REJECT
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest } from "@/lib/auth";
import { generateSubscriptionTokenCode } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("APPROVE"),
    proofId: z.string().trim().min(1).max(120),
    durationDays: z.number().int().min(1).max(365).default(30),
    reviewNotes: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("REJECT"),
    proofId: z.string().trim().min(1).max(120),
    reviewNotes: z.string().trim().max(300).optional(),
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

    const proofs = await prisma.subscriptionPaymentProof.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        submittedById: true,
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
    const tokens = tokenIds.length
      ? await prisma.subscriptionToken.findMany({
          where: { id: { in: tokenIds } },
          select: { id: true, status: true, codeMasked: true, redeemedAt: true },
        })
      : [];
    const tokenMap = new Map(tokens.map((t) => [t.id, t]));

    const counts = {
      total: proofs.length,
      pending: proofs.filter((p) => p.status === "PENDING").length,
      approved: proofs.filter((p) => p.status === "APPROVED").length,
      rejected: proofs.filter((p) => p.status === "REJECTED").length,
    };

    return NextResponse.json({
      success: true,
      counts,
      proofs: proofs.map((p) => {
        const linked = p.issuedTokenId ? tokenMap.get(p.issuedTokenId) : undefined;
        return {
          ...p,
          imageUrl: p.proofSizeBytes > 0 ? `/api/subscription/proof-image/${p.id}` : null,
          issuedTokenMasked: linked?.codeMasked ?? null,
          issuedTokenStatus: linked?.status ?? null,
          issuedTokenRedeemedAt: linked?.redeemedAt ?? null,
        };
      }),
    });
  } catch (err: any) {
    console.error("[Dev Payment Proofs GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar bukti transfer." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { session, error } = await requireDeveloper(request);
    if (error || !session) return error!;

    const rawBody = await request.json().catch(() => null);
    const parsed = actionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Perintah tidak valid." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "REJECT") {
      const updated = await prisma.subscriptionPaymentProof.updateMany({
        where: { id: parsed.data.proofId, status: "PENDING" },
        data: {
          status: "REJECTED",
          reviewedAt: new Date(),
          reviewNotes:
            parsed.data.reviewNotes || "Bukti transfer belum dapat diverifikasi. Silakan kirim ulang foto yang jelas.",
        },
      });
      if (updated.count !== 1) {
        return NextResponse.json(
          { success: false, message: "Bukti transfer tidak ditemukan atau sudah diproses." },
          { status: 409 }
        );
      }
      return NextResponse.json({
        success: true,
        message: "Bukti transfer ditolak.",
      });
    }

    // APPROVE: atomically claim PENDING proof + generate CSPRNG 30-day token
    const { proofId, durationDays, reviewNotes } = parsed.data;
    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.subscriptionPaymentProof.findUnique({
        where: { id: proofId },
        select: { id: true, status: true, submittedByName: true },
      });
      if (!existing) {
        return { ok: false as const, status: 404, message: "Bukti transfer tidak ditemukan." };
      }
      if (existing.status !== "PENDING") {
        return { ok: false as const, status: 409, message: "Bukti transfer ini sudah diproses sebelumnya." };
      }

      const { code, codeHash, codePrefix, codeMasked } = generateSubscriptionTokenCode();
      const token = await tx.subscriptionToken.create({
        data: {
          codeHash,
          codePrefix,
          codeMasked,
          durationDays,
          status: "UNUSED",
          notes: `Auto dari bukti transfer ${existing.submittedByName}`,
          createdById: session.user.id,
        },
        select: { id: true, codeMasked: true, durationDays: true },
      });

      const claim = await tx.subscriptionPaymentProof.updateMany({
        where: { id: proofId, status: "PENDING" },
        data: {
          status: "APPROVED",
          reviewedAt: new Date(),
          reviewNotes: reviewNotes || `Disetujui — token ${durationDays} hari otomatis dikirim ke Owner.`,
          issuedTokenId: token.id,
          issuedTokenCode: code,
          issuedDuration: durationDays,
        },
      });

      if (claim.count !== 1) {
        throw new Error("CONCURRENT_PROOF_CLAIM");
      }

      return {
        ok: true as const,
        token: {
          id: token.id,
          code,
          codeMasked: token.codeMasked,
          durationDays: token.durationDays,
        },
      };
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { success: false, message: outcome.message },
        { status: outcome.status }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Bukti transfer disetujui! Token otomatis (${outcome.token.code}) telah dikirim ke halaman Token & Langganan Owner.`,
      token: outcome.token,
    });
  } catch (err: any) {
    if (err?.message === "CONCURRENT_PROOF_CLAIM") {
      return NextResponse.json(
        { success: false, message: "Bukti transfer sedang atau sudah diproses." },
        { status: 409 }
      );
    }
    console.error("[Dev Payment Proofs POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memverifikasi bukti transfer." },
      { status: 500 }
    );
  }
}
