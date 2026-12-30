/**
 * lib/user-storage.ts
 * Database-backed User & RBAC Access helpers (Neon Postgres via Prisma).
 * Plaintext password storage, JSON files, and /tmp caches have been REMOVED.
 */

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { BusinessAccess, BusinessRole, Permission, DEFAULT_PERMISSIONS } from "./auth";
import type { UserRole, BusinessType } from "@prisma/client";

export interface UserBusinessAssignment {
  slug: string;
  name: string;
  type: "PHARMACY" | "RETAIL_TOYS" | "RETAIL_PLASTIC";
  role: BusinessRole;
  permissions: Permission[];
}

export interface SafeUserRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "DEVELOPER" | "OWNER" | "ADMIN" | "APOTEKER" | "TTK" | "KASIR" | "MANAJER";
  isActive: boolean;
  assignedBusinesses: UserBusinessAssignment[];
  lastLogin: string;
}

const IDENTIFIER_ALIAS_EMAILS: Record<string, string[]> = {
  admin: ["admin@apotiktamansari.com", "owner@gigin.com"],
  owner: ["owner@gigin.com", "admin@apotiktamansari.com"],
  gigin: ["owner@gigin.com", "admin@apotiktamansari.com"],
  "owner@apotiktamansari.com": ["owner@gigin.com", "admin@apotiktamansari.com"],
  kasir: ["kasir@apotiktamansari.com", "kasir.apotik@gigin.com"],
  "kasir.apotik": ["kasir@apotiktamansari.com", "kasir.apotik@gigin.com"],
  "kasir-apotik": ["kasir@apotiktamansari.com", "kasir.apotik@gigin.com"],
  "kasir.mainan": ["budi@pasarlelea.com", "kasir.mainan@gigin.com"],
  budi: ["budi@pasarlelea.com", "kasir.mainan@gigin.com"],
  apoteker: ["nurul.aulia@apotiktamansari.com"],
  nurul: ["nurul.aulia@apotiktamansari.com"],
};

function formatLastLogin(date?: Date | null): string {
  if (!date) return "Belum pernah login";
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }) + " WIB";
}

function mapPermissions(raw: unknown, role: BusinessRole): Permission[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.filter((p): p is Permission => typeof p === "string");
  }
  return [...(DEFAULT_PERMISSIONS[role] || DEFAULT_PERMISSIONS.KASIR)];
}

export function mapDbUserToBusinessAccesses(dbUser: any): BusinessAccess[] {
  return (dbUser.businessAccesses || []).map((acc: any) => {
    const role = (acc.role || "KASIR") as BusinessRole;
    return {
      businessId: acc.businessId,
      businessSlug: acc.business?.slug || "apotik-tamansari",
      businessName: acc.business?.name || "Apotik Tamansari",
      businessType: (acc.business?.type || "PHARMACY") as "PHARMACY" | "RETAIL_TOYS" | "RETAIL_PLASTIC",
      role,
      permissions: mapPermissions(acc.permissions, role),
    };
  });
}

export function mapDbUserToSafeRecord(dbUser: any): SafeUserRecord {
  const latestLogin = dbUser.loginHistories?.[0]?.createdAt ?? null;
  return {
    id: dbUser.id,
    name: dbUser.name,
    email: dbUser.email,
    phone: "—",
    role: dbUser.role,
    isActive: dbUser.isActive,
    assignedBusinesses: (dbUser.businessAccesses || []).map((acc: any) => {
      const role = (acc.role || "KASIR") as BusinessRole;
      return {
        slug: acc.business?.slug || "apotik-tamansari",
        name: acc.business?.name || "Apotik Tamansari",
        type: (acc.business?.type || "PHARMACY") as "PHARMACY" | "RETAIL_TOYS" | "RETAIL_PLASTIC",
        role,
        permissions: mapPermissions(acc.permissions, role),
      };
    }),
    lastLogin: formatLastLogin(latestLogin),
  };
}

/**
 * Find user record (including hashedPassword for server-side login verification only).
 * Supports email or configured username alias.
 */
export async function findDbUserByIdentifier(rawIdentifier: string) {
  const id = rawIdentifier.trim().toLowerCase();
  const candidates = [id, ...(IDENTIFIER_ALIAS_EMAILS[id] || [])];
  const uniqueEmails = Array.from(new Set(candidates));

  for (const email of uniqueEmails) {
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        businessAccesses: {
          include: { business: true },
        },
      },
    });
    if (user) return user;
  }

  return null;
}

/**
 * List users safely (NEVER exposes hashedPassword, plaintext passwords, or DEVELOPER accounts to non-developers).
 */
