/**
 * API /api/subscription/redeem
 * Allows OWNER (or DEVELOPER for testing) to redeem a single-use 30-day access token.
 * Includes in-memory rate limit (10 attempts / 5 min per IP/user) + atomic DB claim.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { redeemSubscriptionToken, getSubscriptionAccessStatus } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const redeemSchema = z.object({
  code: z.string().trim().min(6, "Masukkan kode token akses.").max(64),
});

const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 10;
const attemptsMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  // Prune stale entries when map grows
  if (attemptsMap.size > 500) {
    for (const [k, v] of Array.from(attemptsMap.entries())) {
      if (v.resetAt <= now) attemptsMap.delete(k);
    }
  }
  const existing = attemptsMap.get(key);
  if (!existing || existing.resetAt <= now) {
    attemptsMap.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_MAX_ATTEMPTS) return false;
  existing.count += 1;
  return true;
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
        { success: false, message: "Akses ditolak: hanya Owner yang dapat mengaktifkan token." },
        { status: 403 }
      );
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    if (!checkRateLimit(`${session.user.id}:${ip}`)) {
      return NextResponse.json(
        { success: false, message: "Terlalu banyak percobaan token. Tunggu 5 menit lalu coba lagi." },
        { status: 429 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = redeemSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Kode token tidak valid." },
        { status: 400 }
      );
    }

    const res = await redeemSubscriptionToken(parsed.data.code, {
      id: session.user.id,
      name: session.user.name,
    });

    if (!res.ok) {
      return NextResponse.json(
        { success: false, message: res.message },
        { status: res.status }
      );
    }

    const subscription = await getSubscriptionAccessStatus(true);
    return NextResponse.json({
      success: true,
      message: `Token aktif! Masa berlaku diperpanjang +${res.durationDays} hari (sisa ${res.daysRemaining} hari).`,
      redeemed: res,
      subscription,
    });
  } catch (err: any) {
    console.error("[Subscription Redeem POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal mengaktifkan token akses." },
      { status: 500 }
    );
  }
}
