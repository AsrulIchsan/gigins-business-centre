/**
 * POST /api/auth/login
 * Database-backed authentication dengan Neon Postgres (Prisma) + bcryptjs + HTTP-Only JWT Cookie.
 * Tanpa fallback password plaintext, tanpa hardcoded user dictionary, tanpa kebocoran detail error.
 */

import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import {
  signSessionToken,
  getPostLoginRedirect,
  TokenPayload,
  AuthSession,
} from "@/lib/auth";
import { logLogin, logActivity } from "@/lib/logger";
import { findDbUserByIdentifier, mapDbUserToBusinessAccesses } from "@/lib/user-storage";
import { getSessionControlState } from "@/lib/session-control";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  email: z.string().trim().min(1, "Email atau username wajib diisi.").max(200),
  password: z.string().min(1, "Password wajib diisi.").max(200),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Email atau username dan password wajib diisi." },
        { status: 400 }
      );
    }

    const { email: trimmedInput, password } = parsed.data;
    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "127.0.0.1";
    const userAgent = (request.headers.get("user-agent") ?? "Unknown Browser").slice(0, 400);

    // 1. Cari user di Neon Postgres (Prisma)
    const dbUser = await findDbUserByIdentifier(trimmedInput);

    // Akun DEVELOPER hanya boleh masuk melalui sublink khusus /login-dev
    if (!dbUser || dbUser.role === "DEVELOPER") {
      console.warn(`[Auth Login] Failed login attempt for unknown/restricted identifier from ${ipAddress}`);
      return NextResponse.json(
        { success: false, message: "Email atau password yang Anda masukkan salah." },
        { status: 401 }
      );
    }

    const businessAccesses = mapDbUserToBusinessAccesses(dbUser);
    const primaryBiz = businessAccesses[0];

    // 2. Validasi status akun aktif
    if (!dbUser.isActive) {
      await logLogin({
        userId: dbUser.id,
        userName: dbUser.name,
        userEmail: dbUser.email,
        role: dbUser.role,
        businessId: primaryBiz?.businessId,
        businessName: primaryBiz?.businessName ?? "Gigin's Business Centre",
        businessSlug: primaryBiz?.businessSlug ?? "all",
        ipAddress,
        userAgent,
        deviceInfo: userAgent,
        status: "FAILED",
        failReason: "Akun telah dinonaktifkan oleh Owner",
      }).catch(() => {});

      return NextResponse.json(
        {
          success: false,
          message: "Akun Anda telah dinonaktifkan oleh Owner. Silakan hubungi Administrator.",
        },
        { status: 403 }
      );
    }

    // 3. Verifikasi password strictly dengan bcrypt
    const isPasswordValid =
      typeof dbUser.hashedPassword === "string" &&
      dbUser.hashedPassword.length > 0 &&
      (await bcrypt.compare(password, dbUser.hashedPassword));

    if (!isPasswordValid) {
      await logLogin({
        userId: dbUser.id,
        userName: dbUser.name,
        userEmail: dbUser.email,
        role: dbUser.role,
        businessId: primaryBiz?.businessId,
        businessName: primaryBiz?.businessName ?? "Gigin's Business Centre",
        businessSlug: primaryBiz?.businessSlug ?? "all",
        ipAddress,
        userAgent,
        deviceInfo: userAgent,
        status: "FAILED",
        failReason: "Password salah",
      }).catch(() => {});

      return NextResponse.json(
        { success: false, message: "Email atau password yang Anda masukkan salah." },
        { status: 401 }
      );
    }

    // 4. Catat login sukses ke LoginHistory & ActivityLog (Neon Postgres)
    await logLogin({
      userId: dbUser.id,
      userName: dbUser.name,
      userEmail: dbUser.email,
      role: dbUser.role,
      businessId: primaryBiz?.businessId,
      businessName: primaryBiz?.businessName ?? "Gigin's Business Centre",
      businessSlug: primaryBiz?.businessSlug ?? "all",
      ipAddress,
      userAgent,
      deviceInfo: userAgent,
      status: "SUCCESS",
    }).catch(() => {});

    await logActivity({
      userId: dbUser.id,
      userName: dbUser.name,
      userRole: dbUser.role,
      businessId: primaryBiz?.businessId,
      businessName: primaryBiz?.businessName ?? "Gigin's Business Centre",
      businessSlug: primaryBiz?.businessSlug ?? "all",
      module: "USER",
      action: "LOGIN",
      entityId: dbUser.id,
      entityName: dbUser.name,
      description: `Pengguna ${dbUser.name} (${dbUser.role}) berhasil login melalui ${
        userAgent.includes("Mobile") ? "Perangkat Mobile / HP" : "Desktop Browser"
      }.`,
      ipAddress,
    }).catch(() => {});

    // 5. Bangun JWT session token dengan sessionEpoch aktif
    const { epoch: activeSessionEpoch } = await getSessionControlState();
    const tokenPayload: TokenPayload = {
      userId: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      platformRole: dbUser.role as TokenPayload["platformRole"],
      isActive: dbUser.isActive,
      businessAccesses,
      sessionEpoch: activeSessionEpoch,
    };

    const sessionToken = await signSessionToken(tokenPayload);

    const authSession: AuthSession = {
      user: {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        platformRole: dbUser.role as AuthSession["user"]["platformRole"],
        isActive: dbUser.isActive,
      },
      businessAccesses,
    };
    const redirectTo = getPostLoginRedirect(authSession);

    const response = NextResponse.json({
      success: true,
      user: {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: dbUser.role,
      },
      redirectTo,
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

    // Display-only profile cookie (tidak pernah dipercaya untuk otorisasi server)
    response.cookies.set(
      "user_profile",
      JSON.stringify({
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: dbUser.role,
      }),
      {
        httpOnly: false,
        secure: isHttps,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 7,
        path: "/",
      }
    );

    response.cookies.set("role", dbUser.role, {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });

    return response;
  } catch (err: any) {
    console.error("[Auth Login Error]", err?.message || err);
    return NextResponse.json(
      {
        success: false,
        message: "Terjadi kesalahan server saat proses login. Pastikan database dan konfigurasi server aktif.",
      },
      { status: 500 }
    );
  }
}
