/**
 * lib/subscription.ts
 * Developer-controlled SaaS subscription token engine backed by Neon Postgres.
 * - `subscription_config` (AppSetting): enabled toggle, priceRupiah, qrisImageUrl, paymentNote, whatsappContact
 * - `subscription_state` (AppSetting): expiresAt, lastActivatedAt, lastTokenMasked, totalDaysAdded
 * - `SubscriptionToken` table: CSPRNG SHA-256 hashed 30-day tokens with atomic single-use redemption
 */

import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { AuthSession } from "@/lib/auth";

export const SUBSCRIPTION_CONFIG_KEY = "subscription_config";
export const SUBSCRIPTION_STATE_KEY = "subscription_state";

export interface SubscriptionConfig {
  enabled: boolean;
  originalPriceRupiah: number;
  priceRupiah: number;
  yearlyOriginalPriceRupiah: number;
  yearlyPriceRupiah: number;
  qrisImageUrl: string;
  paymentNote: string;
  whatsappContact: string;
  updatedAt: string;
}

export interface SubscriptionState {
  expiresAt: string | null;
  lastActivatedAt: string | null;
  lastTokenMasked: string | null;
  totalDaysAdded: number;
}

export const GRACE_PERIOD_HOURS = 24;
export const GRACE_PERIOD_MS = GRACE_PERIOD_HOURS * 60 * 60 * 1000;
export const REMINDER_DAYS_BEFORE = 3;

export interface SubscriptionAccessStatus {
  enabled: boolean;
  expiresAt: string | null;
  graceUntil: string | null;
  isActive: boolean;
  isInGracePeriod: boolean;
  isExpired: boolean;
  isLocked: boolean;
  shouldShowReminder: boolean;
  daysRemaining: number;
  graceHoursRemaining: number;
  lastActivatedAt: string | null;
  lastTokenMasked: string | null;
  totalDaysAdded: number;
  originalPriceRupiah: number;
  priceRupiah: number;
  yearlyOriginalPriceRupiah: number;
  yearlyPriceRupiah: number;
  hasQris: boolean;
  qrisImageUrl: string;
  paymentNote: string;
  whatsappContact: string;
}

const DEFAULT_CONFIG: SubscriptionConfig = {
  enabled: false,
  originalPriceRupiah: 749000,
  priceRupiah: 499000,
  yearlyOriginalPriceRupiah: 7499000,
  yearlyPriceRupiah: 4999000,
  qrisImageUrl: "",
  paymentNote:
    "Scan QRIS di atas lalu kirim bukti pembayaran ke Developer untuk mendapatkan token akses sesuai paket.",
  whatsappContact: "",
  updatedAt: new Date(0).toISOString(),
};

const DEFAULT_STATE: SubscriptionState = {
  expiresAt: null,
  lastActivatedAt: null,
  lastTokenMasked: null,
  totalDaysAdded: 0,
};

// Tiny short-lived cache (2s) so hot endpoints stay fast while toggles take effect almost immediately
let cacheEntry: { ts: number; config: SubscriptionConfig; state: SubscriptionState } | null = null;
const CACHE_TTL_MS = 2000;

