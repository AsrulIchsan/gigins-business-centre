/**
 * GIGIN'S BUSINESS CENTRE — Activity & Login Logger (Neon Postgres via Prisma)
 * All logs persist permanently in PostgreSQL across Vercel deployments and cold starts.
 */

import { prisma, hasConfiguredDatabaseUrl } from "@/lib/prisma";

// ─── Types ───────────────────────────────────────────────────────────────────

export type ActivityModule =
  | "POS"
  | "PRODUCT"
  | "PURCHASE"
  | "STOCK"
  | "FINANCE"
  | "USER"
  | "CRM"
  | "SETTING";

export type ActivityAction =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "VOID"
  | "LOGIN"
  | "LOGOUT"
  | "APPROVE"
  | "REJECT";

export interface LogActivityParams {
  userId: string;
  userName?: string;
  userRole?: string;
  businessId?: string;
  businessName?: string;
  businessSlug?: string;
  accessId?: string;
  module: ActivityModule;
  action: ActivityAction;
  entityId?: string;
  entityName?: string;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  description: string;
  ipAddress?: string;
}

export interface LogLoginParams {
  userId: string;
  userName?: string;
  userEmail?: string;
  role?: string;
  businessId?: string;
  businessName?: string;
  businessSlug?: string;
  accessId?: string;
  ipAddress?: string;
  userAgent?: string;
  deviceInfo?: string;
  status: "SUCCESS" | "FAILED";
  failReason?: string;
}

// ─── Database Helpers ─────────────────────────────────────────────────────────

export async function checkDatabaseAvailable(): Promise<boolean> {
  if (!hasConfiguredDatabaseUrl()) return false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

async function resolveBusinessId(
  businessId?: string | null,
  businessSlug?: string | null
): Promise<string | null> {
  if (businessId) {
    const found = await prisma.business
      .findUnique({ where: { id: businessId }, select: { id: true } })
      .catch(() => null);
    if (found) return found.id;
  }
  if (businessSlug && businessSlug !== "all" && businessSlug !== "ALL") {
    const found = await prisma.business
      .findUnique({ where: { slug: businessSlug }, select: { id: true } })
      .catch(() => null);
    if (found) return found.id;
  }
  return null;
}

function parseDeviceLabel(ua?: string | null): { device: string; deviceType: "desktop" | "mobile" | "tablet" } {
  const s = ua || "";
  const lower = s.toLowerCase();
  let browser = "Browser";
  if (lower.includes("edg")) browser = "Edge";
  else if (lower.includes("chrome")) browser = "Chrome";
  else if (lower.includes("safari") && !lower.includes("chrome")) browser = "Safari";
  else if (lower.includes("firefox")) browser = "Firefox";

  let os = "Desktop";
  let deviceType: "desktop" | "mobile" | "tablet" = "desktop";
  if (lower.includes("ipad") || lower.includes("tablet")) {
    os = lower.includes("ipad") ? "iPadOS" : "Android Tablet";
    deviceType = "tablet";
  } else if (lower.includes("iphone")) {
    os = "iOS / iPhone";
    deviceType = "mobile";
  } else if (lower.includes("android")) {
    os = "Android";
    deviceType = "mobile";
  } else if (lower.includes("windows")) {
    os = "Windows";
  } else if (lower.includes("mac os") || lower.includes("macintosh")) {
    os = "macOS";
  } else if (lower.includes("linux")) {
    os = "Linux";
  }

  return { device: `${browser} / ${os}`, deviceType };
}

function formatWibTime(date: Date): string {
  return (
    date.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) + " WIB"
  );
}

// ─── Core Loggers ─────────────────────────────────────────────────────────────

