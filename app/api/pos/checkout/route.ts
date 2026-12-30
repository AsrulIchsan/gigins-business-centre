/**
 * API /api/pos/checkout
 * Authenticated POS Checkout backed by Neon Postgres (Prisma transaction).
 * Handles Sale, SaleItem, SalePayment, FIFO ProductBatch deduction, StockCard, and automated JournalEntry.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  StockTransactionType,
  SaleType,
  SalePaymentMethod,
  SaleStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, canAccessBusiness, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { allocateStockFIFO, executeFIFODeduction } from "@/lib/fifo";
import { createSaleJournal } from "@/lib/accounting";
import { logActivity } from "@/lib/logger";
import { notifyOwnerNewTransaction } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const cartItemSchema = z.object({
  productId: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(250),
  unitName: z.string().trim().min(1).max(80).default("Pcs"),
  conversionFactor: z.number().positive().max(10000).optional(),
  qty: z.number().positive().max(100000),
  sellPrice: z.number().nonnegative().max(1000000000),
  buyPrice: z.number().nonnegative().max(1000000000).optional(),
  selectedBatchNumber: z.string().max(100).optional(),
  isCompounding: z.boolean().optional(),
});

const checkoutSchema = z.object({
  saleNumber: z.string().trim().max(80).optional(),
  businessId: z.string().trim().max(120).optional(),
  businessSlug: z.string().trim().max(120).optional(),
  saleType: z.enum(["GENERAL", "PRESCRIPTION", "COMPOUNDING"]).default("GENERAL"),
  prescriptionNumber: z.string().max(100).optional(),
  items: z.array(cartItemSchema).min(1, "Keranjang kasir tidak boleh kosong").max(200),
  customer: z
    .object({
      id: z.string().optional(),
      name: z.string().max(200),
      phone: z.string().max(50).optional(),
      tier: z.string().max(30).optional(),
      memberCode: z.string().max(60).optional(),
    })
    .nullable()
    .optional(),
  doctor: z
    .object({
      id: z.string().optional(),
      name: z.string().max(200),
      clinic: z.string().max(200).optional(),
      sip: z.string().max(100).optional(),
    })
    .nullable()
    .optional(),
  compoundingFee: z.number().nonnegative().max(100000000).default(0),
  embalaseFee: z.number().nonnegative().max(100000000).default(0),
  discountAmount: z.number().nonnegative().max(100000000).default(0),
  paymentMethod: z.string().trim().max(40).default("CASH"),
  paymentNote: z.string().max(300).optional(),
  cashGiven: z.number().nonnegative().max(1000000000).optional(),
  roundingAmount: z.number().min(-10000).max(10000).default(0),
  change: z.number().nonnegative().max(1000000000).default(0),
  businessName: z.string().max(200).optional(),
});

const editCheckoutSchema = checkoutSchema.extend({
  editSaleId: z.string().trim().min(1, "ID invoice yang diedit wajib diisi").max(120),
});

function mapSalePaymentMethod(raw: string): SalePaymentMethod {
  const upper = raw.toUpperCase();
  if (upper === "CASH" || upper === "TUNAI") return SalePaymentMethod.CASH;
  if (upper === "QRIS") return SalePaymentMethod.QRIS;
  if (upper === "CREDIT" || upper === "HUTANG") return SalePaymentMethod.CREDIT;
  if (upper === "CREDIT_CARD" || upper === "TF" || upper === "TRANSFER") return SalePaymentMethod.CREDIT_CARD;
  return SalePaymentMethod.DEBIT_CARD;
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

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;
    const allowedBizIds = session.businessAccesses.map((a) => a.businessId);

    const sales = await prisma.sale.findMany({
      where: isOwner ? {} : { businessId: { in: allowedBizIds } },
      include: {
        customer: true,
        doctor: true,
        createdBy: { select: { id: true, name: true } },
        items: {
          include: {
            product: { select: { name: true } },
            productUnit: { include: { unit: { select: { name: true } } } },
            batch: { select: { batchNumber: true } },
          },
        },
        payments: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    const mapped = sales.map((s) => ({
      id: s.id,
      saleNumber: s.saleNumber,
      date: s.createdAt.toISOString(),
      saleType: s.saleType,
      items: s.items.map((it) => ({
        productId: it.productId,
        name: it.product?.name || "Obat",
        unitName: it.productUnit?.unit?.name || "Pcs",
        qty: Number(it.quantity),
        sellPrice: Number(it.sellPrice),
        subtotal: Number(it.subtotal),
        batchNumber: it.batch?.batchNumber || undefined,
      })),
      subtotal: Number(s.subtotal),
      totalAmount: Number(s.totalAmount),
      paymentMethod: s.payments[0]?.paymentMethod || "CASH",
      cashier: s.createdBy?.name || "Kasir",
      status: s.status,
    }));

    return NextResponse.json({ success: true, sales: mapped });
  } catch (error: any) {
    console.error("[POS Checkout GET Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar transaksi." },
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
    const parsed = checkoutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data checkout tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    // Resolve business
    const business =
      (body.businessId
        ? await prisma.business.findUnique({ where: { id: body.businessId } })
        : null) ||
      (body.businessSlug
        ? await prisma.business.findUnique({ where: { slug: body.businessSlug } })
        : null) ||
      (await prisma.business.findUnique({ where: { slug: "apotik-tamansari" } })) ||
      (await prisma.business.findFirst());

    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan di database." },
        { status: 400 }
      );
    }

    if (!isOwner && !canAccessBusiness(session, business.slug)) {
      return NextResponse.json(
        { success: false, message: "Anda tidak memiliki akses ke unit bisnis ini." },
        { status: 403 }
      );
    }

    const salePrefix =
      business.type === "PHARMACY" ? "TS" : business.type === "RETAIL_PLASTIC" ? "PL" : "ML";
    const saleNumber =
      body.saleNumber ||
      `SL-${salePrefix}-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`;

    const paymentMethodEnum = mapSalePaymentMethod(body.paymentMethod);
    const isCredit = paymentMethodEnum === SalePaymentMethod.CREDIT;
    const defaultNote =
      body.paymentNote ||
      (paymentMethodEnum === SalePaymentMethod.CASH
        ? "Tunai (Cash)"
        : paymentMethodEnum === SalePaymentMethod.QRIS
        ? "QRIS Dinamis"
        : body.paymentMethod === "TF"
        ? "Transfer Bank"
        : body.paymentMethod);

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    const dbResult = await prisma.$transaction(async (tx) => {
      // 1. Find or create an active Shift for this business + cashier
      let shift = await tx.shift.findFirst({
        where: {
          businessId: business.id,
          userId: session.user.id,
          status: "OPEN",
        },
        orderBy: { openedAt: "desc" },
      });

      if (!shift) {
        shift = await tx.shift.create({
          data: {
            businessId: business.id,
            shiftNumber: `SFT-${Date.now().toString().slice(-8)}`,
            userId: session.user.id,
            openingCash: 0,
            status: "OPEN",
          },
        });
      }

      // 2. Optional Customer & Doctor lookup (only if valid FK exists)
      let customerId: string | null = null;
      if (body.customer?.id) {
        const c = await tx.customer.findUnique({ where: { id: body.customer.id }, select: { id: true } });
        if (c) customerId = c.id;
      }

      let doctorId: string | null = null;
      if (body.doctor?.id) {
        const d = await tx.doctor.findUnique({ where: { id: body.doctor.id }, select: { id: true } });
        if (d) doctorId = d.id;
      }

      // 3. Ensure default category exists (only needed if a cart item is missing in DB)
      let fallbackCategory = await tx.productCategory.findFirst({
        where: { businessId: business.id },
      });
      if (!fallbackCategory) {
        fallbackCategory = await tx.productCategory.create({
          data: { businessId: business.id, name: "Umum" },
        });
      }

      let subtotal = 0;
      let totalCOGS = 0;
      const preparedItems: Array<{
        productId: string;
        productName: string;
        productUnitId: string;
        unitName: string;
        batchId: string | null;
        batchNumber: string | undefined;
        qty: number;
        sellPrice: number;
        costPrice: number;
        subtotal: number;
        isCompounding: boolean;
      }> = [];

      // 4. Process each item: resolve product/unit & deduct FIFO stock
      for (const item of body.items) {
        // Resolve product by id or name
        let product = await tx.product.findUnique({
          where: { id: item.productId },
          include: {
            productUnits: { include: { unit: true } },
          },
        });

        if (!product) {
          product = await tx.product.findFirst({
            where: { name: item.name, businessId: business.id },
            include: {
              productUnits: { include: { unit: true } },
            },
          });
        }

        // Ensure Unit exists
        const unitNameClean = item.unitName || "Pcs";
        const unit = await tx.unit.upsert({
          where: { name: unitNameClean },
          update: {},
          create: { name: unitNameClean, businessId: business.id },
        });

        // If product isn't seeded in DB yet (e.g. legacy local item), skip auto-failure and create it cleanly
        if (!product) {
          product = await tx.product.create({
            data: {
              businessId: business.id,
              name: item.name,
              genericName: item.name,
              categoryId: fallbackCategory.id,
              isActive: true,
              productUnits: {
                create: {
                  unitId: unit.id,
                  conversionFactor: item.conversionFactor || 1,
                  isBaseUnit: (item.conversionFactor || 1) === 1,
                  buyPrice: Math.round(item.sellPrice * 0.75),
                  sellPrice: item.sellPrice,
                },
              },
            },
            include: {
              productUnits: { include: { unit: true } },
            },
          });
        }

        // Resolve ProductUnit
        let productUnit = product.productUnits.find(
          (pu) => pu.unit.name.toLowerCase() === unitNameClean.toLowerCase()
        );
        if (!productUnit) {
          const baseUnit = product.productUnits.find((pu) => pu.isBaseUnit) || product.productUnits[0];
          const conv = item.conversionFactor || (unitNameClean.toLowerCase().includes("box") ? 100 : unitNameClean.toLowerCase().includes("strip") ? 10 : 1);
          const derivedSell = baseUnit ? Number(baseUnit.sellPrice) * conv : item.sellPrice;
          const derivedBuy = baseUnit ? Number(baseUnit.buyPrice) * conv : Math.round(item.sellPrice * 0.75);
          productUnit = await tx.productUnit.create({
            data: {
              productId: product.id,
              unitId: unit.id,
              conversionFactor: conv,
              isBaseUnit: conv === 1 && product.productUnits.length === 0,
              buyPrice: derivedBuy,
              sellPrice: item.sellPrice > 0 ? item.sellPrice : derivedSell,
            },
            include: { unit: true },
          });
        }

        // Compute authoritative price (from DB ProductUnit when > 0, else validated item price)
        const authoritativeSellPrice =
          Number(productUnit.sellPrice) > 0 ? Number(productUnit.sellPrice) : item.sellPrice;
        const itemSubtotal = item.qty * authoritativeSellPrice;
        subtotal += itemSubtotal;

        const baseQtyNeeded = item.qty * (Number(productUnit.conversionFactor) || 1);
        const fifo = await allocateStockFIFO(tx, product.id, baseQtyNeeded);

        let batchId: string | null = null;
        let batchNumber = item.selectedBatchNumber;
        let unitCost = Number(productUnit.buyPrice) || authoritativeSellPrice * 0.75;

        if (fifo.success && fifo.allocations.length > 0) {
          await executeFIFODeduction(
            tx,
            product.id,
            fifo.allocations,
            StockTransactionType.SALE,
            saleNumber,
            productUnit.unitId,
            session.user.id,
            `POS Sale ${saleNumber}`
          );
          batchId = fifo.allocations[0].batchId;
          batchNumber = fifo.allocations[0].batchNumber;
          unitCost = fifo.totalCostPrice / item.qty;
          totalCOGS += fifo.totalCostPrice;
        } else {
          // Product may have zero DB batches yet; record COGS estimate without breaking cashier flow
          totalCOGS += item.qty * unitCost;
        }

        preparedItems.push({
          productId: product.id,
          productName: product.name,
          productUnitId: productUnit.id,
          unitName: productUnit.unit.name,
          batchId,
          batchNumber,
          qty: item.qty,
          sellPrice: authoritativeSellPrice,
          costPrice: unitCost,
          subtotal: itemSubtotal,
          isCompounding: !!item.isCompounding,
        });
      }

      const totalFees = body.compoundingFee + body.embalaseFee;
      const finalTotal = Math.max(
        0,
        subtotal + totalFees - body.discountAmount + (body.roundingAmount || 0)
      );

      // 5. Create Sale record
      const sale = await tx.sale.create({
        data: {
          businessId: business.id,
          saleNumber,
          saleType: body.saleType as SaleType,
          shiftId: shift.id,
          customerId,
          doctorId,
          prescriptionNumber: body.prescriptionNumber || null,
          compoundingFee: body.compoundingFee,
          embalaseFee: body.embalaseFee,
          subtotal,
          discountAmount: body.discountAmount,
          taxAmount: 0,
          totalAmount: finalTotal,
          status: SaleStatus.COMPLETED,
          notes: JSON.stringify({
            paymentLabel: body.paymentMethod,
            paymentNote: defaultNote,
            cashGiven: body.cashGiven ?? finalTotal,
            roundingAmount: body.roundingAmount || 0,
            change: body.change || 0,
          }),
          createdById: session.user.id,
          items: {
            create: preparedItems.map((it) => ({
              productId: it.productId,
              batchId: it.batchId,
              productUnitId: it.productUnitId,
              quantity: it.qty,
              sellPrice: it.sellPrice,
              costPrice: it.costPrice,
              subtotal: it.subtotal,
              isCompoundingComponent: it.isCompounding,
            })),
          },
          payments: {
            create: {
              paymentMethod: paymentMethodEnum,
              amount: finalTotal,
              referenceNumber: defaultNote,
            },
          },
        },
      });

      // 6. Automated balanced accounting journal
      await createSaleJournal(tx, {
        saleId: sale.id,
        saleNumber,
        totalAmount: finalTotal,
        subtotal: Math.max(0, subtotal - body.discountAmount + (body.roundingAmount || 0)),
        compoundingFee: body.compoundingFee,
        embalaseFee: body.embalaseFee,
        totalCOGS,
        paymentMethod: body.paymentMethod,
        isCredit,
        userId: session.user.id,
      }).catch((jErr: any) => {
        console.warn("[POS Checkout] Journal creation skipped:", jErr?.message || jErr);
      });

      return {
        sale,
        preparedItems,
        subtotal,
        totalCOGS,
        finalTotal,
      };
    }, { maxWait: 10000, timeout: 15000 });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      module: "POS",
      action: "CREATE",
      entityId: dbResult.sale.id,
      entityName: saleNumber,
      newData: {
        saleNumber,
        totalAmount: dbResult.finalTotal,
        paymentMethod: body.paymentMethod,
        paymentNote: defaultNote,
        itemCount: dbResult.preparedItems.length,
      },
      description: `Transaksi POS baru: ${saleNumber} — Total Rp ${dbResult.finalTotal.toLocaleString("id-ID")} (${body.paymentMethod})`,
      ipAddress,
    }).catch(() => {});

    // Auto-notify Owner via WhatsApp (non-blocking, text-only; skipped if disabled/manual)
    notifyOwnerNewTransaction({
      businessId: business.id,
      businessSlug: business.slug,
      businessName: business.name,
      source: "POS",
      orderNumber: saleNumber,
      customerName: body.customer?.name || undefined,
      paymentMethod: body.paymentMethod,
      itemCount: dbResult.preparedItems.length,
      totalAmount: dbResult.finalTotal,
      cashierName: session.user.name,
      items: dbResult.preparedItems.map((it) => ({
        name: it.productName,
        qty: it.qty,
        unitName: it.unitName,
        subtotal: it.subtotal,
      })),
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: "Transaksi kasir POS berhasil disimpan ke database Neon Postgres!",
      data: {
        id: dbResult.sale.id,
        saleNumber,
        saleType: body.saleType,
        subtotal: dbResult.subtotal,
        compoundingFee: body.compoundingFee,
        embalaseFee: body.embalaseFee,
        discountAmount: body.discountAmount,
        totalAmount: dbResult.finalTotal,
        totalCOGS: dbResult.totalCOGS,
        paymentMethod: body.paymentMethod,
        paymentNote: defaultNote,
        cashGiven: body.cashGiven ?? dbResult.finalTotal,
        roundingAmount: body.roundingAmount || 0,
        change: body.change || 0,
        items: dbResult.preparedItems,
        journalGenerated: `JV-SL-${saleNumber}`,
        createdAt: dbResult.sale.createdAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error("Error processing POS checkout:", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memproses transaksi kasir ke database." },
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
    const parsed = editCheckoutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data perubahan invoice tidak valid." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const existingSale = await prisma.sale.findUnique({
      where: { id: body.editSaleId },
      include: {
        business: true,
        items: { select: { id: true } },
      },
    });

    if (!existingSale) {
      return NextResponse.json(
        { success: false, message: "Invoice yang akan diedit tidak ditemukan di database." },
        { status: 404 }
      );
    }

    const bizSlug = existingSale.business?.slug || body.businessSlug || "apotik-tamansari";
    if (!isOwner && !canAccessBusiness(session, bizSlug)) {
      return NextResponse.json(
        { success: false, message: "Anda tidak memiliki akses untuk mengedit invoice bisnis ini." },
        { status: 403 }
      );
    }

    const business =
      existingSale.business ||
      (await prisma.business.findUnique({ where: { slug: bizSlug } }));
    if (!business) {
      return NextResponse.json(
        { success: false, message: "Unit bisnis tidak ditemukan." },
        { status: 400 }
      );
    }

    const saleNumber = existingSale.saleNumber;
    const paymentMethodEnum = mapSalePaymentMethod(body.paymentMethod);
    const isCredit = paymentMethodEnum === SalePaymentMethod.CREDIT;
    const defaultNote =
      body.paymentNote ||
      (paymentMethodEnum === SalePaymentMethod.CASH
        ? "Tunai (Cash)"
        : paymentMethodEnum === SalePaymentMethod.QRIS
        ? "QRIS Dinamis"
        : body.paymentMethod === "TF"
        ? "Transfer Bank"
        : body.paymentMethod);

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";

    const dbResult = await prisma.$transaction(
      async (tx) => {
        // 1. Restore FIFO stock from old StockCard SALE rows & remove them
        const oldStockCards = await tx.stockCard.findMany({
          where: {
            transactionRef: saleNumber,
            transactionType: StockTransactionType.SALE,
          },
          select: { id: true, batchId: true, quantityOut: true },
        });
        for (const sc of oldStockCards) {
          const qtyOut = Number(sc.quantityOut || 0);
          if (sc.batchId && qtyOut > 0) {
            await tx.productBatch.updateMany({
              where: { id: sc.batchId },
              data: { quantity: { increment: qtyOut } },
            });
          }
        }
        if (oldStockCards.length > 0) {
          await tx.stockCard.deleteMany({
            where: { id: { in: oldStockCards.map((sc) => sc.id) } },
          });
        }

        // 2. Remove old journals, payments, and items for this invoice
        const oldJournals = await tx.journalEntry.findMany({
          where: { reference: saleNumber },
          select: { id: true },
        });
        if (oldJournals.length > 0) {
          const jIds = oldJournals.map((j) => j.id);
          await tx.journalLine.deleteMany({ where: { journalId: { in: jIds } } });
          await tx.journalEntry.deleteMany({ where: { id: { in: jIds } } });
        }
        await tx.salePayment.deleteMany({ where: { saleId: existingSale.id } });
        await tx.saleItem.deleteMany({ where: { saleId: existingSale.id } });

        // 3. Optional Customer & Doctor lookup
        let customerId: string | null = null;
        if (body.customer?.id) {
          const c = await tx.customer.findUnique({ where: { id: body.customer.id }, select: { id: true } });
          if (c) customerId = c.id;
        }
        let doctorId: string | null = null;
        if (body.doctor?.id) {
          const d = await tx.doctor.findUnique({ where: { id: body.doctor.id }, select: { id: true } });
          if (d) doctorId = d.id;
        }

        let fallbackCategory = await tx.productCategory.findFirst({
          where: { businessId: business.id },
        });
        if (!fallbackCategory) {
          fallbackCategory = await tx.productCategory.create({
            data: { businessId: business.id, name: "Umum" },
          });
        }

        // 4. Re-deduct FIFO stock & rebuild items
        let subtotal = 0;
        let totalCOGS = 0;
        const preparedItems: Array<{
          productId: string;
          productName: string;
          productUnitId: string;
          unitName: string;
          batchId: string | null;
          batchNumber: string | undefined;
          qty: number;
          sellPrice: number;
          costPrice: number;
          subtotal: number;
          isCompounding: boolean;
        }> = [];

        for (const item of body.items) {
          let product = await tx.product.findUnique({
            where: { id: item.productId },
            include: { productUnits: { include: { unit: true } } },
          });
          if (!product) {
            product = await tx.product.findFirst({
              where: { name: item.name, businessId: business.id },
              include: { productUnits: { include: { unit: true } } },
            });
          }

          const unitNameClean = item.unitName || "Pcs";
          const unit = await tx.unit.upsert({
            where: { name: unitNameClean },
            update: {},
            create: { name: unitNameClean, businessId: business.id },
          });

          if (!product) {
            product = await tx.product.create({
              data: {
                businessId: business.id,
                name: item.name,
                genericName: item.name,
                categoryId: fallbackCategory.id,
                isActive: true,
                productUnits: {
                  create: {
                    unitId: unit.id,
                    conversionFactor: item.conversionFactor || 1,
                    isBaseUnit: (item.conversionFactor || 1) === 1,
                    buyPrice: Math.round(item.sellPrice * 0.75),
                    sellPrice: item.sellPrice,
                  },
                },
              },
              include: { productUnits: { include: { unit: true } } },
            });
          }

          let productUnit = product.productUnits.find(
            (pu) => pu.unit.name.toLowerCase() === unitNameClean.toLowerCase()
          );
          if (!productUnit) {
            const baseUnit = product.productUnits.find((pu) => pu.isBaseUnit) || product.productUnits[0];
            const conv =
              item.conversionFactor ||
              (unitNameClean.toLowerCase().includes("box")
                ? 100
                : unitNameClean.toLowerCase().includes("strip")
                ? 10
                : 1);
            const derivedSell = baseUnit ? Number(baseUnit.sellPrice) * conv : item.sellPrice;
            const derivedBuy = baseUnit ? Number(baseUnit.buyPrice) * conv : Math.round(item.sellPrice * 0.75);
            productUnit = await tx.productUnit.create({
              data: {
                productId: product.id,
                unitId: unit.id,
                conversionFactor: conv,
                isBaseUnit: conv === 1 && product.productUnits.length === 0,
                buyPrice: derivedBuy,
                sellPrice: item.sellPrice > 0 ? item.sellPrice : derivedSell,
              },
              include: { unit: true },
            });
          }

          const authoritativeSellPrice =
            item.sellPrice > 0 ? item.sellPrice : Number(productUnit.sellPrice);
          const itemSubtotal = item.qty * authoritativeSellPrice;
          subtotal += itemSubtotal;

          const baseQtyNeeded = item.qty * (Number(productUnit.conversionFactor) || 1);
          const fifo = await allocateStockFIFO(tx, product.id, baseQtyNeeded);

          let batchId: string | null = null;
          let batchNumber = item.selectedBatchNumber;
          let unitCost = Number(productUnit.buyPrice) || authoritativeSellPrice * 0.75;

          if (fifo.success && fifo.allocations.length > 0) {
            await executeFIFODeduction(
              tx,
              product.id,
              fifo.allocations,
              StockTransactionType.SALE,
              saleNumber,
              productUnit.unitId,
              session.user.id,
              `POS Sale Edit ${saleNumber}`
            );
            batchId = fifo.allocations[0].batchId;
            batchNumber = fifo.allocations[0].batchNumber;
            unitCost = fifo.totalCostPrice / item.qty;
            totalCOGS += fifo.totalCostPrice;
          } else {
            totalCOGS += item.qty * unitCost;
          }

          preparedItems.push({
            productId: product.id,
            productName: product.name,
            productUnitId: productUnit.id,
            unitName: productUnit.unit.name,
            batchId,
            batchNumber,
            qty: item.qty,
            sellPrice: authoritativeSellPrice,
            costPrice: unitCost,
            subtotal: itemSubtotal,
            isCompounding: !!item.isCompounding,
          });
        }

        const totalFees = body.compoundingFee + body.embalaseFee;
        const finalTotal = Math.max(
          0,
          subtotal + totalFees - body.discountAmount + (body.roundingAmount || 0)
        );

        // 5. Update Sale record (keep same id & saleNumber!)
        const updatedSale = await tx.sale.update({
          where: { id: existingSale.id },
          data: {
            saleType: body.saleType as SaleType,
            customerId,
            doctorId,
            prescriptionNumber: body.prescriptionNumber || null,
            compoundingFee: body.compoundingFee,
            embalaseFee: body.embalaseFee,
            subtotal,
            discountAmount: body.discountAmount,
            totalAmount: finalTotal,
            status: SaleStatus.COMPLETED,
            notes: JSON.stringify({
              paymentLabel: body.paymentMethod,
              paymentNote: defaultNote,
              cashGiven: body.cashGiven ?? finalTotal,
              roundingAmount: body.roundingAmount || 0,
              change: body.change || 0,
              editedBy: session.user.name,
              editedAt: new Date().toISOString(),
            }),
            items: {
              create: preparedItems.map((it) => ({
                productId: it.productId,
                batchId: it.batchId,
                productUnitId: it.productUnitId,
                quantity: it.qty,
                sellPrice: it.sellPrice,
                costPrice: it.costPrice,
                subtotal: it.subtotal,
                isCompoundingComponent: it.isCompounding,
              })),
            },
            payments: {
              create: {
                paymentMethod: paymentMethodEnum,
                amount: finalTotal,
                referenceNumber: defaultNote,
              },
            },
          },
        });

        // 6. Recreate balanced accounting journal
        await createSaleJournal(tx, {
          saleId: updatedSale.id,
          saleNumber,
          totalAmount: finalTotal,
          subtotal: Math.max(0, subtotal - body.discountAmount + (body.roundingAmount || 0)),
          compoundingFee: body.compoundingFee,
          embalaseFee: body.embalaseFee,
          totalCOGS,
          paymentMethod: body.paymentMethod,
          isCredit,
          userId: session.user.id,
        }).catch((jErr: any) => {
          console.warn("[POS Checkout PUT] Journal creation skipped:", jErr?.message || jErr);
        });

        return {
          sale: updatedSale,
          preparedItems,
          subtotal,
          totalCOGS,
          finalTotal,
        };
      },
      { maxWait: 10000, timeout: 15000 }
    );

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      module: "POS",
      action: "UPDATE",
      entityId: existingSale.id,
      entityName: saleNumber,
      oldData: {
        totalAmount: Number(existingSale.totalAmount),
        itemCount: existingSale.items.length,
      },
      newData: {
        totalAmount: dbResult.finalTotal,
        itemCount: dbResult.preparedItems.length,
        paymentMethod: body.paymentMethod,
      },
      description: `Invoice POS "${saleNumber}" diedit (Rp ${Number(existingSale.totalAmount).toLocaleString("id-ID")} → Rp ${dbResult.finalTotal.toLocaleString("id-ID")}) oleh ${session.user.platformRole} (${session.user.name})`,
      ipAddress,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: `Invoice ${saleNumber} berhasil diperbarui!`,
      data: {
        id: dbResult.sale.id,
        saleNumber,
        saleType: body.saleType,
        subtotal: dbResult.subtotal,
        compoundingFee: body.compoundingFee,
        embalaseFee: body.embalaseFee,
        discountAmount: body.discountAmount,
        totalAmount: dbResult.finalTotal,
        totalCOGS: dbResult.totalCOGS,
        paymentMethod: body.paymentMethod,
        paymentNote: defaultNote,
        cashGiven: body.cashGiven ?? dbResult.finalTotal,
        roundingAmount: body.roundingAmount || 0,
        change: body.change || 0,
        items: dbResult.preparedItems,
        createdAt: dbResult.sale.createdAt.toISOString(),
        updatedAt: dbResult.sale.updatedAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error("Error updating POS sale:", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui invoice transaksi." },
      { status: 500 }
    );
  }
}