export function invalidateSubscriptionCache() {
  cacheEntry = null;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export async function readSubscriptionRaw(bypassCache = false): Promise<{
  config: SubscriptionConfig;
  state: SubscriptionState;
}> {
  const now = Date.now();
  if (!bypassCache && cacheEntry && now - cacheEntry.ts < CACHE_TTL_MS) {
    return { config: cacheEntry.config, state: cacheEntry.state };
  }

  try {
    const rows = await prisma.appSetting.findMany({
      where: { key: { in: [SUBSCRIPTION_CONFIG_KEY, SUBSCRIPTION_STATE_KEY] } },
      select: { key: true, value: true },
    });
    const configRow = rows.find((r) => r.key === SUBSCRIPTION_CONFIG_KEY);
    const stateRow = rows.find((r) => r.key === SUBSCRIPTION_STATE_KEY);

    const config = parseJsonSafe<SubscriptionConfig>(configRow?.value, DEFAULT_CONFIG);
    const state = parseJsonSafe<SubscriptionState>(stateRow?.value, DEFAULT_STATE);

    cacheEntry = { ts: now, config, state };
    return { config, state };
  } catch (err: any) {
    console.error("[Subscription] Failed reading AppSetting:", err?.message || err);
    return { config: DEFAULT_CONFIG, state: DEFAULT_STATE };
  }
}

export async function getSubscriptionAccessStatus(
  bypassCache = false
): Promise<SubscriptionAccessStatus> {
  const { config, state } = await readSubscriptionRaw(bypassCache);
  const nowMs = Date.now();
  const expMs = state.expiresAt ? new Date(state.expiresAt).getTime() : NaN;
  const hasExpiry = Number.isFinite(expMs);
  const graceUntilMs = hasExpiry ? expMs + GRACE_PERIOD_MS : NaN;

  let isActive = true;
  let isInGracePeriod = false;
  let isExpired = false;
  let isLocked = false;
  let shouldShowReminder = false;
  let daysRemaining = 0;
  let graceHoursRemaining = 0;

  if (config.enabled) {
    if (!hasExpiry) {
      // Enabled, never activated yet -> locked immediately
      isActive = false;
      isInGracePeriod = false;
      isExpired = true;
      isLocked = true;
      shouldShowReminder = true;
    } else if (nowMs <= expMs) {
      // Normal active window
      daysRemaining = Math.max(1, Math.ceil((expMs - nowMs) / (1000 * 60 * 60 * 24)));
      isActive = true;
      isInGracePeriod = false;
      isExpired = false;
      isLocked = false;
      shouldShowReminder = daysRemaining <= REMINDER_DAYS_BEFORE;
    } else if (nowMs <= graceUntilMs) {
      // 1-day (24h) grace period after expiration -> access STILL allowed with urgent reminder
      graceHoursRemaining = Math.max(1, Math.ceil((graceUntilMs - nowMs) / (1000 * 60 * 60)));
      isActive = false;
      isInGracePeriod = true;
      isExpired = true;
      isLocked = false;
      shouldShowReminder = true;
    } else {
      // Grace period ended -> locked
      isActive = false;
      isInGracePeriod = false;
      isExpired = true;
      isLocked = true;
      shouldShowReminder = true;
    }
  }

  return {
    enabled: Boolean(config.enabled),
    expiresAt: state.expiresAt,
    graceUntil: hasExpiry ? new Date(graceUntilMs).toISOString() : null,
    isActive,
    isInGracePeriod,
    isExpired,
    isLocked,
    shouldShowReminder,
    daysRemaining,
    graceHoursRemaining,
    lastActivatedAt: state.lastActivatedAt,
    lastTokenMasked: state.lastTokenMasked,
    totalDaysAdded: Number(state.totalDaysAdded || 0),
    originalPriceRupiah: Number(config.originalPriceRupiah ?? DEFAULT_CONFIG.originalPriceRupiah),
    priceRupiah: Number(config.priceRupiah || 0),
    yearlyOriginalPriceRupiah: Number(
      config.yearlyOriginalPriceRupiah ?? DEFAULT_CONFIG.yearlyOriginalPriceRupiah
    ),
    yearlyPriceRupiah: Number(config.yearlyPriceRupiah ?? DEFAULT_CONFIG.yearlyPriceRupiah),
    hasQris: Boolean(config.qrisImageUrl),
    qrisImageUrl: config.qrisImageUrl || "",
    paymentNote: config.paymentNote || DEFAULT_CONFIG.paymentNote,
    whatsappContact: config.whatsappContact || "",
  };
}

/**
 * Guard helper for operational API routes.
 * Returns a 402 NextResponse ONLY after the 1-day grace period ends (isLocked = true).
 * DEVELOPER is ALWAYS allowed through.
 */
export async function checkSubscriptionBlock(
  session: AuthSession
): Promise<NextResponse | null> {
  if (session.user.platformRole === "DEVELOPER") return null;
  const status = await getSubscriptionAccessStatus();
  if (!status.isLocked) return null;

  return NextResponse.json(
    {
      success: false,
      code: "SUBSCRIPTION_EXPIRED",
      message:
        session.user.platformRole === "OWNER"
          ? "Masa aktif dan masa tenggang 1 hari telah berakhir. Silakan kirim bukti transfer dan aktifkan token di menu Token & Langganan."
          : "Akses sistem sedang ditangguhkan karena masa aktif langganan berakhir. Silakan hubungi Owner.",
    },
    { status: 402 }
  );
}

// ─── Token Generation & Hashing (CSPRNG + SHA-256) ───────────────────────────

const TOKEN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous 0/O/1/I

export function normalizeTokenCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashTokenCode(raw: string): string {
  return crypto.createHash("sha256").update(normalizeTokenCode(raw)).digest("hex");
}

export function generateSubscriptionTokenCode(): {
  code: string;
  codeHash: string;
  codePrefix: string;
  codeMasked: string;
} {
  const bytes = crypto.randomBytes(16);
  let chars = "";
  for (let i = 0; i < 16; i++) {
    chars += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  }
  const g1 = chars.slice(0, 4);
  const g2 = chars.slice(4, 8);
  const g3 = chars.slice(8, 12);
  const g4 = chars.slice(12, 16);
  const code = `GBC-${g1}-${g2}-${g3}-${g4}`;
  return {
    code,
    codeHash: hashTokenCode(code),
    codePrefix: `GBC-${g1}`,
    codeMasked: `GBC-${g1}-****-****-${g4}`,
  };
}

export async function saveSubscriptionConfig(
  patch: Partial<Omit<SubscriptionConfig, "updatedAt">>,
  updatedById?: string
): Promise<SubscriptionConfig> {
  const { config: current } = await readSubscriptionRaw(true);
  const next: SubscriptionConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    originalPriceRupiah:
      patch.originalPriceRupiah !== undefined
        ? Math.max(0, Math.round(Number(patch.originalPriceRupiah) || 0))
        : Number(current.originalPriceRupiah ?? DEFAULT_CONFIG.originalPriceRupiah),
    priceRupiah:
      patch.priceRupiah !== undefined
        ? Math.max(0, Math.round(Number(patch.priceRupiah) || 0))
        : current.priceRupiah,
    yearlyOriginalPriceRupiah:
      patch.yearlyOriginalPriceRupiah !== undefined
        ? Math.max(0, Math.round(Number(patch.yearlyOriginalPriceRupiah) || 0))
        : Number(current.yearlyOriginalPriceRupiah ?? DEFAULT_CONFIG.yearlyOriginalPriceRupiah),
    yearlyPriceRupiah:
      patch.yearlyPriceRupiah !== undefined
        ? Math.max(0, Math.round(Number(patch.yearlyPriceRupiah) || 0))
        : Number(current.yearlyPriceRupiah ?? DEFAULT_CONFIG.yearlyPriceRupiah),
    qrisImageUrl: patch.qrisImageUrl !== undefined ? patch.qrisImageUrl : current.qrisImageUrl,
    paymentNote: patch.paymentNote !== undefined ? patch.paymentNote : current.paymentNote,
    whatsappContact:
      patch.whatsappContact !== undefined ? patch.whatsappContact : current.whatsappContact,
    updatedAt: new Date().toISOString(),
  };

  await prisma.appSetting.upsert({
    where: { key: SUBSCRIPTION_CONFIG_KEY },
    update: {
      value: JSON.stringify(next),
      updatedById: updatedById ?? null,
    },
    create: {
      key: SUBSCRIPTION_CONFIG_KEY,
      value: JSON.stringify(next),
      description: "Konfigurasi subscription token & QRIS Developer",
      updatedById: updatedById ?? null,
    },
  });

  invalidateSubscriptionCache();
  return next;
}