export async function logActivity(params: LogActivityParams): Promise<void> {
  if (!hasConfiguredDatabaseUrl()) return;
  try {
    if (!params.userId || params.userId === "unknown") return;

    const userExists = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true },
    });
    if (!userExists) return;

    const resolvedBizId = await resolveBusinessId(params.businessId, params.businessSlug);

    await prisma.activityLog.create({
      data: {
        userId: params.userId,
        businessId: resolvedBizId,
        accessId: params.accessId ?? null,
        module: params.module,
        action: params.action,
        entityId: params.entityId ?? null,
        entityName: params.entityName ?? null,
        oldData: (params.oldData as any) ?? undefined,
        newData: (params.newData as any) ?? undefined,
        description: params.description,
        ipAddress: params.ipAddress ?? null,
      },
    });
  } catch (err: any) {
    console.error("[Logger] Failed to write ActivityLog to DB:", err?.message || err);
  }
}

export async function logLogin(params: LogLoginParams): Promise<void> {
  if (!hasConfiguredDatabaseUrl()) return;
  try {
    if (!params.userId || params.userId === "unknown") return;

    const userExists = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true },
    });
    if (!userExists) return;

    const resolvedBizId = await resolveBusinessId(params.businessId, params.businessSlug);

    await prisma.loginHistory.create({
      data: {
        userId: params.userId,
        businessId: resolvedBizId,
        accessId: params.accessId ?? null,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent?.slice(0, 400) ?? null,
        deviceInfo: params.deviceInfo?.slice(0, 400) ?? null,
        status: params.status,
        failReason: params.failReason ?? null,
      },
    });
  } catch (err: any) {
    console.error("[Logger] Failed to write LoginHistory to DB:", err?.message || err);
  }
}

// ─── Query Helpers for /api/audit-logs ────────────────────────────────────────

