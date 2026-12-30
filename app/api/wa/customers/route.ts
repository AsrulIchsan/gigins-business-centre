/**
 * API /api/wa/customers
 * Returns real customers with valid phone numbers from Neon Postgres
 * (Customer table + distinct phone numbers from OnlineOrder rawPayload).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { normalizeWaPhone } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true },
    });
    if (!business) {
      return NextResponse.json({ success: true, customers: [] });
    }

    const [dbCustomers, orders] = await Promise.all([
      prisma.customer.findMany({
        where: {
          isActive: true,
          phone: { not: null },
          OR: [{ businessId: business.id }, { businessId: null }],
        },
        select: { id: true, name: true, phone: true, tier: true },
        orderBy: { name: "asc" },
        take: 500,
      }),
      prisma.onlineOrder.findMany({
        where: { businessId: business.id },
        select: { rawPayload: true, customerId: true },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
    ]);

    const seenPhones = new Set<string>();
    const results: Array<{
      id: string;
      name: string;
      phone: string;
      normalizedPhone: string;
      tier: string;
      source: "CUSTOMER" | "WEBSTORE";
    }> = [];

    for (const c of dbCustomers) {
      const norm = normalizeWaPhone(c.phone);
      if (!norm || seenPhones.has(norm)) continue;
      seenPhones.add(norm);
      results.push({
        id: c.id,
        name: c.name,
        phone: c.phone || norm,
        normalizedPhone: norm,
        tier: c.tier || "REGULAR",
        source: "CUSTOMER",
      });
    }

    for (const o of orders) {
      const payload = (o.rawPayload as Record<string, any> | null) || {};
      const norm = normalizeWaPhone(payload.phone);
      if (!norm || seenPhones.has(norm)) continue;
      seenPhones.add(norm);
      results.push({
        id: o.customerId || `ord-${norm}`,
        name: String(payload.customerName || "Pelanggan Webstore"),
        phone: String(payload.phone || norm),
        normalizedPhone: norm,
        tier: "WEBSTORE",
        source: "WEBSTORE",
      });
    }

    return NextResponse.json({
      success: true,
      total: results.length,
      customers: results,
    });
  } catch (err: any) {
    console.error("[WA Customers GET Error]", err?.message || err);
    return NextResponse.json({ success: false, message: "Gagal memuat kontak customer." }, { status: 500 });
  }
}
