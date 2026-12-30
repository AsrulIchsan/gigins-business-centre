/**
 * API /api/subscription/status
 * Returns live subscription status.
 * - OWNER & DEVELOPER: receives billing & QRIS info needed for renewal.
 * - MANAGER / KASIR: receives minimal { enabled, isActive, isExpired } boolean only.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { getSubscriptionAccessStatus } from "@/lib/subscription";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }

    const status = await getSubscriptionAccessStatus();
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json({
        success: true,
        subscription: {
          enabled: status.enabled,
          isActive: status.isActive,
          isInGracePeriod: status.isInGracePeriod,
          isExpired: status.isExpired,
          isLocked: status.isLocked,
        },
      });
    }

    return NextResponse.json({
      success: true,
      subscription: status,
    });
  } catch (err: any) {
    console.error("[Subscription Status GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memeriksa status langganan." },
      { status: 500 }
    );
  }
}
