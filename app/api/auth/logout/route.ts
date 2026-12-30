/**
 * POST /api/auth/logout
 * Hapus sesi pengguna, bersihkan cookie HTTP-Only, dan catat audit log logout.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

function clearSessionCookies(response: NextResponse) {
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
}

/**
 * GET /api/auth/logout
 * Digunakan oleh Server Layout saat sesi sudah kadaluarsa / dicabut (epoch lama),
 * sehingga cookie lama dibersihkan via HTTP header sebelum redirect ke /login (anti redirect loop).
 */
export async function GET(request: NextRequest) {
  const loginUrl = new URL("/login", request.url);
  const response = NextResponse.redirect(loginUrl);
  return clearSessionCookies(response);
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();

    if (session?.user && session.user.platformRole !== "DEVELOPER") {
      const ipAddress =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        request.headers.get("x-real-ip") ??
        "127.0.0.1";

      const primaryBiz = session.businessAccesses[0];
      await logActivity({
        userId: session.user.id,
        userName: session.user.name,
        userRole: session.user.platformRole,
        businessId: primaryBiz?.businessId,
        businessName: primaryBiz?.businessName ?? "Gigin's Business Centre",
        businessSlug: primaryBiz?.businessSlug ?? "all",
        module: "USER",
        action: "LOGOUT",
        entityId: session.user.id,
        entityName: session.user.name,
        description: `Pengguna ${session.user.name} (${session.user.email}) telah logout dari sistem.`,
        ipAddress,
      }).catch(() => {});
    }
  } catch (err) {
    console.warn("[Auth Logout] Error recording logout audit:", err);
  }

  const response = NextResponse.json({
    success: true,
    message: "Berhasil keluar dari sistem.",
  });

  // Hapus semua cookies sesi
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
}
