/**
 * API /api/inventory/pesanan
 * STRICT OWNER / DEVELOPER ONLY endpoint for creating, listing, updating, and deleting
 * Surat Pesanan (SP) PBF / Supplier backed by Neon Postgres `AppSetting` (no schema migration needed).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import {
  SP_KEY_PREFIX,
  SP_PROFILE_PREFIX,
  SHARE_TOKEN_RE,
  SpProfile,
  SpRecord,
  generateShareToken,
  getDefaultSpProfile,
  getPublicOriginFromRequest,
} from "@/lib/purchase-order-sp";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
};

const spItemSchema = z.object({
  id: z.string().trim().min(1).max(120),
  source: z.enum(["MASTER", "MANUAL"]),
  productId: z.string().trim().max(120).nullable().optional(),
  sku: z.string().trim().max(80).nullable().optional(),
  name: z.string().trim().min(1, "Nama item wajib diisi").max(250),
  unit: z.string().trim().min(1, "Satuan wajib diisi").max(50),
  qty: z.number().positive("Jumlah harus lebih dari 0").max(1_000_000),
  currentStock: z.number().nullable().optional(),
  notes: z.string().trim().max(200).optional(),
});

const createSpSchema = z.object({
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  spNumber: z.string().trim().min(1, "Nomor Surat Pesanan wajib diisi").max(80),
  spType: z.enum(["REGULER", "OOT", "PREKURSOR", "PSIKOTROPIKA", "UMUM"]).default("REGULER"),
  orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD"),
  supplierName: z.string().trim().min(1, "Nama PBF / Supplier wajib diisi").max(200),
  supplierAddress: z.string().trim().max(300).optional().default(""),
  supplierPhone: z.string().trim().max(40).optional().default(""),
  senderName: z.string().trim().max(200).optional().default(""),
  senderAddress: z.string().trim().max(300).optional().default(""),
  senderPhone: z.string().trim().max(40).optional().default(""),
  responsibleName: z.string().trim().max(150).optional().default(""),
  responsibleRole: z.string().trim().max(120).optional().default(""),
  licenseNumber: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  notes: z.string().trim().max(800).optional().default(""),
  items: z.array(spItemSchema).min(1, "Minimal 1 item pesanan wajib ditambahkan").max(200),
  saveProfile: z.boolean().optional().default(true),
  status: z.enum(["DRAFT", "SENT", "COMPLETED"]).optional().default("DRAFT"),
});

const patchSpSchema = z.object({
  id: z.string().trim().min(24).max(64),
  businessSlug: z.string().trim().min(1).max(120).default("apotik-tamansari"),
  status: z.enum(["DRAFT", "SENT", "COMPLETED"]).optional(),
  spNumber: z.string().trim().min(1).max(80).optional(),
  spType: z.enum(["REGULER", "OOT", "PREKURSOR", "PSIKOTROPIKA", "UMUM"]).optional(),
  orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  supplierName: z.string().trim().min(1).max(200).optional(),
  supplierAddress: z.string().trim().max(300).optional(),
  supplierPhone: z.string().trim().max(40).optional(),
  senderName: z.string().trim().max(200).optional(),
  senderAddress: z.string().trim().max(300).optional(),
  senderPhone: z.string().trim().max(40).optional(),
  responsibleName: z.string().trim().max(150).optional(),
  responsibleRole: z.string().trim().max(120).optional(),
  licenseNumber: z.string().trim().max(120).optional(),
  city: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(800).optional(),
  items: z.array(spItemSchema).min(1).max(200).optional(),
});

function buildNextSpNumber(businessSlug: string, existingCount: number): string {
  const prefix =
    businessSlug === "apotik-tamansari"
      ? "AT"
      : businessSlug
          .split("-")
          .map((p) => p[0] || "")
          .join("")
          .toUpperCase()
          .slice(0, 3) || "GBC";
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const seq = String(existingCount + 1).padStart(3, "0");
  return `SP/${prefix}/${y}/${m}/${seq}`;
}

function attachUrls(sp: SpRecord, origin: string) {
  const pdfUrl = `${origin}/api/public/sp/${sp.shareToken}`;
  const previewUrl = `${pdfUrl}?preview=1`;
  return { ...sp, pdfUrl, previewUrl };
}

function canKasirAccessPharmacySlug(
  session: NonNullable<Awaited<ReturnType<typeof getSessionFromRequest>>>,
  businessSlug: string
): boolean {
  return session.businessAccesses.some(
    (a) =>
      a.businessSlug === businessSlug &&
      a.role === "KASIR" &&
      (a.businessType === "PHARMACY" || a.businessSlug === "apotik-tamansari")
  );
}

async function requirePesananAccess(request: NextRequest, businessSlug?: string) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return {
      session: null,
      error: NextResponse.json({ success: false, message: "Autentikasi diperlukan." }, { status: 401 }),
    };
  }
  const isOwner = isOwnerOrDevRole(session.user.platformRole);
  if (!isOwner) {
    const allowed = businessSlug
      ? canKasirAccessPharmacySlug(session, businessSlug)
      : session.businessAccesses.some(
          (a) =>
            a.role === "KASIR" &&
            (a.businessType === "PHARMACY" || a.businessSlug === "apotik-tamansari")
        );
    if (!allowed) {
      return {
        session: null,
        error: NextResponse.json(
          {
            success: false,
            message: "Akses ditolak: fitur Surat Pesanan PBF hanya untuk Owner atau Kasir Apotik.",
          },
          { status: 403 }
        ),
      };
    }
  }
  const subBlocked = await checkSubscriptionBlock(session);
  if (subBlocked) return { session: null, error: subBlocked };
  return { session, error: null };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const { error } = await requirePesananAccess(request, businessSlug);
    if (error) return error;

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true, name: true, slug: true, type: true, address: true, phone: true },
    });
    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan." },
        { status: 404 }
      );
    }

    const origin = getPublicOriginFromRequest(request);
    const [spRows, profileRow, suppliers] = await Promise.all([
      prisma.appSetting.findMany({
        where: {
          businessId: business.id,
          key: { startsWith: SP_KEY_PREFIX },
        },
        orderBy: { updatedAt: "desc" },
        take: 200,
        select: { value: true },
      }),
      prisma.appSetting.findUnique({
        where: { key: `${SP_PROFILE_PREFIX}${business.slug}` },
        select: { value: true },
      }),
      prisma.supplier.findMany({
        where: { businessId: business.id },
        select: { id: true, name: true, address: true, phone: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const orders: SpRecord[] = [];
    for (const row of spRows) {
      try {
        const parsed = JSON.parse(row.value) as SpRecord;
        if (parsed && parsed.shareToken && Array.isArray(parsed.items)) {
          orders.push(parsed);
        }
      } catch {
        // skip corrupted rows
      }
    }
    orders.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

    const defaultProfile = getDefaultSpProfile(
      business.name,
      business.type,
      business.address,
      business.phone
    );
    let profile: SpProfile = defaultProfile;
    if (profileRow?.value) {
      try {
        profile = { ...defaultProfile, ...JSON.parse(profileRow.value) };
      } catch {}
    }

    const nextSpNumber = buildNextSpNumber(business.slug, orders.length);

    return NextResponse.json(
      {
        success: true,
        orders: orders.map((sp) => attachUrls(sp, origin)),
        profile,
        suppliers,
        nextSpNumber,
      },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (err: any) {
    console.error("[API Pesanan GET Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar Surat Pesanan PBF." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = createSpSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data Surat Pesanan tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const { session, error } = await requirePesananAccess(request, body.businessSlug);
    if (error || !session) return error!;

    const business = await prisma.business.findUnique({
      where: { slug: body.businessSlug },
      select: { id: true, name: true, slug: true, type: true, address: true, phone: true },
    });
    if (!business) {
      return NextResponse.json({ success: false, message: "Unit bisnis tidak ditemukan." }, { status: 400 });
    }

    const defaultProfile = getDefaultSpProfile(
      business.name,
      business.type,
      business.address,
      business.phone
    );
    const shareToken = generateShareToken();
    const nowIso = new Date().toISOString();

    const record: SpRecord = {
      id: shareToken,
      shareToken,
      businessId: business.id,
      businessSlug: business.slug,
      businessType: business.type,
      spNumber: body.spNumber,
      spType: body.spType,
      orderDate: body.orderDate,
      supplierName: body.supplierName,
      supplierAddress: body.supplierAddress,
      supplierPhone: body.supplierPhone,
      senderName: body.senderName || defaultProfile.businessName,
      senderAddress: body.senderAddress || defaultProfile.address,
      senderPhone: body.senderPhone || defaultProfile.phone,
      responsibleName: body.responsibleName || "",
      responsibleRole: body.responsibleRole || defaultProfile.responsibleRole,
      licenseNumber: body.licenseNumber || "",
      city: body.city || "",
      notes: body.notes || "",
      items: body.items,
      status: body.status || "DRAFT",
      createdByName: session.user.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const ops = [
      prisma.appSetting.create({
        data: {
          businessId: business.id,
          key: `${SP_KEY_PREFIX}${shareToken}`,
          value: JSON.stringify(record),
          description: `Surat Pesanan PBF ${record.spNumber} - ${record.supplierName}`.slice(0, 200),
          updatedById: session.user.id,
        },
      }),
    ];

    if (body.saveProfile) {
      const profileToSave: SpProfile = {
        businessName: record.senderName,
        address: record.senderAddress,
        phone: record.senderPhone,
        responsibleName: record.responsibleName,
        responsibleRole: record.responsibleRole,
        licenseNumber: record.licenseNumber,
        city: record.city,
      };
      ops.push(
        prisma.appSetting.upsert({
          where: { key: `${SP_PROFILE_PREFIX}${business.slug}` },
          update: {
            businessId: business.id,
            value: JSON.stringify(profileToSave),
            updatedById: session.user.id,
          },
          create: {
            businessId: business.id,
            key: `${SP_PROFILE_PREFIX}${business.slug}`,
            value: JSON.stringify(profileToSave),
            description: `Kop surat default SP PBF (${business.name})`,
            updatedById: session.user.id,
          },
        })
      );
    }

    await prisma.$transaction(ops);

    const origin = getPublicOriginFromRequest(request);
    return NextResponse.json({
      success: true,
      message: `Surat Pesanan ${record.spNumber} berhasil disimpan!`,
      order: attachUrls(record, origin),
    });
  } catch (err: any) {
    console.error("[API Pesanan POST Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan Surat Pesanan PBF." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { session, error } = await requirePesananAccess(request);
    if (error || !session) return error!;

    const rawBody = await request.json().catch(() => null);
    const parsed = patchSpSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data pembaruan SP tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    if (!SHARE_TOKEN_RE.test(body.id)) {
      return NextResponse.json({ success: false, message: "ID Surat Pesanan tidak valid." }, { status: 400 });
    }

    const existingRow = await prisma.appSetting.findUnique({
      where: { key: `${SP_KEY_PREFIX}${body.id}` },
      select: { id: true, businessId: true, value: true },
    });
    if (!existingRow) {
      return NextResponse.json({ success: false, message: "Surat Pesanan tidak ditemukan." }, { status: 404 });
    }

    const current = JSON.parse(existingRow.value) as SpRecord;
    if (
      !isOwnerOrDevRole(session.user.platformRole) &&
      !canKasirAccessPharmacySlug(session, current.businessSlug)
    ) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak ke Surat Pesanan unit bisnis ini." },
        { status: 403 }
      );
    }
    const updated: SpRecord = {
      ...current,
      status: body.status ?? current.status,
      spNumber: body.spNumber ?? current.spNumber,
      spType: body.spType ?? current.spType,
      orderDate: body.orderDate ?? current.orderDate,
      supplierName: body.supplierName ?? current.supplierName,
      supplierAddress: body.supplierAddress ?? current.supplierAddress,
      supplierPhone: body.supplierPhone ?? current.supplierPhone,
      senderName: body.senderName ?? current.senderName,
      senderAddress: body.senderAddress ?? current.senderAddress,
      senderPhone: body.senderPhone ?? current.senderPhone,
      responsibleName: body.responsibleName ?? current.responsibleName,
      responsibleRole: body.responsibleRole ?? current.responsibleRole,
      licenseNumber: body.licenseNumber ?? current.licenseNumber,
      city: body.city ?? current.city,
      notes: body.notes ?? current.notes,
      items: body.items ?? current.items,
      updatedAt: new Date().toISOString(),
    };

    await prisma.appSetting.update({
      where: { key: `${SP_KEY_PREFIX}${body.id}` },
      data: {
        value: JSON.stringify(updated),
        description: `Surat Pesanan PBF ${updated.spNumber} - ${updated.supplierName}`.slice(0, 200),
        updatedById: session.user.id,
      },
    });

    const origin = getPublicOriginFromRequest(request);
    return NextResponse.json({
      success: true,
      message: "Surat Pesanan berhasil diperbarui.",
      order: attachUrls(updated, origin),
    });
  } catch (err: any) {
    console.error("[API Pesanan PATCH Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui Surat Pesanan." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { session, error } = await requirePesananAccess(request);
    if (error || !session) return error!;

    const { searchParams } = new URL(request.url);
    const id = (searchParams.get("id") || "").trim();
    if (!SHARE_TOKEN_RE.test(id)) {
      return NextResponse.json({ success: false, message: "ID Surat Pesanan tidak valid." }, { status: 400 });
    }

    const existingRow = await prisma.appSetting.findUnique({
      where: { key: `${SP_KEY_PREFIX}${id}` },
      select: { value: true },
    });
    if (!existingRow) {
      return NextResponse.json({ success: false, message: "Surat Pesanan tidak ditemukan." }, { status: 404 });
    }
    const existingSp = JSON.parse(existingRow.value) as SpRecord;
    if (
      !isOwnerOrDevRole(session.user.platformRole) &&
      !canKasirAccessPharmacySlug(session, existingSp.businessSlug)
    ) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak ke Surat Pesanan unit bisnis ini." },
        { status: 403 }
      );
    }

    const res = await prisma.appSetting.deleteMany({
      where: { key: `${SP_KEY_PREFIX}${id}` },
    });
    if (res.count === 0) {
      return NextResponse.json({ success: false, message: "Surat Pesanan tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: "Surat Pesanan berhasil dihapus dan link share telah dinonaktifkan.",
    });
  } catch (err: any) {
    console.error("[API Pesanan DELETE Error]", err?.message || err);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus Surat Pesanan." },
      { status: 500 }
    );
  }
}
