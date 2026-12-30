/**
 * GIGIN'S BUSINESS CENTRE — Real Database & JWT Auth System
 * Database-backed session management, RBAC, and secure HTTP-Only cookies.
 */

import { SignJWT, jwtVerify } from "jose";
import type { NextRequest } from "next/server";

// ─── Types ───────────────────────────────────────────────────────────────────

export type BusinessRole = "OWNER" | "MANAGER" | "KASIR";

export type Permission =
  | "can_void_sale"
  | "can_edit_price"
  | "can_view_hpp"
  | "can_stock_opname"
  | "can_approve_return"
  | "can_manage_users"
  | "can_view_reports"
  | "can_view_finance"
  | "can_delete_product"
  | "can_edit_purchase"
  | "can_approve_opname"
  | "can_manage_promo"
  | "can_export_data";

export type PlatformRole =
  | "DEVELOPER"
  | "OWNER"
  | "ADMIN"
  | "APOTEKER"
  | "TTK"
  | "KASIR"
  | "MANAJER";

export function isDeveloperRole(role?: string | null): boolean {
  return role === "DEVELOPER";
}

export function isOwnerOrDevRole(role?: string | null): boolean {
  return role === "OWNER" || role === "DEVELOPER";
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  platformRole: PlatformRole;
  isActive: boolean;
}

export interface BusinessAccess {
  businessId: string;
  businessSlug: string;
  businessName: string;
  businessType: "PHARMACY" | "RETAIL_TOYS" | "RETAIL_PLASTIC";
  role: BusinessRole;
  permissions: Permission[];
}

export interface AuthSession {
  user: SessionUser;
  businessAccesses: BusinessAccess[];
  currentBusinessSlug?: string;
}

export interface TokenPayload {
  userId: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
  isActive: boolean;
  businessAccesses: BusinessAccess[];
  sessionEpoch?: number;
}

// ─── JWT Configuration (Fail-Closed — NO Hardcoded Fallback Secret) ──────────

function getJwtSecretBytes(): Uint8Array | null {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret || secret.trim().length < 16) {
    return null;
  }
  return new TextEncoder().encode(secret.trim());
}

/**
 * Sign JWT session token with expiration (7 days).
 * Throws if NEXTAUTH_SECRET / AUTH_SECRET is not configured.
 */
export async function signSessionToken(payload: TokenPayload): Promise<string> {
  const secret = getJwtSecretBytes();
  if (!secret) {
    throw new Error("Server auth secret (NEXTAUTH_SECRET) belum dikonfigurasi.");
  }
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret);
}

/**
 * Verify JWT session token.
 * Fail-closed: returns null if secret is missing or token is invalid/expired.
 */
export async function verifySessionToken(token: string): Promise<TokenPayload | null> {
  const secret = getJwtSecretBytes();
  if (!secret || !token) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    if (!payload.userId || typeof payload.userId !== "string") return null;
    if (!payload.isActive) return null;
    return payload as unknown as TokenPayload;
  } catch {
    return null;
  }
}

// ─── Default permissions per role ────────────────────────────────────────────

