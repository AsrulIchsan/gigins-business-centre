/**
 * POST /api/auth/login-dev
 * Exclusive login endpoint for DEVELOPER accounts ONLY (/login-dev).
 * - Rejects non-DEVELOPER accounts (including OWNER) with generic 401.
 * - Never writes developer login entries into OWNER's LoginHistory / ActivityLog.
 * - Grants full access across all active businesses plus Developer Subscription Console (/dev).
 */

import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { signSessionToken, TokenPayload, DEFAULT_PERMISSIONS, BusinessAccess } from "@/lib/auth";
import { getSessionControlState } from "@/lib/session-control";

export const dynamic = "force-dynamic";

const loginDevSchema = z.object({
  email: z.string().trim().email("Masukkan email developer yang valid.").max(200),
  password: z.string().min(1, "Password wajib diisi.").max(200),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = loginDevSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Kredensial developer tidak valid." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const { password } = parsed.data;

    const dbUser = await prisma.user.findUnique({ where: { email } });

    // Strictly require DEVELOPER role — OWNER/MANAGER/KASIR cannot sign in here
    if (!dbUser || dbUser.role !== "DEVELOPER" || !dbUser.isActive) {
      return NextResponse.json(
        { success: false, message: "Kredensial developer tidak valid." },
        { status: 401 }
      );
    }

    const isPasswordValid =
      typeof dbUser.hashedPassword === "string" &&
      dbUser.hashedPassword.length > 0 &&
      (await bcrypt.compare(password, dbUser.hashedPassword));

    if (!isPasswordValid) {
      return NextResponse.json(
        { success: false, message: "Kredensial developer tidak valid." },
        { status: 401 }
      );
    }

    // Grant OWNER-level businessAccesses across all active units for seamless inspection
    const allBusinesses = await prisma.business.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
      select: { id: true, slug: true, name: true, type: true },
    });

    const businessAccesses: BusinessAccess[] = allBusinesses.map((b) => ({
      businessId: b.id,
      businessSlug: b.slug,
      businessName: b.name,
      businessType: b.type as BusinessAccess["businessType"],
      role: "OWNER",
      permissions: [...DEFAULT_PERMISSIONS.OWNER],
    }));

    const { epoch: activeSessionEpoch } = await getSessionControlState();
    const tokenPayload: TokenPayload = {
      userId: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      platformRole: "DEVELOPER",
      isActive: dbUser.isActive,
      businessAccesses,
      sessionEpoch: activeSessionEpoch,
    };

    const sessionToken = await signSessionToken(tokenPayload);

    const response = NextResponse.json({
      success: true,
      user: {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: "DEVELOPER",
      },
      redirectTo: "/dev",
    });

    const isHttps =
      process.env.NODE_ENV === "production" ||
      request.nextUrl.protocol === "https:" ||
      request.headers.get("x-forwarded-proto") === "https";

    response.cookies.set("session_token", sessionToken, {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });

    response.cookies.set(
      "user_profile",
      JSON.stringify({
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: "DEVELOPER",
      }),
      {
        httpOnly: false,
        secure: isHttps,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 7,
        path: "/",
      }
    );

    response.cookies.set("role", "DEVELOPER", {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });

    return response;
  } catch (err: any) {
    console.error("[Auth Login-Dev Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Terjadi kesalahan server saat autentikasi developer." },
      { status: 500 }
    );
  }
}
