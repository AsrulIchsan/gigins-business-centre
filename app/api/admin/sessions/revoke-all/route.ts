/**
 * POST /api/admin/sessions/revoke-all
 * OWNER-only command that:
 * 1. Increments global_session_epoch in Neon Postgres (immediately invalidates ALL active JWT sessions).
 * 2. Rotates force_reload_nonce (broadcasts immediate force-reload via /api/version to all connected tabs).
 * 3. Clears the caller's cookies so everyone (including the caller) logs in fresh.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { bumpGlobalSessionEpoch } from "@/lib/session-control";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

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
        { success: false, message: "Akses ditolak: perintah ini hanya untuk role OWNER." },
        { status: 403 }
      );
    }

    const nextState = await bumpGlobalSessionEpoch(session.user.id);
    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessName: "Gigin's Business Centre",
      businessSlug: "all",
      module: "SETTING",
      action: "UPDATE",
      entityId: "global_session_epoch",
      entityName: "Force Refresh & Reset Semua Sesi",
      newData: {
        epoch: nextState.epoch,
        forceReloadNonce: nextState.forceReloadNonce,
      },
      description: `OWNER (${session.user.name}) memutus paksa seluruh sesi aktif & mengirim perintah refresh global (epoch #${nextState.epoch}).`,
      ipAddress,
    }).catch(() => {});

    const response = NextResponse.json({
      success: true,
      message: `Semua sesi aktif berhasil diputus (epoch #${nextState.epoch}). Semua perangkat wajib login ulang.`,
      epoch: nextState.epoch,
      forceReloadNonce: nextState.forceReloadNonce,
    });

    const cookiesToClear = ["session_token", "user_profile", "role", "session"];
    for (const cookieName of cookiesToClear) {
      response.cookies.set(cookieName, "", {
        httpOnly: cookieName === "session_token" || cookieName === "role" || cookieName === "session",
        sameSite: "lax",
        maxAge: 0,
        path: "/",
        expires: new Date(0),
      });
    }

    return response;
  } catch (error: any) {
    console.error("[Revoke All Sessions Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memutus paksa semua sesi." },
      { status: 500 }
    );
  }
}
