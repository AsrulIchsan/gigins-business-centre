/**
 * API /api/admin/users
 * STRICT OWNER-ONLY RBAC protected endpoint backed by Neon Postgres (Prisma).
 * NEVER exposes password or hashedPassword in responses.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { logActivity } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { checkSubscriptionBlock } from "@/lib/subscription";
import {
  listSafeUsers,
  upsertDbUser,
  toggleDbUserStatus,
  deleteDbUser,
  UserBusinessAssignment,
} from "@/lib/user-storage";

export const dynamic = "force-dynamic";

const businessAssignmentSchema = z.object({
  slug: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(150),
  type: z.enum(["PHARMACY", "RETAIL_TOYS", "RETAIL_PLASTIC"]),
  role: z.enum(["OWNER", "MANAGER", "KASIR"]),
  permissions: z.array(z.string().max(60)).max(50),
});

const adminUserActionSchema = z.object({
  action: z.enum(["CREATE", "UPDATE", "TOGGLE_STATUS", "DELETE", "SAVE_PERMISSIONS"]).default("UPDATE"),
  userId: z.string().trim().max(100).nullable().optional(),
  name: z.string().trim().max(150).optional(),
  email: z.string().trim().email().max(200).optional(),
  password: z.string().max(200).optional(),
  role: z.enum(["OWNER", "ADMIN", "APOTEKER", "TTK", "KASIR", "MANAJER", "MANAGER"]).optional(),
  businessId: z.string().trim().max(100).optional(),
  businessSlug: z.string().trim().max(100).optional(),
  isActive: z.boolean().optional(),
  assignedBusinesses: z.array(businessAssignmentSchema).max(20).optional(),
  oldData: z.record(z.unknown()).nullable().optional(),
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
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: hanya Owner yang dapat mengelola akun pegawai." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug");
    const users = await listSafeUsers(businessSlug);

    return NextResponse.json({ success: true, data: users });
  } catch (error: any) {
    console.error("Error in GET /api/admin/users:", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar pengguna." },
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
    if (!isOwnerOrDevRole(session.user.platformRole)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: hanya Owner yang dapat mengubah akun pegawai." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = adminUserActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.error.issues[0]?.message || "Input data pegawai tidak valid.",
        },
        { status: 400 }
      );
    }

    const {
      userId,
      name,
      email,
      password,
      role,
      businessSlug = "all",
      assignedBusinesses,
      isActive,
      action,
      oldData,
    } = parsed.data;

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "127.0.0.1";

    // Strict anti-backdoor: OWNER/non-DEVELOPER cannot inspect, modify, disable, delete, or hijack DEVELOPER accounts
    const callerIsDev = session.user.platformRole === "DEVELOPER";
    if (!callerIsDev) {
      if (userId) {
        const targetCheck = await prisma.user.findUnique({
          where: { id: userId },
          select: { role: true, email: true },
        });
        if (targetCheck && (targetCheck.role === "DEVELOPER" || targetCheck.email.toLowerCase() === "dev@gigins.business.centre.com")) {
          return NextResponse.json(
            { success: false, message: "Pengguna tidak ditemukan." },
            { status: 404 }
          );
        }
      }
      if (email && email.trim().toLowerCase() === "dev@gigins.business.centre.com") {
        return NextResponse.json(
          { success: false, message: "Email ini tidak tersedia untuk akun bisnis." },
          { status: 403 }
        );
      }
      if (role && String(role).toUpperCase() === "DEVELOPER") {
        return NextResponse.json(
          { success: false, message: "Role tidak diizinkan." },
          { status: 403 }
        );
      }
    }

    let targetUser: any = null;
    let description = "";

    if (action === "DELETE") {
      if (!userId) {
        return NextResponse.json({ success: false, message: "userId wajib diisi." }, { status: 400 });
      }
      if (userId === session.user.id) {
        return NextResponse.json(
          { success: false, message: "Tidak dapat menghapus akun Owner yang sedang digunakan." },
          { status: 400 }
        );
      }
      const deleted = await deleteDbUser(userId);
      if (!deleted) {
        return NextResponse.json({ success: false, message: "Pengguna tidak ditemukan." }, { status: 404 });
      }
      description = `Akun pegawai "${name || userId}" dihapus/dinonaktifkan oleh Owner (${session.user.name})`;
    } else if (action === "TOGGLE_STATUS") {
      if (!userId) {
        return NextResponse.json({ success: false, message: "userId wajib diisi." }, { status: 400 });
      }
      if (userId === session.user.id) {
        return NextResponse.json(
          { success: false, message: "Tidak dapat menonaktifkan akun Owner yang sedang digunakan." },
          { status: 400 }
        );
      }
      targetUser = await toggleDbUserStatus(userId);
      if (!targetUser) {
        return NextResponse.json({ success: false, message: "Pengguna tidak ditemukan." }, { status: 404 });
      }
      const newStatus = targetUser.isActive ? "AKTIF" : "NONAKTIF (DIBLOKIR)";
      description = `Status akun pegawai "${targetUser.name}" diubah menjadi: ${newStatus}`;
    } else {
      if (!name || !email) {
        return NextResponse.json(
          { success: false, message: "Nama dan email pegawai wajib diisi." },
          { status: 400 }
        );
      }

      targetUser = await upsertDbUser({
        id: userId,
        name,
        email,
        password,
        role: role === "MANAGER" ? "MANAJER" : role,
        isActive,
        assignedBusinesses: assignedBusinesses as UserBusinessAssignment[] | undefined,
      });

      if (action === "CREATE" || !userId) {
        description = `Akun pegawai baru dibuat: "${targetUser.name}" (${targetUser.email}) dengan role ${targetUser.role}`;
      } else {
        description = `Data akun & hak akses pegawai "${targetUser.name}" diperbarui${
          password && password.trim() ? " (termasuk reset password)" : ""
        }`;
      }
    }

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessName: "Gigin's Business Centre",
      businessSlug: businessSlug || "all",
      module: "USER",
      action: action === "DELETE" ? "DELETE" : action === "CREATE" ? "CREATE" : "UPDATE",
      entityId: userId || targetUser?.id || "USR",
      entityName: name || targetUser?.name || "Pegawai",
      oldData: oldData ?? null,
      newData: targetUser
        ? {
            id: targetUser.id,
            name: targetUser.name,
            email: targetUser.email,
            role: targetUser.role,
            isActive: targetUser.isActive,
            assignedBusinesses: targetUser.assignedBusinesses,
          }
        : null,
      description,
      ipAddress,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: description,
      data: targetUser,
    });
  } catch (error: any) {
    console.error("Error in POST /api/admin/users:", error?.message || error);
    const isClientError =
      typeof error?.message === "string" &&
      (error.message.includes("Password") || error.message.includes("wajib"));
    return NextResponse.json(
      {
        success: false,
        message: isClientError ? error.message : "Gagal menyimpan perubahan akun pengguna.",
      },
      { status: isClientError ? 400 : 500 }
    );
  }
}