export async function queryAuditLogsFromDb(filters: {
  type?: string;
  businessSlug?: string;
  allowedBusinessSlugs?: string[] | null; // null means OWNER (all allowed)
  status?: string;
  moduleFilter?: string;
  actionFilter?: string;
  userFilter?: string;
  search?: string;
  limit?: number;
}) {
  const limit = Math.min(Math.max(filters.limit || 200, 1), 500);
  const type = filters.type || "all";

  let businessFilterIds: string[] | undefined;
  if (filters.allowedBusinessSlugs !== null && filters.allowedBusinessSlugs !== undefined) {
    const allowedBusinesses = await prisma.business.findMany({
      where: { slug: { in: filters.allowedBusinessSlugs } },
      select: { id: true, slug: true },
    });
    if (filters.businessSlug && filters.businessSlug !== "ALL") {
      const target = allowedBusinesses.find((b) => b.slug === filters.businessSlug);
      businessFilterIds = target ? [target.id] : [];
    } else {
      businessFilterIds = allowedBusinesses.map((b) => b.id);
    }
  } else if (filters.businessSlug && filters.businessSlug !== "ALL") {
    const target = await prisma.business.findUnique({
      where: { slug: filters.businessSlug },
      select: { id: true },
    });
    businessFilterIds = target ? [target.id] : [];
  }

  const loginWhere: any = {
    user: { role: { not: "DEVELOPER" } },
  };
  if (businessFilterIds !== undefined) {
    loginWhere.businessId = { in: businessFilterIds };
  }
  if (filters.status && filters.status !== "ALL") {
    loginWhere.status = filters.status;
  }

  const activityWhere: any = {
    user: { role: { not: "DEVELOPER" } },
  };
  if (businessFilterIds !== undefined) {
    activityWhere.businessId = { in: businessFilterIds };
  }
  if (filters.moduleFilter && filters.moduleFilter !== "ALL") {
    activityWhere.module = filters.moduleFilter;
  }
  if (filters.actionFilter && filters.actionFilter !== "ALL") {
    activityWhere.action = filters.actionFilter;
  }

  const [rawLogins, rawActivities, totalLogins, successLogins, failedLogins, totalActivities] =
    await Promise.all([
      type === "all" || type === "login"
        ? prisma.loginHistory.findMany({
            where: loginWhere,
            include: {
              user: { select: { id: true, name: true, email: true, role: true } },
              business: { select: { id: true, name: true, slug: true } },
            },
            orderBy: { createdAt: "desc" },
            take: limit,
          })
        : Promise.resolve([]),
      type === "all" || type === "activity"
        ? prisma.activityLog.findMany({
            where: activityWhere,
            include: {
              user: { select: { id: true, name: true, email: true, role: true } },
              business: { select: { id: true, name: true, slug: true } },
            },
            orderBy: { createdAt: "desc" },
            take: limit,
          })
        : Promise.resolve([]),
      prisma.loginHistory.count({
        where: {
          user: { role: { not: "DEVELOPER" } },
          ...(businessFilterIds !== undefined ? { businessId: { in: businessFilterIds } } : {}),
        },
      }),
      prisma.loginHistory.count({
        where: {
          status: "SUCCESS",
          user: { role: { not: "DEVELOPER" } },
          ...(businessFilterIds !== undefined ? { businessId: { in: businessFilterIds } } : {}),
        },
      }),
      prisma.loginHistory.count({
        where: {
          status: "FAILED",
          user: { role: { not: "DEVELOPER" } },
          ...(businessFilterIds !== undefined ? { businessId: { in: businessFilterIds } } : {}),
        },
      }),
      prisma.activityLog.count({
        where: {
          user: { role: { not: "DEVELOPER" } },
          ...(businessFilterIds !== undefined ? { businessId: { in: businessFilterIds } } : {}),
        },
      }),
    ]);

  const search = (filters.search || "").trim().toLowerCase();

  const loginLogs = rawLogins
    .map((l) => {
      const parsedDevice = parseDeviceLabel(l.userAgent || l.deviceInfo);
      return {
        id: l.id,
        userId: l.userId,
        userName: l.user?.name || "Pengguna",
        userEmail: l.user?.email || "-",
        role: l.user?.role || "KASIR",
        businessName: l.business?.name || "Gigin's Business Centre",
        businessSlug: l.business?.slug || "all",
        time: formatWibTime(l.createdAt),
        timestamp: l.createdAt.toISOString(),
        device: parsedDevice.device,
        deviceType: parsedDevice.deviceType,
        ipAddress: l.ipAddress || "-",
        status: l.status,
        failReason: l.failReason || undefined,
      };
    })
    .filter((l) => {
      if (!search) return true;
      return (
        l.userName.toLowerCase().includes(search) ||
        l.userEmail.toLowerCase().includes(search) ||
        l.ipAddress.toLowerCase().includes(search) ||
        l.device.toLowerCase().includes(search) ||
        (l.failReason && l.failReason.toLowerCase().includes(search))
      );
    });

  const activityLogs = rawActivities
    .map((a) => ({
      id: a.id,
      userId: a.userId,
      userName: a.user?.name || "Pengguna",
      userRole: a.user?.role || "KASIR",
      businessName: a.business?.name || "Gigin's Business Centre",
      businessSlug: a.business?.slug || "all",
      module: a.module,
      action: a.action,
      entityId: a.entityId || "-",
      entityName: a.entityName || "-",
      description: a.description,
      time: formatWibTime(a.createdAt),
      timestamp: a.createdAt.toISOString(),
      ipAddress: a.ipAddress || "-",
      oldData: (a.oldData as Record<string, any> | null) ?? null,
      newData: (a.newData as Record<string, any> | null) ?? null,
    }))
    .filter((a) => {
      if (filters.userFilter && filters.userFilter !== "ALL" && a.userName !== filters.userFilter) {
        return false;
      }
      if (!search) return true;
      return (
        a.userName.toLowerCase().includes(search) ||
        a.description.toLowerCase().includes(search) ||
        a.entityName.toLowerCase().includes(search) ||
        a.entityId.toLowerCase().includes(search) ||
        a.ipAddress.toLowerCase().includes(search)
      );
    });

  const uniqueDevices = new Set(loginLogs.map((l) => `${l.device}-${l.ipAddress}`)).size;

  return {
    stats: {
      totalLogins,
      successLogins,
      failedLogins,
      uniqueDevices,
      totalActivities,
    },
    loginLogs,
    activityLogs,
  };
}

