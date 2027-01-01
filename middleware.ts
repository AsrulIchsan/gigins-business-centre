/**
 * GIGIN'S BUSINESS CENTRE — Next.js Route Protection Middleware
 * Proteksi ketat tanpa hardcoded secret maupun bypass mock session:
 * 1. Secret wajib dari env NEXTAUTH_SECRET / AUTH_SECRET (fail-closed)
 * 2. Tanpa session token valid -> redirect ke /login
 * 3. Role OWNER -> akses bebas ke /hub dan seluruh unit bisnis
 * 4. Role MANAGER & KASIR -> terisolasi pada bisnis yang ditugaskan, dilarang masuk /hub
 * 5. User sudah login membuka /login -> redirect otomatis ke dashboard masing-masing
 * 6. Aset statis publik termasuk /manifest.json & /favicon.ico tidak di-redirect
 */

import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose/jwt/verify";

interface TokenPayload {
  userId: string;
  email: string;
  name: string;
  platformRole: string;
  isActive: boolean;
  businessAccesses: {
    businessId: string;
    businessSlug: string;
    role: string;
  }[];
  sessionEpoch?: number;
}

function clearAuthCookies(response: NextResponse): NextResponse {
  for (const name of ["session_token", "user_profile", "role", "session"]) {
    response.cookies.set(name, "", {
      httpOnly: name === "session_token" || name === "role" || name === "session",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
      expires: new Date(0),
    });
  }
  return response;
}

async function fetchCurrentSessionEpoch(request: NextRequest): Promise<number | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(new URL("/api/version", request.url), {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return typeof data?.sessionEpoch === "number" ? data.sessionEpoch : null;
  } catch {
    return null;
  }
}

function getSecretBytes(): Uint8Array | null {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret || secret.trim().length < 16) return null;
  return new TextEncoder().encode(secret.trim());
}

async function verifyToken(token: string): Promise<TokenPayload | null> {
  const secret = getSecretBytes();
  if (!secret || !token) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    if (!payload.userId || !payload.isActive) return null;
    return payload as unknown as TokenPayload;
  } catch {
    return null;
  }
}

function withSecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "SAMEORIGIN");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  return response;
}

// Public endpoints (pages)
const PUBLIC_PATHS = [
  "/login",
  "/login-dev",
  "/store",
  "/webstore",
];

