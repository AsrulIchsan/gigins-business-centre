/**
 * API /api/customers
 * Tenant-isolated CRUD for Customer / Member CRM backed by Neon Postgres (Prisma).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CustomerTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

const TIER_DISCOUNT_MAP: Record<CustomerTier, number> = {
  REGULAR: 0,
  SILVER: 3,
  GOLD: 5,
  PLATINUM: 7,
};

const createCustomerSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  name: z.string().trim().min(1, "Nama wajib diisi").max(200),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.string().trim().email("Email tidak valid").optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().default(""),
  tier: z.enum(["REGULAR", "SILVER", "GOLD", "PLATINUM"]).default("REGULAR"),
});

function formatCustomer(c: any) {
  const tier = (c.tier || "REGULAR") as CustomerTier;
  return {
    id: c.id,
    name: c.name,
    phone: c.phone || "-",
    email: c.email || undefined,
    address: c.address || undefined,
    memberCode: c.memberCode || `MBR-${String(c.id).slice(-4).toUpperCase()}`,
    tier,
    points: Number(c.points || 0),
    discountPct: TIER_DISCOUNT_MAP[tier] ?? 0,
  };
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });
    if (!business) {
      return NextResponse.json({ success: true, customers: [] });
    }

    const rows = await prisma.customer.findMany({
      where: {
        isActive: true,
        OR: [{ businessId: business.id }, { businessId: null }],
      },
      orderBy: [{ createdAt: "desc" }],
      take: 500,
    });

    return NextResponse.json({
      success: true,
      customers: rows.map(formatCustomer),
    });
  } catch (err: any) {
    console.error("[Customers GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar member." },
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
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const body = await request.json().catch(() => null);
    const parsed = createCustomerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.error.issues[0]?.message || "Data member tidak valid.",
        },
        { status: 400 }
      );
    }

    const { businessSlug, name, phone, email, address, tier } = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true, slug: true },
    });
    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan." },
        { status: 404 }
      );
    }

    const count = await prisma.customer.count();
    const memberCode = `MBR-${String(count + 1).padStart(4, "0")}-${Math.floor(10 + Math.random() * 89)}`;

    const created = await prisma.customer.create({
      data: {
        businessId: business.id,
        name,
        phone: phone || null,
        email: email || null,
        address: address || null,
        memberCode,
        tier: tier as CustomerTier,
        points: 50,
        isActive: true,
      },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessSlug: business.slug,
      module: "CRM",
      action: "CREATE",
      entityId: created.id,
      entityName: created.name,
      description: `Mendaftarkan member baru ${created.name} (${created.memberCode}, tier ${tier}).`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      customer: formatCustomer(created),
    });
  } catch (err: any) {
    console.error("[Customers POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan member baru." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const { searchParams } = new URL(request.url);
    const id = (searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json(
        { success: false, message: "ID member wajib diisi." },
        { status: 400 }
      );
    }

    const existing = await prisma.customer.findUnique({
      where: { id },
      include: { business: { select: { id: true, slug: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, message: "Member tidak ditemukan." },
        { status: 404 }
      );
    }

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (
      !isOwner &&
      (!existing.business?.slug || !canAccessBusiness(session, existing.business.slug))
    ) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak." },
        { status: 403 }
      );
    }

    await prisma.customer.update({
      where: { id },
      data: { isActive: false },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: existing.businessId || undefined,
      businessSlug: existing.business?.slug || undefined,
      module: "CRM",
      action: "DELETE",
      entityId: existing.id,
      entityName: existing.name,
      description: `Menonaktifkan member ${existing.name} (${existing.memberCode || existing.id}).`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Member ${existing.name} berhasil dihapus.`,
    });
  } catch (err: any) {
    console.error("[Customers DELETE Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus member." },
      { status: 500 }
    );
  }
}