export async function listSafeUsers(businessSlug?: string | null): Promise<SafeUserRecord[]> {
  const users = await prisma.user.findMany({
    where: {
      role: { not: "DEVELOPER" },
    },
    include: {
      businessAccesses: {
        include: { business: true },
      },
      loginHistories: {
        where: { status: "SUCCESS" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
    orderBy: [{ createdAt: "asc" }],
  });

  const mapped = users.map(mapDbUserToSafeRecord);
  if (businessSlug && businessSlug !== "ALL" && businessSlug !== "all") {
    return mapped.filter((u) =>
      u.assignedBusinesses.some((b) => b.slug === businessSlug)
    );
  }
  return mapped;
}

function normalizePlatformRole(input?: string): UserRole {
  const upper = (input || "KASIR").toUpperCase();
  if (upper === "OWNER") return "OWNER";
  if (upper === "ADMIN") return "ADMIN";
  if (upper === "APOTEKER") return "APOTEKER";
  if (upper === "TTK") return "TTK";
  if (upper === "MANAJER" || upper === "MANAGER") return "MANAJER";
  return "KASIR";
}

function normalizeBusinessRole(input?: string): BusinessRole {
  const upper = (input || "KASIR").toUpperCase();
  if (upper === "OWNER") return "OWNER";
  if (upper === "MANAGER" || upper === "MANAJER") return "MANAGER";
  return "KASIR";
}

export async function upsertDbUser(input: {
  id?: string | null;
  name: string;
  email: string;
  password?: string;
  role?: string;
  isActive?: boolean;
  assignedBusinesses?: UserBusinessAssignment[];
}): Promise<SafeUserRecord> {
  const email = input.email.trim().toLowerCase();
  const existing = input.id
    ? await prisma.user.findUnique({ where: { id: input.id } })
    : await prisma.user.findUnique({ where: { email } });

  const trimmedPassword = input.password?.trim() || "";
  if (!existing && trimmedPassword.length < 8) {
    throw new Error("Password wajib diisi minimal 8 karakter untuk akun baru.");
  }
  if (existing && trimmedPassword.length > 0 && trimmedPassword.length < 8) {
    throw new Error("Password baru minimal harus 8 karakter.");
  }

  const platformRole = normalizePlatformRole(input.role);
  // Hash password OUTSIDE database transaction to prevent transaction timeout on serverless
  const precomputedHash =
    trimmedPassword.length >= 8 ? await bcrypt.hash(trimmedPassword, 12) : null;

  const savedUserId = await prisma.$transaction(
    async (tx) => {
      let savedUser;
      if (existing) {
        const data: any = {
          name: input.name.trim(),
          email,
          role: platformRole,
          isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
        };
        if (precomputedHash) {
          data.hashedPassword = precomputedHash;
        }
        savedUser = await tx.user.update({
          where: { id: existing.id },
          data,
        });
      } else {
        savedUser = await tx.user.create({
          data: {
            name: input.name.trim(),
            email,
            hashedPassword: precomputedHash!,
            role: platformRole,
            isActive: input.isActive !== undefined ? input.isActive : true,
          },
        });
      }

      if (Array.isArray(input.assignedBusinesses) && input.assignedBusinesses.length > 0) {
        const targetBusinessIds: string[] = [];
        for (const assignment of input.assignedBusinesses) {
          const business = await tx.business.upsert({
            where: { slug: assignment.slug },
            update: {},
            create: {
              name: assignment.name || assignment.slug,
              slug: assignment.slug,
              type: (assignment.type || "PHARMACY") as BusinessType,
              isActive: true,
            },
          });
          targetBusinessIds.push(business.id);
          const bizRole = normalizeBusinessRole(assignment.role);
          const perms = mapPermissions(assignment.permissions, bizRole);

          await tx.userBusinessAccess.upsert({
            where: {
              userId_businessId: {
                userId: savedUser.id,
                businessId: business.id,
              },
            },
            update: {
              role: bizRole,
              permissions: perms,
            },
            create: {
              userId: savedUser.id,
              businessId: business.id,
              role: bizRole,
              permissions: perms,
            },
          });
        }

        await tx.userBusinessAccess.deleteMany({
          where: {
            userId: savedUser.id,
            businessId: { notIn: targetBusinessIds },
          },
        });
      }

      return savedUser.id;
    },
    { maxWait: 10000, timeout: 15000 }
  );

  const user = await prisma.user.findUnique({
    where: { id: savedUserId },
    include: {
      businessAccesses: { include: { business: true } },
      loginHistories: {
        where: { status: "SUCCESS" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });

  return mapDbUserToSafeRecord(user);
}

export async function toggleDbUserStatus(userId: string): Promise<SafeUserRecord | null> {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) return null;

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { isActive: !existing.isActive },
    include: {
      businessAccesses: { include: { business: true } },
      loginHistories: {
        where: { status: "SUCCESS" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });

  return mapDbUserToSafeRecord(updated);
}

export async function deleteDbUser(userId: string): Promise<boolean> {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) return false;
  // Soft-disable if user has historical records referencing their ID; otherwise delete
  try {
    await prisma.user.delete({ where: { id: userId } });
    return true;
  } catch {
    await prisma.user.update({
      where: { id: userId },
      data: { isActive: false },
    });
    return true;
  }
}
