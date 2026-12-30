/**
 * API /api/products
 * Authenticated product management backed by Neon Postgres (Prisma).
 * GET: Returns products with units & batches (masks buyPrice/HPP unless user has can_view_hpp or OWNER).
 * POST / PUT: Requires OWNER/MANAGER (or can_edit_price / can_stock_opname permission) and persists to DB.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma, StockTransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, hasPermission, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

const unitInputSchema = z.object({
  id: z.string().optional(),
  unitName: z.string().trim().min(1).max(60),
  conversionFactor: z.number().positive().max(100000).default(1),
  isBaseUnit: z.boolean().default(false),
  buyPrice: z.number().nonnegative().max(1000000000).default(0),
  sellPrice: z.number().nonnegative().max(1000000000).default(0),
});

const batchInputSchema = z.object({
  id: z.string().trim().max(120).optional(),
  batchNumber: z.string().trim().min(1, "Nomor batch wajib diisi").max(80),
  purchaseDate: z.string().trim().max(40).nullable().optional(),
  expiredDate: z.string().trim().max(40).nullable().optional(),
  quantity: z.number().min(-100000).max(10000000).default(0),
  buyPrice: z.number().nonnegative().max(1000000000).default(0),
});

function parseUtcDate(raw?: string | null): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T00:00:00.000Z`);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
}

const createProductSchema = z.object({
  businessId: z.string().max(100).optional(),
  businessSlug: z.string().max(100).optional(),
  name: z.string().trim().min(1, "Nama produk wajib diisi").max(200),
  genericName: z.string().trim().max(200).optional(),
  category: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).nullable().optional(),
  barcode: z.string().trim().max(80).optional(),
  baseUnit: z.string().trim().max(60).optional(),
  buyPrice: z.number().nonnegative().max(1000000000).default(0),
  sellPrice: z.number().nonnegative().max(1000000000).default(0),
  initialStock: z.number().nonnegative().max(10000000).default(0),
  batchNumber: z.string().trim().max(80).optional(),
  purchaseDate: z.string().trim().max(40).nullable().optional(),
  expiredDate: z.string().trim().max(40).nullable().optional(),
  supplierName: z.string().trim().max(200).optional(),
  isConsignment: z.boolean().optional(),
  units: z.array(unitInputSchema).max(20).optional(),
});

const updateProductSchema = z.object({
  businessId: z.string().max(100).optional(),
  businessSlug: z.string().max(100).optional(),
  productId: z.string().trim().min(1).max(120),
  productName: z.string().trim().max(200).optional(),
  oldData: z.record(z.unknown()).optional(),
  newData: z.object({
    name: z.string().trim().max(200).optional(),
    genericName: z.string().trim().max(200).optional(),
    category: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).nullable().optional(),
    barcode: z.string().trim().max(80).optional(),
    totalStock: z.number().min(-100000).max(10000000).optional(),
    sellPrice: z.number().nonnegative().max(1000000000).optional(),
    buyPrice: z.number().nonnegative().max(1000000000).optional(),
    units: z.array(unitInputSchema).max(20).optional(),
    batches: z.array(batchInputSchema).max(100).optional(),
  }),
  reason: z.string().max(300).optional(),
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

    const { searchParams } = new URL(request.url);
    const businessSlug = searchParams.get("businessSlug") || "apotik-tamansari";
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    if (!isOwner && !canAccessBusiness(session, businessSlug)) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak ke katalog bisnis ini." },
        { status: 403 }
      );
    }

    const bizAccess = session.businessAccesses.find((a) => a.businessSlug === businessSlug);
    const isKasir =
      session.user.platformRole === "KASIR" || bizAccess?.role === "KASIR";
    const canViewHpp =
      isOwner ||
      (isKasir && Boolean(bizAccess)) ||
      hasPermission(bizAccess, "can_view_hpp");

    const business = await prisma.business.findUnique({ where: { slug: businessSlug } });
    if (!business) {
      return NextResponse.json({ success: true, products: [] });
    }

    const q = (searchParams.get("q") || "").trim();
    const limitParam = parseInt(searchParams.get("limit") || "", 10);
    const take = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 5000) : null;

    const searchClause = q
      ? Prisma.sql`AND (
          p.name ILIKE ${`%${q}%`}
          OR COALESCE(p."genericName", '') ILIKE ${`%${q}%`}
          OR COALESCE(c.name, '') ILIKE ${`%${q}%`}
          OR COALESCE(p.location, '') ILIKE ${`%${q}%`}
          OR EXISTS (
            SELECT 1 FROM "ProductBarcode" pb2
            WHERE pb2."productId" = p.id AND pb2.barcode ILIKE ${`%${q}%`}
          )
        )`
      : Prisma.empty;
    const limitClause = take ? Prisma.sql`LIMIT ${take}` : Prisma.empty;

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        genericName: string | null;
        category: string | null;
        location: string | null;
        barcode: string | null;
        isConsignment: boolean;
        supplierName: string | null;
        minStock: unknown;
        maxStock: unknown;
        units: Array<{
          id: string;
          unitName: string;
          conversionFactor: number;
          isBaseUnit: boolean;
          buyPrice: number;
          sellPrice: number;
        }>;
        batches: Array<{
          id: string;
          batchNumber: string;
          purchaseDate: string | null;
          expiredDate: string | null;
          quantity: number;
          buyPrice: number;
        }>;
      }>
    >(Prisma.sql`
      SELECT
        p.id,
        p.name,
        p."genericName",
        c.name AS category,
        p.location,
        bc.barcode,
        p."isConsignment",
        s.name AS "supplierName",
        p."minStock",
        p."maxStock",
        COALESCE(pu_agg.units, '[]'::json) AS units,
        COALESCE(pb_agg.batches, '[]'::json) AS batches
      FROM "Product" p
      LEFT JOIN "ProductCategory" c ON c.id = p."categoryId"
      LEFT JOIN "Supplier" s ON s.id = p."supplierId"
      LEFT JOIN LATERAL (
        SELECT barcode FROM "ProductBarcode" WHERE "productId" = p.id LIMIT 1
      ) bc ON true
      LEFT JOIN LATERAL (
        SELECT json_agg(
          json_build_object(
            'id', pu.id,
            'unitName', u.name,
            'conversionFactor', pu."conversionFactor"::float8,
            'isBaseUnit', pu."isBaseUnit",
            'buyPrice', pu."buyPrice"::float8,
            'sellPrice', pu."sellPrice"::float8
          ) ORDER BY pu."conversionFactor" ASC
        ) AS units
        FROM "ProductUnit" pu
        JOIN "Unit" u ON u.id = pu."unitId"
        WHERE pu."productId" = p.id
      ) pu_agg ON true
      LEFT JOIN LATERAL (
        SELECT json_agg(
          json_build_object(
            'id', b.id,
            'batchNumber', b."batchNumber",
            'purchaseDate', CASE
              WHEN b."purchaseDate" IS NOT NULL
              THEN to_char(b."purchaseDate" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ELSE NULL
            END,
            'expiredDate', CASE
              WHEN b."expiredDate" IS NOT NULL
              THEN to_char(b."expiredDate" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              ELSE NULL
            END,
            'quantity', b.quantity::float8,
            'buyPrice', b."buyPrice"::float8
          ) ORDER BY b."expiredDate" ASC NULLS LAST, b."createdAt" ASC
        ) AS batches
        FROM "ProductBatch" b
        WHERE b."productId" = p.id
      ) pb_agg ON true
      WHERE p."businessId" = ${business.id}
        AND p."isActive" = true
        ${searchClause}
      ORDER BY p.name ASC
      ${limitClause}
    `);

    const mapped = rows.map((p) => {
      const unitsRaw = Array.isArray(p.units) ? p.units : [];
      const batchesRaw = Array.isArray(p.batches) ? p.batches : [];
      const baseUnitObj = unitsRaw.find((u) => u.isBaseUnit) || unitsRaw[0];
      const totalStock = batchesRaw.reduce((sum, b) => sum + Number(b.quantity), 0);
      const baseBuy = baseUnitObj ? Number(baseUnitObj.buyPrice) : 0;
      const baseSell = baseUnitObj ? Number(baseUnitObj.sellPrice) : 0;
      const marginPct = baseBuy > 0 ? Math.round(((baseSell - baseBuy) / baseBuy) * 100) : 25;

      return {
        id: p.id,
        name: p.name,
        genericName: p.genericName || "",
        category: p.category || "Umum",
        location: p.location || "",
        barcode: p.barcode || "",
        isConsignment: p.isConsignment,
        supplierName: p.supplierName || "-",
        minStock: Number(p.minStock),
        maxStock: Number(p.maxStock),
        baseUnit: baseUnitObj?.unitName || "Tablet",
        defaultMarginPct: canViewHpp ? marginPct : 0,
        units: unitsRaw.map((u) => ({
          id: u.id,
          unitName: u.unitName,
          conversionFactor: Number(u.conversionFactor),
          isBaseUnit: u.isBaseUnit,
          buyPrice: canViewHpp ? Number(u.buyPrice) : 0,
          sellPrice: Number(u.sellPrice),
        })),
        batches: batchesRaw.map((b) => ({
          id: b.id,
          batchNumber: b.batchNumber,
          purchaseDate: b.purchaseDate || null,
          expiredDate: b.expiredDate || null,
          quantity: Number(b.quantity),
          buyPrice: canViewHpp ? Number(b.buyPrice) : 0,
        })),
        totalStock,
      };
    });

    return NextResponse.json({
      success: true,
      source: "database",
      total: mapped.length,
      products: mapped,
    });
  } catch (error: any) {
    console.error("[API Products GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar produk." },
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
    const parsed = createProductSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data produk tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const business =
      (body.businessId ? await prisma.business.findUnique({ where: { id: body.businessId } }) : null) ||
      (body.businessSlug ? await prisma.business.findUnique({ where: { slug: body.businessSlug } }) : null) ||
      (await prisma.business.findUnique({ where: { slug: "apotik-tamansari" } }));

    if (!business) {
      return NextResponse.json({ success: false, message: "Bisnis tidak ditemukan." }, { status: 400 });
    }

    const bizAccess = session.businessAccesses.find((a) => a.businessSlug === business.slug);
    const isKasir =
      session.user.platformRole === "KASIR" || bizAccess?.role === "KASIR";
    if (!isOwner && (!bizAccess || (!isKasir && !hasPermission(bizAccess, "can_edit_price")))) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: izin tambah produk diperlukan." },
        { status: 403 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const catName = body.category?.trim() || "Analgesik & Antipiretik";
      let category = await tx.productCategory.findFirst({
        where: { businessId: business.id, name: catName },
      });
      if (!category) {
        category = await tx.productCategory.create({
          data: { businessId: business.id, name: catName, createdById: session.user.id },
        });
      }

      let supplierId: string | null = null;
      if (body.supplierName) {
        const sup = await tx.supplier.findFirst({
          where: { name: body.supplierName.trim() },
        });
        if (sup) supplierId = sup.id;
      }

      const product = await tx.product.create({
        data: {
          businessId: business.id,
          name: body.name,
          genericName: body.genericName || body.name,
          categoryId: category.id,
          location: body.location?.trim() || null,
          supplierId,
          isConsignment: !!body.isConsignment,
          minStock: 2,
          maxStock: Math.max(100, body.initialStock * 3),
          isActive: true,
        },
      });

      const unitsToCreate =
        body.units && body.units.length > 0
          ? body.units
          : [
              {
                unitName: body.baseUnit || "Tablet",
                conversionFactor: 1,
                isBaseUnit: true,
                buyPrice: body.buyPrice,
                sellPrice: body.sellPrice,
              },
            ];

      let baseProductUnitId = "";
      let baseUnitId = "";
      for (const u of unitsToCreate) {
        const unit = await tx.unit.upsert({
          where: { name: u.unitName },
          update: {},
          create: { name: u.unitName, businessId: business.id },
        });
        const pu = await tx.productUnit.create({
          data: {
            productId: product.id,
            unitId: unit.id,
            conversionFactor: u.conversionFactor || 1,
            isBaseUnit: !!u.isBaseUnit,
            buyPrice: u.buyPrice,
            sellPrice: u.sellPrice,
          },
        });
        if (u.isBaseUnit || !baseProductUnitId) {
          baseProductUnitId = pu.id;
          baseUnitId = unit.id;
        }
      }

      if (body.barcode && baseUnitId) {
        const exists = await tx.productBarcode.findUnique({ where: { barcode: body.barcode } });
        if (!exists) {
          await tx.productBarcode.create({
            data: {
              productId: product.id,
              barcode: body.barcode,
              unitId: baseUnitId,
            },
          });
        }
      }

      const shouldCreateBatch =
        baseProductUnitId &&
        (body.initialStock > 0 ||
          Boolean(body.batchNumber?.trim()) ||
          Boolean(body.expiredDate?.trim()) ||
          Boolean(body.purchaseDate?.trim()));
      if (shouldCreateBatch) {
        const batchNumber = body.batchNumber?.trim() || `BCH-${Date.now().toString().slice(-6)}`;
        const expDate = parseUtcDate(body.expiredDate);
        const buyDate = parseUtcDate(body.purchaseDate);
        const batch = await tx.productBatch.create({
          data: {
            businessId: business.id,
            productId: product.id,
            productUnitId: baseProductUnitId,
            batchNumber,
            purchaseDate: buyDate,
            expiredDate: expDate,
            quantity: body.initialStock,
            buyPrice: body.buyPrice,
          },
        });
        if (body.initialStock > 0) {
          await tx.stockCard.create({
            data: {
              businessId: business.id,
              productId: product.id,
              batchId: batch.id,
              transactionType: StockTransactionType.ADJUSTMENT,
              transactionRef: `INIT-${batchNumber}`,
              quantityIn: body.initialStock,
              quantityOut: 0,
              balanceBefore: 0,
              balanceAfter: body.initialStock,
              unitId: baseUnitId,
              notes: "Stok awal penambahan produk",
              createdById: session.user.id,
            },
          });
        }
      }

      return product;
    }, { maxWait: 10000, timeout: 15000 });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      module: "PRODUCT",
      action: "CREATE",
      entityId: created.id,
      entityName: created.name,
      description: `Produk baru ditambahkan: ${created.name}`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Obat baru "${created.name}" berhasil disimpan ke database!`,
      data: {
        id: created.id,
        name: created.name,
        createdAt: created.createdAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error("[API Products POST Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal menambahkan produk baru." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json(
        { success: false, message: "Autentikasi diperlukan." },
        { status: 401 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = updateProductSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data perubahan produk tidak valid." },
        { status: 400 }
      );
    }

    const { productId, newData, oldData = {}, reason = "" } = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        business: true,
        productUnits: { include: { unit: true } },
        productBatches: { orderBy: [{ expiredDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] },
      },
    });

    if (!product) {
      return NextResponse.json({ success: false, message: "Produk tidak ditemukan di database." }, { status: 404 });
    }

    const slug = product.business?.slug || "apotik-tamansari";
    const bizAccess = session.businessAccesses.find((a) => a.businessSlug === slug);
    const isKasir =
      session.user.platformRole === "KASIR" || bizAccess?.role === "KASIR";
    if (
      !isOwner &&
      (!bizAccess ||
        (!isKasir &&
          !hasPermission(bizAccess, "can_edit_price") &&
          !hasPermission(bizAccess, "can_stock_opname")))
    ) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: izin edit produk diperlukan." },
        { status: 403 }
      );
    }

    const hasExplicitBatches = Array.isArray(newData.batches);
    if (hasExplicitBatches && newData.batches) {
      const seenBatchNumbers = new Set<string>();
      for (const b of newData.batches) {
        const key = b.batchNumber.trim().toLowerCase();
        if (seenBatchNumbers.has(key)) {
          return NextResponse.json(
            { success: false, message: `Nomor batch "${b.batchNumber}" duplikat. Setiap batch dalam satu produk harus memiliki nomor unik.` },
            { status: 400 }
          );
        }
        seenBatchNumbers.add(key);
        if (b.expiredDate && b.expiredDate.trim() && !parseUtcDate(b.expiredDate)) {
          return NextResponse.json(
            { success: false, message: `Tanggal expired untuk batch "${b.batchNumber}" tidak valid.` },
            { status: 400 }
          );
        }
      }
    }

    let deletedBatches = 0;
    let softZeroedBatches = 0;

    await prisma.$transaction(async (tx) => {
      const updateProductData: Record<string, any> = {};
      if (newData.name) updateProductData.name = newData.name;
      if (newData.genericName !== undefined) updateProductData.genericName = newData.genericName;
      if (newData.location !== undefined) {
        updateProductData.location = newData.location && newData.location.trim() ? newData.location.trim() : null;
      }
      if (newData.category && newData.category.trim()) {
        const catName = newData.category.trim();
        let cat = await tx.productCategory.findFirst({
          where: { businessId: product.businessId, name: catName },
        });
        if (!cat) {
          cat = await tx.productCategory.create({
            data: { businessId: product.businessId, name: catName, createdById: session.user.id },
          });
        }
        updateProductData.categoryId = cat.id;
      }
      if (Object.keys(updateProductData).length > 0) {
        await tx.product.update({
          where: { id: product.id },
          data: updateProductData,
        });
      }

      if (newData.barcode !== undefined && newData.barcode.trim()) {
        const bcVal = newData.barcode.trim();
        const existingBc = await tx.productBarcode.findUnique({ where: { barcode: bcVal } });
        const ownBc = await tx.productBarcode.findFirst({ where: { productId: product.id } });
        const baseUnitId =
          product.productUnits.find((pu) => pu.isBaseUnit)?.unitId ||
          product.productUnits[0]?.unitId;
        if (!existingBc) {
          if (ownBc) {
            await tx.productBarcode.update({ where: { id: ownBc.id }, data: { barcode: bcVal } });
          } else if (baseUnitId) {
            await tx.productBarcode.create({
              data: { productId: product.id, barcode: bcVal, unitId: baseUnitId },
            });
          }
        }
      }

      if (newData.units && newData.units.length > 0) {
        for (const u of newData.units) {
          const unit = await tx.unit.upsert({
            where: { name: u.unitName },
            update: {},
            create: { name: u.unitName, businessId: product.businessId },
          });
          const existingPu = product.productUnits.find((pu) => pu.unitId === unit.id);
          if (existingPu) {
            const oldSell = Number(existingPu.sellPrice);
            const oldBuy = Number(existingPu.buyPrice);
            await tx.productUnit.update({
              where: { id: existingPu.id },
              data: {
                sellPrice: u.sellPrice,
                buyPrice: u.buyPrice,
                conversionFactor: u.conversionFactor || existingPu.conversionFactor,
              },
            });
            // Keep base batch buyPrice synced with updated HPP only when caller did not submit explicit per-batch data
            if (
              !hasExplicitBatches &&
              Math.abs(oldBuy - u.buyPrice) > 0.01 &&
              existingPu.isBaseUnit &&
              product.productBatches.length > 0
            ) {
              await tx.productBatch.updateMany({
                where: { productId: product.id, productUnitId: existingPu.id },
                data: { buyPrice: u.buyPrice },
              });
            }
            if (Math.abs(oldSell - u.sellPrice) > 0.01) {
              await tx.priceHistory.create({
                data: {
                  businessId: product.businessId,
                  productId: product.id,
                  productUnitId: existingPu.id,
                  oldSellPrice: oldSell,
                  newSellPrice: u.sellPrice,
                  changedById: session.user.id,
                  reason: reason || "Update harga dari Master Data",
                },
              });
            }
          } else {
            await tx.productUnit.create({
              data: {
                productId: product.id,
                unitId: unit.id,
                conversionFactor: u.conversionFactor || 1,
                isBaseUnit: !!u.isBaseUnit,
                buyPrice: u.buyPrice,
                sellPrice: u.sellPrice,
              },
            });
          }
        }
      }

      if (hasExplicitBatches && newData.batches) {
        const basePu = product.productUnits.find((pu) => pu.isBaseUnit) || product.productUnits[0];
        if (basePu) {
          const existingById = new Map(product.productBatches.map((eb) => [eb.id, eb]));
          const existingByNum = new Map(
            product.productBatches.map((eb) => [eb.batchNumber.trim().toLowerCase(), eb])
          );
          const keptExistingIds = new Set<string>();
          let runningTotal = product.productBatches.reduce((sum, eb) => sum + Number(eb.quantity), 0);
          const txRef = `BCH-${Date.now().toString().slice(-6)}`;

          // Match each submitted batch against existing batches of THIS product only
          const resolvedEntries = newData.batches.map((b) => {
            const trimmedNum = b.batchNumber.trim();
            let existing = b.id ? existingById.get(b.id) : undefined;
            if (!existing) {
              const byNum = existingByNum.get(trimmedNum.toLowerCase());
              if (byNum && !keptExistingIds.has(byNum.id)) {
                existing = byNum;
              }
            }
            if (existing) keptExistingIds.add(existing.id);
            return { input: b, trimmedNum, existing };
          });

          // Temporarily rename colliding existing batchNumbers so simultaneous swaps (e.g. A<->B) never fail unique constraint
          const incomingLowerSet = new Set(resolvedEntries.map((r) => r.trimmedNum.toLowerCase()));
          const tmpStamp = Date.now();
          for (const eb of product.productBatches) {
            const match = resolvedEntries.find((r) => r.existing?.id === eb.id);
            const oldLower = eb.batchNumber.trim().toLowerCase();
            const isRenaming = match && match.trimmedNum.toLowerCase() !== oldLower;
            const isBeingRemoved = !keptExistingIds.has(eb.id);
            if ((isRenaming || isBeingRemoved) && incomingLowerSet.has(oldLower)) {
              await tx.productBatch.update({
                where: { id: eb.id },
                data: { batchNumber: `__TMP_${eb.id.slice(-8)}_${tmpStamp}` },
              });
            }
          }

          // Delete or soft-zero removed batches (respecting historical FK links)
          for (const eb of product.productBatches) {
            if (keptExistingIds.has(eb.id)) continue;
            const [scCnt, siCnt, oiCnt, prCnt, srCnt] = await Promise.all([
              tx.stockCard.count({ where: { batchId: eb.id } }),
              tx.saleItem.count({ where: { batchId: eb.id } }),
              tx.stockOpnameItem.count({ where: { batchId: eb.id } }),
              tx.purchaseReturnItem.count({ where: { batchId: eb.id } }),
              tx.saleReturnItem.count({ where: { batchId: eb.id } }),
            ]);
            const oldQty = Number(eb.quantity);
            const hasRefs = scCnt + siCnt + oiCnt + prCnt + srCnt > 0;
            if (hasRefs) {
              await tx.productBatch.update({
                where: { id: eb.id },
                data: { quantity: 0 },
              });
              softZeroedBatches += 1;
              if (Math.abs(oldQty) > 0.0001) {
                const balanceAfter = runningTotal - oldQty;
                await tx.stockCard.create({
                  data: {
                    businessId: product.businessId,
                    productId: product.id,
                    batchId: eb.id,
                    transactionType: StockTransactionType.OPNAME,
                    transactionRef: txRef,
                    quantityIn: oldQty < 0 ? Math.abs(oldQty) : 0,
                    quantityOut: oldQty > 0 ? oldQty : 0,
                    balanceBefore: runningTotal,
                    balanceAfter,
                    unitId: basePu.unitId,
                    notes: reason || `Batch ${eb.batchNumber} dikosongkan (histori terjaga)`,
                    createdById: session.user.id,
                  },
                });
                runningTotal = balanceAfter;
              }
            } else {
              await tx.productBatch.delete({ where: { id: eb.id } });
              deletedBatches += 1;
              if (Math.abs(oldQty) > 0.0001) {
                const balanceAfter = runningTotal - oldQty;
                await tx.stockCard.create({
                  data: {
                    businessId: product.businessId,
                    productId: product.id,
                    batchId: null,
                    transactionType: StockTransactionType.OPNAME,
                    transactionRef: txRef,
                    quantityIn: oldQty < 0 ? Math.abs(oldQty) : 0,
                    quantityOut: oldQty > 0 ? oldQty : 0,
                    balanceBefore: runningTotal,
                    balanceAfter,
                    unitId: basePu.unitId,
                    notes: reason || `Hapus batch ${eb.batchNumber} dari Master Data`,
                    createdById: session.user.id,
                  },
                });
                runningTotal = balanceAfter;
              }
            }
          }

          // Update existing & create new batches
          for (const { input: b, trimmedNum, existing } of resolvedEntries) {
            const validExpDate =
              b.expiredDate !== undefined
                ? parseUtcDate(b.expiredDate)
                : existing?.expiredDate ?? null;
            const validBuyDate =
              b.purchaseDate !== undefined
                ? parseUtcDate(b.purchaseDate)
                : existing?.purchaseDate ?? null;

            if (existing) {
              const oldQty = Number(existing.quantity);
              const delta = b.quantity - oldQty;
              await tx.productBatch.update({
                where: { id: existing.id },
                data: {
                  batchNumber: trimmedNum,
                  purchaseDate: validBuyDate,
                  expiredDate: validExpDate,
                  quantity: b.quantity,
                  buyPrice: b.buyPrice,
                },
              });
              if (Math.abs(delta) > 0.0001) {
                const balanceAfter = runningTotal + delta;
                await tx.stockCard.create({
                  data: {
                    businessId: product.businessId,
                    productId: product.id,
                    batchId: existing.id,
                    transactionType: StockTransactionType.OPNAME,
                    transactionRef: txRef,
                    quantityIn: delta > 0 ? delta : 0,
                    quantityOut: delta < 0 ? Math.abs(delta) : 0,
                    balanceBefore: runningTotal,
                    balanceAfter,
                    unitId: basePu.unitId,
                    notes: reason || `Edit batch ${trimmedNum} dari Master Data`,
                    createdById: session.user.id,
                  },
                });
                runningTotal = balanceAfter;
              }
            } else {
              const createdBatch = await tx.productBatch.create({
                data: {
                  businessId: product.businessId,
                  productId: product.id,
                  productUnitId: basePu.id,
                  batchNumber: trimmedNum,
                  purchaseDate: validBuyDate,
                  expiredDate: validExpDate,
                  quantity: b.quantity,
                  buyPrice: b.buyPrice,
                },
              });
              if (Math.abs(b.quantity) > 0.0001) {
                const balanceAfter = runningTotal + b.quantity;
                await tx.stockCard.create({
                  data: {
                    businessId: product.businessId,
                    productId: product.id,
                    batchId: createdBatch.id,
                    transactionType: StockTransactionType.OPNAME,
                    transactionRef: txRef,
                    quantityIn: b.quantity > 0 ? b.quantity : 0,
                    quantityOut: b.quantity < 0 ? Math.abs(b.quantity) : 0,
                    balanceBefore: runningTotal,
                    balanceAfter,
                    unitId: basePu.unitId,
                    notes: reason || `Tambah batch ${trimmedNum} dari Master Data`,
                    createdById: session.user.id,
                  },
                });
                runningTotal = balanceAfter;
              }
            }
          }
        }
      } else if (newData.totalStock !== undefined) {
        const basePu = product.productUnits.find((pu) => pu.isBaseUnit) || product.productUnits[0];
        const currentTotal = product.productBatches.reduce((sum, b) => sum + Number(b.quantity), 0);
        const diff = newData.totalStock - currentTotal;
        if (basePu && Math.abs(diff) > 0.0001) {
          const buyRef = newData.units?.[0]?.buyPrice ?? Number(basePu.buyPrice);
          let targetBatchId: string | null = null;
          if (product.productBatches.length === 1) {
            const updatedBatch = await tx.productBatch.update({
              where: { id: product.productBatches[0].id },
              data: { quantity: newData.totalStock, buyPrice: buyRef },
            });
            targetBatchId = updatedBatch.id;
          } else if (product.productBatches.length > 1) {
            const first = product.productBatches[0];
            const updatedBatch = await tx.productBatch.update({
              where: { id: first.id },
              data: { quantity: Math.max(0, Number(first.quantity) + diff), buyPrice: buyRef },
            });
            targetBatchId = updatedBatch.id;
          } else {
            const createdBatch = await tx.productBatch.create({
              data: {
                businessId: product.businessId,
                productId: product.id,
                productUnitId: basePu.id,
                batchNumber: `ADJ-${Date.now().toString().slice(-6)}`,
                expiredDate: null,
                quantity: newData.totalStock,
                buyPrice: buyRef,
              },
            });
            targetBatchId = createdBatch.id;
          }

          await tx.stockCard.create({
            data: {
              businessId: product.businessId,
              productId: product.id,
              batchId: targetBatchId,
              transactionType: StockTransactionType.OPNAME,
              transactionRef: `EDIT-${Date.now().toString().slice(-6)}`,
              quantityIn: diff > 0 ? diff : 0,
              quantityOut: diff < 0 ? Math.abs(diff) : 0,
              balanceBefore: currentTotal,
              balanceAfter: newData.totalStock,
              unitId: basePu.unitId,
              notes: reason || "Edit stok dari Master Data",
              createdById: session.user.id,
            },
          });
        }
      }
    }, { maxWait: 10000, timeout: 15000 });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: product.businessId ?? undefined,
      businessName: product.business?.name,
      businessSlug: slug,
      module: "PRODUCT",
      action: "UPDATE",
      entityId: product.id,
      entityName: newData.name || product.name,
      oldData,
      newData: newData as Record<string, unknown>,
      description: `Perubahan data produk "${newData.name || product.name}"${reason ? ` — ${reason}` : ""}`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Perubahan data obat "${newData.name || product.name}" berhasil disimpan ke database!`,
      meta: {
        deletedBatches,
        softZeroedBatches,
      },
    });
  } catch (error: any) {
    console.error("[API Products PUT Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui data produk." },
      { status: 500 }
    );
  }
}
