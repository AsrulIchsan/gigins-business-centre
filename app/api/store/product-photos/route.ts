/**
 * API /api/store/product-photos
 * Authenticated Webstore product photo management backed by Neon Postgres (ProductImage).
 * Strictly accessible by OWNER or authorized branch MANAGER only.
 * Enforces strictly < 1 MB binary size and valid JPEG/PNG/WebP base64 payload on server.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

const MAX_BINARY_BYTES = 1024 * 1024; // 1 MB strict cap
const DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

const uploadSchema = z.object({
  businessSlug: z.string().trim().max(120).optional(),
  productId: z.string().trim().min(1, "ID produk wajib diisi").max(120),
  dataUrl: z.string().min(30, "Data foto tidak valid").max(1_600_000, "Ukuran foto melebihi batas 1 MB."),
});

const deleteSchema = z.object({
  productId: z.string().trim().min(1, "ID produk wajib diisi").max(120),
});

function canManageStorePhotos(
  session: NonNullable<Awaited<ReturnType<typeof getSessionFromRequest>>>,
  businessSlug: string
): boolean {
  if (isOwnerOrDevRole(session.user.platformRole)) return true;
  return session.businessAccesses.some(
    (a) => a.businessSlug === businessSlug && (a.role === "OWNER" || a.role === "MANAGER")
  );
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

    const { searchParams } = new URL(request.url);
    const businessSlug = (searchParams.get("businessSlug") || "apotik-tamansari").trim();
    const filter = (searchParams.get("filter") || "ALL").toUpperCase();
    const q = (searchParams.get("q") || "").trim();

    if (!canManageStorePhotos(session, businessSlug)) {
      return NextResponse.json(
        {
          success: false,
          message: "Akses ditolak: hanya Owner atau Manajer bisnis ini yang dapat mengelola foto produk.",
        },
        { status: 403 }
      );
    }

    const business = await prisma.business.findUnique({
      where: { slug: businessSlug },
      select: { id: true, name: true, slug: true },
    });
    if (!business) {
      return NextResponse.json({
        success: true,
        counts: { total: 0, withPhoto: 0, withoutPhoto: 0 },
        products: [],
      });
    }

    const searchClause = q
      ? Prisma.sql`AND (
          p.name ILIKE ${`%${q}%`}
          OR COALESCE(c.name, '') ILIKE ${`%${q}%`}
          OR EXISTS (
            SELECT 1 FROM "ProductBarcode" pb2
            WHERE pb2."productId" = p.id AND pb2.barcode ILIKE ${`%${q}%`}
          )
        )`
      : Prisma.empty;

    const filterClause =
      filter === "WITH_PHOTO"
        ? Prisma.sql`AND pi."productId" IS NOT NULL`
        : filter === "NO_PHOTO"
        ? Prisma.sql`AND pi."productId" IS NULL`
        : Prisma.empty;

    const [countRows, rows] = await Promise.all([
      prisma.$queryRaw<
        Array<{ total: number; withPhoto: number; withoutPhoto: number }>
      >(Prisma.sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE pi."productId" IS NOT NULL)::int AS "withPhoto",
          COUNT(*) FILTER (WHERE pi."productId" IS NULL)::int AS "withoutPhoto"
        FROM "Product" p
        LEFT JOIN "ProductImage" pi ON pi."productId" = p.id
        WHERE p."businessId" = ${business.id}
          AND p."isActive" = true
      `),
      prisma.$queryRaw<
        Array<{
          id: string;
          name: string;
          category: string;
          barcode: string | null;
          unitName: string;
          sellPrice: number;
          totalStock: number;
          hasImage: boolean;
          sizeBytes: number | null;
          updatedAtMs: number | null;
        }>
      >(Prisma.sql`
        SELECT
          p.id,
          p.name,
          COALESCE(c.name, 'Umum') AS category,
          bc.barcode,
          COALESCE(pu.unit_name, 'Pcs') AS "unitName",
          COALESCE(pu.sell_price, 0)::float8 AS "sellPrice",
          COALESCE(stk.total_qty, 0)::float8 AS "totalStock",
          (pi."productId" IS NOT NULL) AS "hasImage",
          pi."sizeBytes"::int AS "sizeBytes",
          CASE
            WHEN pi."updatedAt" IS NOT NULL
            THEN (EXTRACT(EPOCH FROM pi."updatedAt") * 1000)::float8
            ELSE NULL
          END AS "updatedAtMs"
        FROM "Product" p
        LEFT JOIN "ProductCategory" c ON c.id = p."categoryId"
        LEFT JOIN "ProductImage" pi ON pi."productId" = p.id
        LEFT JOIN LATERAL (
          SELECT barcode FROM "ProductBarcode" WHERE "productId" = p.id LIMIT 1
        ) bc ON true
        LEFT JOIN LATERAL (
          SELECT u.name AS unit_name, pu2."sellPrice" AS sell_price
          FROM "ProductUnit" pu2
          JOIN "Unit" u ON u.id = pu2."unitId"
          WHERE pu2."productId" = p.id
          ORDER BY pu2."isBaseUnit" DESC, pu2."conversionFactor" ASC
          LIMIT 1
        ) pu ON true
        LEFT JOIN LATERAL (
          SELECT SUM(b.quantity) AS total_qty
          FROM "ProductBatch" b
          WHERE b."productId" = p.id
        ) stk ON true
        WHERE p."businessId" = ${business.id}
          AND p."isActive" = true
          ${searchClause}
          ${filterClause}
        ORDER BY p.name ASC
      `),
    ]);

    const counts = countRows[0] || { total: 0, withPhoto: 0, withoutPhoto: 0 };

    return NextResponse.json({
      success: true,
      counts,
      products: rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        barcode: r.barcode || "",
        unit: r.unitName,
        price: Number(r.sellPrice || 0),
        stock: Number(r.totalStock || 0),
        hasImage: Boolean(r.hasImage),
        imageSizeBytes: r.sizeBytes || 0,
        imageUrl: r.hasImage
          ? `/api/store/product-image/${r.id}?v=${Math.floor(Number(r.updatedAtMs || 0))}`
          : null,
      })),
    });
  } catch (error: any) {
    console.error("[Product Photos GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar foto produk." },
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
    const parsed = uploadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data foto tidak valid." },
        { status: 400 }
      );
    }

    const { productId, dataUrl } = parsed.data;
    const match = DATA_URL_RE.exec(dataUrl);
    if (!match) {
      return NextResponse.json(
        { success: false, message: "Format foto harus JPG, PNG, atau WebP." },
        { status: 400 }
      );
    }

    const sizeBytes = Buffer.byteLength(match[1], "base64");
    if (sizeBytes <= 0 || sizeBytes >= MAX_BINARY_BYTES) {
      return NextResponse.json(
        { success: false, message: "Ukuran foto setelah kompresi harus di bawah 1 MB." },
        { status: 400 }
      );
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { business: { select: { id: true, name: true, slug: true } } },
    });
    if (!product) {
      return NextResponse.json(
        { success: false, message: "Produk tidak ditemukan." },
        { status: 404 }
      );
    }

    const slug = product.business?.slug || "apotik-tamansari";
    if (!canManageStorePhotos(session, slug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak untuk bisnis ini." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const saved = await prisma.productImage.upsert({
      where: { productId: product.id },
      update: { dataUrl, sizeBytes },
      create: { productId: product.id, dataUrl, sizeBytes },
      select: { productId: true, sizeBytes: true, updatedAt: true },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: product.business?.id,
      businessName: product.business?.name,
      businessSlug: slug,
      module: "PRODUCT",
      action: "UPDATE",
      entityId: product.id,
      entityName: product.name,
      description: `Foto produk webstore "${product.name}" diunggah (${Math.round(sizeBytes / 1024)} KB).`,
    }).catch(() => {});

    const updatedAtMs = saved.updatedAt.getTime();
    return NextResponse.json({
      success: true,
      message: `Foto "${product.name}" berhasil disimpan.`,
      productId: saved.productId,
      sizeBytes: saved.sizeBytes,
      imageUrl: `/api/store/product-image/${saved.productId}?v=${updatedAtMs}`,
    });
  } catch (error: any) {
    console.error("[Product Photos POST Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan foto produk." },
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

    const { searchParams } = new URL(request.url);
    const paramId = searchParams.get("productId");
    const body = paramId ? { productId: paramId } : await request.json().catch(() => null);
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "ID produk tidak valid." },
        { status: 400 }
      );
    }

    const product = await prisma.product.findUnique({
      where: { id: parsed.data.productId },
      include: { business: { select: { id: true, name: true, slug: true } } },
    });
    if (!product) {
      return NextResponse.json(
        { success: false, message: "Produk tidak ditemukan." },
        { status: 404 }
      );
    }

    const slug = product.business?.slug || "apotik-tamansari";
    if (!canManageStorePhotos(session, slug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak untuk bisnis ini." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    await prisma.productImage.deleteMany({ where: { productId: product.id } });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: product.business?.id,
      businessName: product.business?.name,
      businessSlug: slug,
      module: "PRODUCT",
      action: "DELETE",
      entityId: product.id,
      entityName: product.name,
      description: `Foto produk webstore "${product.name}" dihapus.`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Foto "${product.name}" berhasil dihapus.`,
      productId: product.id,
    });
  } catch (error: any) {
    console.error("[Product Photos DELETE Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menghapus foto produk." },
      { status: 500 }
    );
  }
}
