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
import { getSessionFromRequest, canAccessBusiness, hasPermission } from "@/lib/auth";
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
  id: z.string().optional(),
  batchNumber: z.string().trim().min(1).max(80),
  expiredDate: z.string().trim().min(1).max(40),
  quantity: z.number().nonnegative().max(10000000).default(0),
  buyPrice: z.number().nonnegative().max(1000000000).default(0),
});

const createProductSchema = z.object({
  businessId: z.string().max(100).optional(),
  businessSlug: z.string().max(100).optional(),
  name: z.string().trim().min(1, "Nama produk wajib diisi").max(200),
  genericName: z.string().trim().max(200).optional(),
  category: z.string().trim().max(120).optional(),
  barcode: z.string().trim().max(80).optional(),
  baseUnit: z.string().trim().max(60).optional(),
  buyPrice: z.number().nonnegative().max(1000000000).default(0),
  sellPrice: z.number().nonnegative().max(1000000000).default(0),
  initialStock: z.number().nonnegative().max(10000000).default(0),
  batchNumber: z.string().trim().max(80).optional(),
  expiredDate: z.string().trim().max(40).optional(),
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
    const isOwner = session.user.platformRole === "OWNER";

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
          expiredDate: string;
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
            'expiredDate', to_char(b."expiredDate" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'quantity', b.quantity::float8,
            'buyPrice', b."buyPrice"::float8
          ) ORDER BY b."expiredDate" ASC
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
          expiredDate: b.expiredDate,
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
    const isOwner = session.user.platformRole === "OWNER";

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

      if (body.initialStock > 0 && baseProductUnitId) {
        const batchNumber = body.batchNumber || `BCH-${Date.now().toString().slice(-6)}`;
        const expDate = body.expiredDate ? new Date(body.expiredDate) : new Date("2027-12-31");
        const batch = await tx.productBatch.create({
          data: {
            businessId: business.id,
            productId: product.id,
            productUnitId: baseProductUnitId,
            batchNumber,
            expiredDate: isNaN(expDate.getTime()) ? new Date("2027-12-31") : expDate,
            quantity: body.initialStock,
            buyPrice: body.buyPrice,
          },
        });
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
    const isOwner = session.user.platformRole === "OWNER";

    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        business: true,
        productUnits: { include: { unit: true } },
        productBatches: { orderBy: { expiredDate: "asc" } },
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

    await prisma.$transaction(async (tx) => {
      const updateProductData: Record<string, any> = {};
      if (newData.name) updateProductData.name = newData.name;
      if (newData.genericName !== undefined) updateProductData.genericName = newData.genericName;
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
            // Keep base batch buyPrice synced with updated HPP for single-batch stock valuation accuracy
            if (Math.abs(oldBuy - u.buyPrice) > 0.01 && existingPu.isBaseUnit && product.productBatches.length > 0) {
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

      if (newData.batches && newData.batches.length > 0) {
        const basePu = product.productUnits.find((pu) => pu.isBaseUnit) || product.productUnits[0];
        if (basePu) {
          for (const b of newData.batches) {
            const expDate = new Date(b.expiredDate);
            const validDate = isNaN(expDate.getTime()) ? new Date("2027-12-31") : expDate;
            await tx.productBatch.upsert({
              where: { productId_batchNumber: { productId: product.id, batchNumber: b.batchNumber } },
              update: {
                quantity: b.quantity,
                expiredDate: validDate,
                buyPrice: b.buyPrice,
              },
              create: {
                businessId: product.businessId,
                productId: product.id,
                productUnitId: basePu.id,
                batchNumber: b.batchNumber,
                expiredDate: validDate,
                quantity: b.quantity,
                buyPrice: b.buyPrice,
              },
            });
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
                expiredDate: new Date("2027-12-31"),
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
    });
  } catch (error: any) {
    console.error("[API Products PUT Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui data produk." },
      { status: 500 }
    );
  }
}
