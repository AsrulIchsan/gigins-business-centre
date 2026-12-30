/**
 * lib/session-control.ts
 * Server-only global session epoch & force-reload nonce backed by Neon Postgres (AppSetting).
 * Allows OWNER to immediately invalidate ALL active JWT sessions across every device
 * and broadcast a force-refresh signal to all tabs running VersionWatcher.
 */

import { prisma } from "@/lib/prisma";

export const SESSION_EPOCH_KEY = "global_session_epoch";
export const FORCE_RELOAD_NONCE_KEY = "force_reload_nonce";

const CACHE_TTL_MS = 3000; // 3 seconds per instance for fast lookups & near-instant revocation

interface SessionControlState {
  epoch: number;
  forceReloadNonce: string;
}

let cachedState: SessionControlState | null = null;
let cachedAt = 0;

export function clearSessionControlCache() {
  cachedState = null;
  cachedAt = 0;
}

/**
 * Returns the active global session epoch (minimum 1) and force-reload nonce.
 * Existing JWT tokens issued before sessionEpoch tracking have tokenEpoch = 0 < 1,
 * so they are automatically invalidated once deployed.
 */
export async function getSessionControlState(): Promise<SessionControlState> {
  const now = Date.now();
  if (cachedState && now - cachedAt < CACHE_TTL_MS) {
    return cachedState;
  }

  try {
    const rows = await prisma.appSetting.findMany({
      where: { key: { in: [SESSION_EPOCH_KEY, FORCE_RELOAD_NONCE_KEY] } },
      select: { key: true, value: true },
    });

    const map = new Map(rows.map((r) => [r.key, r.value]));
    const parsedEpoch = parseInt(map.get(SESSION_EPOCH_KEY) || "1", 10);
    const epoch = Number.isFinite(parsedEpoch) && parsedEpoch >= 1 ? parsedEpoch : 1;
    const forceReloadNonce = map.get(FORCE_RELOAD_NONCE_KEY) || "0";

    cachedState = { epoch, forceReloadNonce };
    cachedAt = now;
    return cachedState;
  } catch (err: any) {
    console.warn("[SessionControl] Fallback read error:", err?.message || err);
    return cachedState || { epoch: 1, forceReloadNonce: "0" };
  }
}

/**
 * Increments global_session_epoch and rotates force_reload_nonce in Neon Postgres.
 * Immediately invalidates ALL currently active login sessions across all devices.
 */
export async function bumpGlobalSessionEpoch(
  updatedById?: string
): Promise<SessionControlState> {
  const current = await getSessionControlState();
  const nextEpoch = current.epoch + 1;
  const nextNonce = String(Date.now());

  await prisma.$transaction([
    prisma.appSetting.upsert({
      where: { key: SESSION_EPOCH_KEY },
      update: {
        value: String(nextEpoch),
        description: "Global JWT session epoch — bump to invalidate all active sessions",
        updatedById: updatedById || null,
      },
      create: {
        key: SESSION_EPOCH_KEY,
        value: String(nextEpoch),
        description: "Global JWT session epoch — bump to invalidate all active sessions",
        updatedById: updatedById || null,
      },
    }),
    prisma.appSetting.upsert({
      where: { key: FORCE_RELOAD_NONCE_KEY },
      update: {
        value: nextNonce,
        description: "Force-refresh nonce broadcast to all connected clients via /api/version",
        updatedById: updatedById || null,
      },
      create: {
        key: FORCE_RELOAD_NONCE_KEY,
        value: nextNonce,
        description: "Force-refresh nonce broadcast to all connected clients via /api/version",
        updatedById: updatedById || null,
      },
    }),
  ]);

  const nextState = { epoch: nextEpoch, forceReloadNonce: nextNonce };
  cachedState = nextState;
  cachedAt = Date.now();
  return nextState;
}