function isPublicAsset(pathname: string): boolean {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/public") ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.json" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname.match(/\.(png|jpg|jpeg|gif|webp|svg|ico|css|js|woff|woff2|webmanifest)$/) !== null
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Lewati file statis (termasuk manifest.json dan favicon.ico)
  if (isPublicAsset(pathname)) {
    return withSecurityHeaders(NextResponse.next());
  }

  // Subdomain Webstore Handling
  const host = request.headers.get("host") || "";
  const isStoreSubdomain =
    host.startsWith("store.") ||
    host.startsWith("webstore.") ||
    host.startsWith("shop.");

  if (isStoreSubdomain) {
    if (pathname === "/") {
      return withSecurityHeaders(NextResponse.rewrite(new URL("/store", request.url)));
    }
    const INTERNAL_PREFIXES = [
      "/pos",
      "/online-orders",
      "/hub",
      "/b/",
      "/pembelian",
      "/inventory",
      "/master",
      "/akuntansi",
      "/crm",
      "/laporan",
      "/settings",
      "/dev",
      "/login-dev",
    ];
    if (INTERNAL_PREFIXES.some((p) => pathname.startsWith(p))) {
      return withSecurityHeaders(NextResponse.redirect(new URL("/store", request.url)));
    }
    if (
      !pathname.startsWith("/store") &&
      !pathname.startsWith("/api") &&
      !pathname.startsWith("/_next") &&
      !/^\/[^/]+\/tanya-asisten-ai(\/|$)/.test(pathname)
    ) {
      return withSecurityHeaders(NextResponse.rewrite(new URL(`/store${pathname}`, request.url)));
    }
  }

  // Alias /webstore -> rewrite ke /store
  if (pathname === "/webstore" || pathname.startsWith("/webstore/")) {
    const target = pathname.replace(/^\/webstore/, "/store");
    return withSecurityHeaders(NextResponse.rewrite(new URL(target, request.url)));
  }

  // Biarkan REST API melewati middleware agar mengembalikan JSON 401/403 (bukan HTML redirect).
  // Setiap route handler API memvalidasi JWT session_token & RBAC masing-masing.
  if (pathname.startsWith("/api/")) {
    return withSecurityHeaders(NextResponse.next());
  }

  const sessionToken = request.cookies.get("session_token")?.value;
  const payload = sessionToken ? await verifyToken(sessionToken) : null;

  // 1. Jika pengguna membuka halaman /login
  if (pathname === "/login") {
    if (payload && payload.isActive) {
      const serverEpoch = await fetchCurrentSessionEpoch(request);
      const tokenEpoch = typeof payload.sessionEpoch === "number" ? payload.sessionEpoch : 0;
      if (serverEpoch !== null && tokenEpoch < serverEpoch) {
        // Sesi sudah dicabut global — bersihkan cookie lama & tampilkan halaman login (anti redirect loop)
        const res = NextResponse.next();
        return withSecurityHeaders(clearAuthCookies(res));
      }
      if (payload.platformRole === "DEVELOPER") {
        return withSecurityHeaders(NextResponse.redirect(new URL("/dev", request.url)));
      }
      if (payload.platformRole === "OWNER") {
        return withSecurityHeaders(NextResponse.redirect(new URL("/hub", request.url)));
      }
      const firstAccess = Array.isArray(payload.businessAccesses) ? payload.businessAccesses[0] : undefined;
      const targetSlug = firstAccess?.businessSlug || "apotik-tamansari";
      const targetUrl =
        firstAccess?.role === "KASIR"
          ? `/b/${targetSlug}/pos`
          : `/b/${targetSlug}/dashboard`;
      return withSecurityHeaders(NextResponse.redirect(new URL(targetUrl, request.url)));
    }
    return withSecurityHeaders(NextResponse.next());
  }

  // 1b. Halaman login khusus Developer (/login-dev)
  if (pathname === "/login-dev") {
    if (payload && payload.isActive && payload.platformRole === "DEVELOPER") {
      const serverEpoch = await fetchCurrentSessionEpoch(request);
      const tokenEpoch = typeof payload.sessionEpoch === "number" ? payload.sessionEpoch : 0;
      if (serverEpoch !== null && tokenEpoch < serverEpoch) {
        return withSecurityHeaders(clearAuthCookies(NextResponse.next()));
      }
      return withSecurityHeaders(NextResponse.redirect(new URL("/dev", request.url)));
    }
    return withSecurityHeaders(NextResponse.next());
  }

  // Halaman publik webstore & Tanya Asisten Obat AI (/[businessSlug]/tanya-asisten-ai)
  const isPublicAiChat = /^\/[^/]+\/tanya-asisten-ai(\/|$)/.test(pathname);
  if (
    isPublicAiChat ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return withSecurityHeaders(NextResponse.next());
  }

  // 2. Proteksi Halaman: Jika belum login atau token kadaluarsa -> Lempar ke /login
  if (!payload || !payload.isActive) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("callbackUrl", pathname);
    }
    const response = NextResponse.redirect(loginUrl);
    if (sessionToken) {
      clearAuthCookies(response);
    }
    return withSecurityHeaders(response);
  }

  // 3. Routing Root "/" -> Redirect sesuai role
  if (pathname === "/") {
    if (payload.platformRole === "DEVELOPER") {
      return withSecurityHeaders(NextResponse.redirect(new URL("/dev", request.url)));
    }
    if (payload.platformRole === "OWNER") {
      return withSecurityHeaders(NextResponse.redirect(new URL("/hub", request.url)));
    }
    const firstAccess = Array.isArray(payload.businessAccesses) ? payload.businessAccesses[0] : undefined;
    const targetSlug = firstAccess?.businessSlug || "apotik-tamansari";
    const targetUrl =
      firstAccess?.role === "KASIR"
        ? `/b/${targetSlug}/pos`
        : `/b/${targetSlug}/dashboard`;
    return withSecurityHeaders(NextResponse.redirect(new URL(targetUrl, request.url)));
  }

  // 3b. Proteksi Developer Console (/dev) — HANYA UNTUK ROLE DEVELOPER
  if (pathname.startsWith("/dev")) {
    if (payload.platformRole !== "DEVELOPER") {
      if (payload.platformRole === "OWNER") {
        return withSecurityHeaders(NextResponse.redirect(new URL("/hub", request.url)));
      }
      return withSecurityHeaders(NextResponse.redirect(new URL("/login-dev", request.url)));
    }
    return withSecurityHeaders(NextResponse.next());
  }

  // 4. Proteksi Portal Owner (/hub) — HANYA UNTUK ROLE OWNER atau DEVELOPER
  if (pathname.startsWith("/hub")) {
    if (payload.platformRole !== "OWNER" && payload.platformRole !== "DEVELOPER") {
      const firstAccess = Array.isArray(payload.businessAccesses) ? payload.businessAccesses[0] : undefined;
      const targetSlug = firstAccess?.businessSlug || "apotik-tamansari";
      const targetUrl =
        firstAccess?.role === "KASIR"
          ? `/b/${targetSlug}/pos`
          : `/b/${targetSlug}/dashboard`;
      return withSecurityHeaders(NextResponse.redirect(new URL(targetUrl, request.url)));
    }
    return withSecurityHeaders(NextResponse.next());
  }

  // 5. Proteksi Rute Multi-Bisnis (/b/[businessSlug]/*)
  if (pathname.startsWith("/b/")) {
    const segments = pathname.split("/");
    const slug = segments[2];

    if (payload.platformRole === "OWNER" || payload.platformRole === "DEVELOPER") {
      return withSecurityHeaders(NextResponse.next());
    }

    const accesses = Array.isArray(payload.businessAccesses) ? payload.businessAccesses : [];
    const hasAccess = accesses.some((a) => a.businessSlug === slug);

    if (!hasAccess) {
      const assignedAccess = accesses[0];
      if (assignedAccess) {
        const fallbackUrl =
          assignedAccess.role === "KASIR"
            ? `/b/${assignedAccess.businessSlug}/pos`
            : `/b/${assignedAccess.businessSlug}/dashboard`;
        return withSecurityHeaders(NextResponse.redirect(new URL(fallbackUrl, request.url)));
      }
      return withSecurityHeaders(NextResponse.redirect(new URL("/login", request.url)));
    }
  }

  // 6a. Proteksi Halaman Pesanan (SP PBF) — OWNER, DEVELOPER, atau KASIR unit apotek
  const isPesananRoute =
    pathname.startsWith("/inventory/pesanan") ||
    /^\/b\/[^/]+\/inventory\/pesanan(\/|$)/.test(pathname);
  if (
    isPesananRoute &&
    payload.platformRole !== "OWNER" &&
    payload.platformRole !== "DEVELOPER"
  ) {
    const accesses = Array.isArray(payload.businessAccesses) ? payload.businessAccesses : [];
    const targetSlugMatch = pathname.match(/^\/b\/([^/]+)\//);
    const requestedSlug = targetSlugMatch ? targetSlugMatch[1] : null;
    const hasPharmacyKasirAccess = accesses.some((a) => {
      const isApotik = a.businessSlug === "apotik-tamansari" || a.businessSlug.startsWith("apotik");
      if (!isApotik || a.role !== "KASIR") return false;
      return requestedSlug ? a.businessSlug === requestedSlug : true;
    });
    if (!hasPharmacyKasirAccess) {
      const firstAccess = accesses[0];
      const fallbackSlug = firstAccess?.businessSlug || "apotik-tamansari";
      const fallbackUrl =
        firstAccess?.role === "KASIR"
          ? `/b/${fallbackSlug}/pos`
          : `/b/${fallbackSlug}/dashboard`;
      return withSecurityHeaders(NextResponse.redirect(new URL(fallbackUrl, request.url)));
    }
  }

  // 6b. Proteksi Halaman PBF & Tagihan, Pembelian & Laporan/Akuntansi — HANYA UNTUK ROLE OWNER
  //     (Catatan: /laporan/stok-alert tetap terbuka karena tautan stok dari dashboard operasional)
  const isOwnerOnlyRoute =
    pathname.startsWith("/inventory/pbf") ||
    pathname.startsWith("/pembelian") ||
    pathname.startsWith("/akuntansi") ||
    pathname === "/laporan" ||
    pathname.startsWith("/laporan/shift") ||
    pathname.startsWith("/laporan/analitik") ||
    /^\/b\/[^/]+\/(inventory\/pbf|pembelian|akuntansi)(\/|$)/.test(pathname) ||
    /^\/b\/[^/]+\/laporan(\/(shift|analitik))?\/?$/.test(pathname);
  if (
    isOwnerOnlyRoute &&
    payload.platformRole !== "OWNER" &&
    payload.platformRole !== "DEVELOPER"
  ) {
    const accesses = Array.isArray(payload.businessAccesses) ? payload.businessAccesses : [];
    const firstAccess = accesses[0];
    const targetSlug = firstAccess?.businessSlug || "apotik-tamansari";
    const targetUrl =
      firstAccess?.role === "KASIR"
        ? `/b/${targetSlug}/pos`
        : `/b/${targetSlug}/dashboard`;
    return withSecurityHeaders(NextResponse.redirect(new URL(targetUrl, request.url)));
  }

  return withSecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