export async function resetSubscriptionExpiry(
  expiresAt: string | null,
  updatedById?: string
): Promise<SubscriptionState> {
  const { state: current } = await readSubscriptionRaw(true);
  const next: SubscriptionState = {
    ...current,
    expiresAt,
  };
  await prisma.appSetting.upsert({
    where: { key: SUBSCRIPTION_STATE_KEY },
    update: {
      value: JSON.stringify(next),
      updatedById: updatedById ?? null,
    },
    create: {
      key: SUBSCRIPTION_STATE_KEY,
      value: JSON.stringify(next),
      description: "Status masa aktif subscription token",
      updatedById: updatedById ?? null,
    },
  });
  invalidateSubscriptionCache();
  return next;
}

/**
 * Atomically redeems an UNUSED token and extends active subscription by token.durationDays (default 30).
 * Uses conditional updateMany inside a transaction so concurrent double-redeems cannot succeed twice.
 */
export async function redeemSubscriptionToken(
  rawCode: string,
  user: { id: string; name: string }
): Promise<
  | {
      ok: true;
      durationDays: number;
      periodStart: string;
      periodEnd: string;
      codeMasked: string;
      daysRemaining: number;
    }
  | { ok: false; message: string; status: number }
> {
  const normalized = normalizeTokenCode(rawCode);
  if (normalized.length < 12) {
    return {
      ok: false,
      status: 400,
      message: "Format token akses tidak valid. Contoh: GBC-XXXX-XXXX-XXXX-XXXX.",
    };
  }

  const codeHash = hashTokenCode(normalized);

  const result = await prisma.$transaction(async (tx) => {
    const token = await tx.subscriptionToken.findUnique({ where: { codeHash } });
    if (!token) {
      return { ok: false as const, status: 404, message: "Token akses tidak ditemukan atau salah." };
    }
    if (token.status === "REDEEMED") {
      return { ok: false as const, status: 409, message: "Token ini sudah pernah digunakan sebelumnya." };
    }
    if (token.status === "REVOKED") {
      return { ok: false as const, status: 410, message: "Token ini telah dicabut oleh Developer." };
    }

    const now = new Date();
    const stateRow = await tx.appSetting.findUnique({ where: { key: SUBSCRIPTION_STATE_KEY } });
    const currentState = parseJsonSafe<SubscriptionState>(stateRow?.value, DEFAULT_STATE);
    const currentExpMs = currentState.expiresAt ? new Date(currentState.expiresAt).getTime() : NaN;
    const baseMs = Number.isFinite(currentExpMs) && currentExpMs > now.getTime() ? currentExpMs : now.getTime();

    const periodStart = new Date(baseMs);
    const periodEnd = new Date(baseMs + token.durationDays * 24 * 60 * 60 * 1000);

    const claim = await tx.subscriptionToken.updateMany({
      where: { id: token.id, status: "UNUSED" },
      data: {
        status: "REDEEMED",
        redeemedById: user.id,
        redeemedByName: user.name,
        redeemedAt: now,
        periodStart,
        periodEnd,
      },
    });

    if (claim.count !== 1) {
      return {
        ok: false as const,
        status: 409,
        message: "Token sedang atau sudah digunakan. Silakan coba token lain.",
      };
    }

    const nextState: SubscriptionState = {
      expiresAt: periodEnd.toISOString(),
      lastActivatedAt: now.toISOString(),
      lastTokenMasked: token.codeMasked,
      totalDaysAdded: Number(currentState.totalDaysAdded || 0) + token.durationDays,
    };

    await tx.appSetting.upsert({
      where: { key: SUBSCRIPTION_STATE_KEY },
      update: {
        value: JSON.stringify(nextState),
        updatedById: user.id,
      },
      create: {
        key: SUBSCRIPTION_STATE_KEY,
        value: JSON.stringify(nextState),
        description: "Status masa aktif subscription token",
        updatedById: user.id,
      },
    });

    const daysRemaining = Math.max(
      1,
      Math.ceil((periodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    );

    return {
      ok: true as const,
      durationDays: token.durationDays,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      codeMasked: token.codeMasked,
      daysRemaining,
    };
  });

  if (result.ok) {
    invalidateSubscriptionCache();
  }
  return result;
}
