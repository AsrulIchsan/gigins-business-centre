/**
 * API /api/audit-logs
 * Strictly authenticated & RBAC protected endpoint backed by Neon Postgres (Prisma).
 * NEVER trusts client-writable `user_profile` cookie or spoofed userId in request body.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { logActivity, queryAuditLogsFromDb, ActivityModule, ActivityAction } from "@/lib/logger";
import { checkSubscriptionBlock } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const postAuditSchema = z.object({
  actionType: z.enum(["ACTIVITY"]).default("ACTIVITY"),
  businessId: z.string().max(100).optional(),
  businessSlug: z.string().max(100).optional(),
  module: z.enum(["POS", "PRODUCT", "PURCHASE", "STOCK", "FINANCE", "USER", "CRM", "SETTING"]),
  action: z.enum(["CREATE", "UPDATE", "DELETE", "VOID", "LOGIN", "LOGOUT", "APPROVE", "REJECT"]),
  entityId: z.string().max(120).optional(),
  entityName: z.string().max(200).optional(),
  description: z.string().trim().min(1).max(1000),
  oldData: z.record(z.unknown()).nullable().optional(),
  newData: z.record(z.unknown()).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const managerSlugs = session.businessAccesses
      .filter((a) => a.role === "OWNER" || a.role === "MANAGER")
      .map((a) => a.businessSlug);

    if (!isOwner && managerSlugs.length === 0) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: hanya Owner atau Manajer yang dapat membaca log audit." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "all";
    const businessSlug = searchParams.get("businessSlug") || "ALL";
    const status = searchParams.get("status") || "ALL";
    const moduleFilter = searchParams.get("module") || "ALL";
    const actionFilter = searchParams.get("action") || "ALL";
    const userFilter = searchParams.get("user") || "ALL";
    const search = (searchParams.get("search") || "").trim();
    const limitParam = parseInt(searchParams.get("limit") || "200", 10);

    const data = await queryAuditLogsFromDb({
      type,
      businessSlug,
      allowedBusinessSlugs: isOwner ? null : managerSlugs,
      status,
      moduleFilter,
      actionFilter,
      userFilter,
      search,
      limit: isNaN(limitParam) ? 200 : limitParam,
    });

    return NextResponse.json({
      success: true,
      ...data,
    });
  } catch (err: any) {
    console.error("[API AuditLogs GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat log aktivitas dan login." },
      { status: 500 }
    );
  }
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

    const rawBody = await request.json().catch(() => null);
    const parsed = postAuditSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data log tidak valid." },
        { status: 400 }
      );
    }

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    const data = parsed.data;
    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: data.businessId,
      businessSlug: data.businessSlug || session.businessAccesses[0]?.businessSlug,
      module: data.module as ActivityModule,
      action: data.action as ActivityAction,
      entityId: data.entityId,
      entityName: data.entityName,
      description: data.description,
      oldData: data.oldData ?? null,
      newData: data.newData ?? null,
      ipAddress,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("[API AuditLogs POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan log aktivitas." },
      { status: 500 }
    );
  }
}