export const DEFAULT_PERMISSIONS: Record<BusinessRole, Permission[]> = {
  OWNER: [
    "can_void_sale",
    "can_edit_price",
    "can_view_hpp",
    "can_stock_opname",
    "can_approve_return",
    "can_manage_users",
    "can_view_reports",
    "can_view_finance",
    "can_delete_product",
    "can_edit_purchase",
    "can_approve_opname",
    "can_manage_promo",
    "can_export_data",
  ],
  MANAGER: [
    "can_void_sale",
    "can_edit_price",
    "can_view_hpp",
    "can_stock_opname",
    "can_approve_return",
    "can_view_reports",
    "can_view_finance",
    "can_edit_purchase",
    "can_approve_opname",
    "can_manage_promo",
  ],
  KASIR: [
    "can_stock_opname",
    "can_edit_price",
    "can_view_hpp",
  ],
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function hasPermission(
  access: BusinessAccess | null | undefined,
  permission: Permission
): boolean {
  if (!access) return false;
  if (access.role === "OWNER") return true;
  const perms =
    access.permissions && access.permissions.length > 0
      ? access.permissions
      : DEFAULT_PERMISSIONS[access.role] ?? [];
  return perms.includes(permission);
}

export function getBusinessAccess(
  session: AuthSession | null,
  businessSlug: string
): BusinessAccess | null {
  if (!session) return null;
  return (
    session.businessAccesses.find((a) => a.businessSlug === businessSlug) ??
    null
  );
}

export function canAccessBusiness(
  session: AuthSession | null,
  businessSlug: string
): boolean {
  if (!session) return false;
  if (isOwnerOrDevRole(session.user.platformRole)) return true;
  return session.businessAccesses.some((a) => a.businessSlug === businessSlug);
}

export function getPostLoginRedirect(session: AuthSession): string {
  if (isDeveloperRole(session.user.platformRole)) return "/dev";
  if (session.user.platformRole === "OWNER") return "/hub";
  const first = session.businessAccesses[0];
  if (!first) return "/login";
  if (first.role === "MANAGER") return `/b/${first.businessSlug}/dashboard`;
  return `/b/${first.businessSlug}/pos`;
}

function payloadToSession(payload: TokenPayload): AuthSession {
  return {
    user: {
      id: payload.userId,
      name: payload.name,
      email: payload.email,
      platformRole: payload.platformRole,
      isActive: payload.isActive,
    },
    businessAccesses: Array.isArray(payload.businessAccesses)
      ? payload.businessAccesses
      : [],
  };
}

// ─── Real Session Resolvers (Server-Side) ─────────────────────────────────────

/**
 * Reads HTTP-Only cookie `session_token` from next/headers and verifies JWT.
 */
export async function getSession(): Promise<AuthSession | null> {
  try {
    const { cookies } = await import("next/headers");
    const cookieStore = cookies();
    const token = cookieStore.get("session_token")?.value;
    if (!token) return null;

    const payload = await verifySessionToken(token);
    if (!payload || !payload.isActive) return null;

    // Verify global session epoch so OWNER can revoke all active sessions immediately
    const { getSessionControlState } = await import("./session-control");
    const { epoch } = await getSessionControlState();
    const tokenEpoch = typeof payload.sessionEpoch === "number" ? payload.sessionEpoch : 0;
    if (tokenEpoch < epoch) return null;

    return payloadToSession(payload);
  } catch (err: any) {
    if (err?.digest === "DYNAMIC_SERVER_USAGE") {
      throw err;
    }
    console.error("[Auth] getSession error:", err?.message || err);
    return null;
  }
}

/**
 * Reads HTTP-Only cookie `session_token` from a NextRequest / Request in Route Handlers.
 * NEVER trusts client-writable cookies such as `user_profile`.
 */
export async function getSessionFromRequest(
  request: NextRequest | Request
): Promise<AuthSession | null> {
  let token: string | undefined;

  if ("cookies" in request && typeof request.cookies?.get === "function") {
    token = request.cookies.get("session_token")?.value;
  } else {
    const cookieHeader = request.headers.get("cookie") || "";
    const match = cookieHeader.match(/(?:^|;\s*)session_token=([^;]*)/);
    token = match?.[1] ? decodeURIComponent(match[1]) : undefined;
  }

  if (!token) return null;
  const payload = await verifySessionToken(token);
  if (!payload || !payload.isActive) return null;

  // Verify global session epoch so OWNER can revoke all active sessions immediately
  const { getSessionControlState } = await import("./session-control");
  const { epoch } = await getSessionControlState();
  const tokenEpoch = typeof payload.sessionEpoch === "number" ? payload.sessionEpoch : 0;
  if (tokenEpoch < epoch) return null;

  return payloadToSession(payload);
}