// ─── Convenience wrappers ─────────────────────────────────────────────────────

export const activityLogger = {
  sale: {
    created: (
      userId: string,
      businessId: string,
      saleId: string,
      saleNumber: string,
      total: number,
      paymentDetails?: {
        paymentMethod?: string;
        paymentNote?: string;
        cashGiven?: number;
        roundingAmount?: number;
        change?: number;
      }
    ) =>
      logActivity({
        userId,
        businessId,
        module: "POS",
        action: "CREATE",
        entityId: saleId,
        entityName: saleNumber,
        newData: { total, ...paymentDetails },
        description: `Transaksi POS baru: ${saleNumber} — Total Rp ${total.toLocaleString("id-ID")}${
          paymentDetails?.paymentMethod ? ` (${paymentDetails.paymentMethod})` : ""
        }`,
      }),
    voided: (userId: string, businessId: string, saleId: string, saleNumber: string, reason: string) =>
      logActivity({
        userId,
        businessId,
        module: "POS",
        action: "VOID",
        entityId: saleId,
        entityName: saleNumber,
        newData: { reason },
        description: `Transaksi POS ${saleNumber} dibatalkan (VOID). Alasan: ${reason}`,
      }),
  },
  product: {
    created: (userId: string, businessId: string, productId: string, name: string) =>
      logActivity({
        userId,
        businessId,
        module: "PRODUCT",
        action: "CREATE",
        entityId: productId,
        entityName: name,
        description: `Produk baru ditambahkan: ${name}`,
      }),
    updated: (
      userId: string,
      businessId: string,
      productId: string,
      name: string,
      oldData: Record<string, unknown>,
      newData: Record<string, unknown>
    ) =>
      logActivity({
        userId,
        businessId,
        module: "PRODUCT",
        action: "UPDATE",
        entityId: productId,
        entityName: name,
        oldData,
        newData,
        description: `Data produk diperbarui: ${name}`,
      }),
    priceChanged: (
      userId: string,
      businessId: string,
      productId: string,
      name: string,
      oldPrice: number,
      newPrice: number
    ) =>
      logActivity({
        userId,
        businessId,
        module: "PRODUCT",
        action: "UPDATE",
        entityId: productId,
        entityName: name,
        oldData: { sellPrice: oldPrice },
        newData: { sellPrice: newPrice },
        description: `Harga jual "${name}" diubah: Rp ${oldPrice.toLocaleString("id-ID")} → Rp ${newPrice.toLocaleString("id-ID")}`,
      }),
  },
  stock: {
    adjusted: (
      userId: string,
      businessId: string,
      productId: string,
      name: string,
      oldQty: number,
      newQty: number,
      reason: string
    ) =>
      logActivity({
        userId,
        businessId,
        module: "STOCK",
        action: "UPDATE",
        entityId: productId,
        entityName: name,
        oldData: { stock: oldQty },
        newData: { stock: newQty, reason },
        description: `Stok "${name}" disesuaikan: ${oldQty} → ${newQty}. Alasan: ${reason}`,
      }),
  },
  purchase: {
    created: (userId: string, businessId: string, purchaseId: string, purchaseNumber: string, total: number) =>
      logActivity({
        userId,
        businessId,
        module: "PURCHASE",
        action: "CREATE",
        entityId: purchaseId,
        entityName: purchaseNumber,
        newData: { total },
        description: `Faktur pembelian baru: ${purchaseNumber} — Total Rp ${total.toLocaleString("id-ID")}`,
      }),
  },
};
