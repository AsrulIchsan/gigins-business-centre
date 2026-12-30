/**
 * API /api/store/settings
 * Persists Webstore settings in Neon Postgres (Prisma AppSetting).
 * GET: Public (used by storefront).
 * POST: Strictly OWNER or MANAGER authenticated only!
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionFromRequest, isOwnerOrDevRole } from "@/lib/auth";
import { checkSubscriptionBlock } from "@/lib/subscription";
import { DEFAULT_WEBSTORE_SETTINGS, WebstoreSettings } from "@/lib/store-settings";
import { logActivity } from "@/lib/logger";

export const dynamic = "force-dynamic";

const SETTING_KEY = "webstore_settings";

const settingsSchema = z.object({
  storeName: z.string().trim().min(1).max(150).optional(),
  storeDescription: z.string().max(500).optional(),
  whatsappNumber: z.string().max(30).optional(),
  whatsappGreeting: z.string().max(500).optional(),
  operatingHours: z.string().max(100).optional(),
  pharmacyAddress: z.string().max(400).optional(),
  sipaNumber: z.string().max(120).optional(),
  isStoreOpen: z.boolean().optional(),
  shipping: z
    .object({
      instantRate: z.number().nonnegative().max(1000000).optional(),
      instantLabel: z.string().max(120).optional(),
      instantEnabled: z.boolean().optional(),
      regularRate: z.number().nonnegative().max(1000000).optional(),
      regularLabel: z.string().max(120).optional(),
      regularEnabled: z.boolean().optional(),
      pickupEnabled: z.boolean().optional(),
      pickupLabel: z.string().max(120).optional(),
      freeShippingThreshold: z.number().nonnegative().max(100000000).optional(),
    })
    .optional(),
  payment: z
    .object({
      qrisEnabled: z.boolean().optional(),
      qrisImageUrl: z.string().max(2_000_000).optional(),
      qrisNmid: z.string().max(100).optional(),
      bankTransferEnabled: z.boolean().optional(),
      bankName: z.string().max(100).optional(),
      bankAccountNumber: z.string().max(60).optional(),
      bankAccountName: z.string().max(150).optional(),
      codEnabled: z.boolean().optional(),
      codMaxAmount: z.number().nonnegative().max(100000000).optional(),
    })
    .optional(),
  banner: z
    .object({
      enabled: z.boolean().optional(),
      text: z.string().max(400).optional(),
    })
    .optional(),
});

function mergeSettings(base: WebstoreSettings, patch: any): WebstoreSettings {
  return {
    ...base,
    ...patch,
    shipping: { ...base.shipping, ...(patch?.shipping || {}) },
    payment: { ...base.payment, ...(patch?.payment || {}) },
    banner: { ...base.banner, ...(patch?.banner || {}) },
  };
}

export async function GET() {
  try {
    const record = await prisma.appSetting.findUnique({
      where: { key: SETTING_KEY },
    });
    const saved = record?.value ? JSON.parse(record.value) : {};
    return NextResponse.json({
      success: true,
      settings: mergeSettings(DEFAULT_WEBSTORE_SETTINGS, saved),
    });
  } catch (err: any) {
    console.error("[Store Settings GET Error]", err?.message || err);
    return NextResponse.json({
      success: true,
      settings: DEFAULT_WEBSTORE_SETTINGS,
    });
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

    const isOwner = isOwnerOrDevRole(session.user.platformRole);
    const isApotikManager = session.businessAccesses.some(
      (a) => a.businessSlug === "apotik-tamansari" && (a.role === "OWNER" || a.role === "MANAGER")
    );
    if (!isOwner && !isApotikManager) {
      return NextResponse.json(
        { success: false, message: "Akses ditolak: hanya Owner atau Manajer Apotik yang dapat mengubah pengaturan webstore." },
        { status: 403 }
      );
    }
    const subBlocked = await checkSubscriptionBlock(session);
    if (subBlocked) return subBlocked;

    const rawBody = await request.json().catch(() => null);
    const parsed = settingsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Data pengaturan tidak valid." },
        { status: 400 }
      );
    }

    const existing = await prisma.appSetting.findUnique({ where: { key: SETTING_KEY } });
    const current = existing?.value
      ? mergeSettings(DEFAULT_WEBSTORE_SETTINGS, JSON.parse(existing.value))
      : DEFAULT_WEBSTORE_SETTINGS;
    const nextSettings = mergeSettings(current, parsed.data);

    const pharmacy = await prisma.business.findFirst({ where: { type: "PHARMACY" } });

    await prisma.appSetting.upsert({
      where: { key: SETTING_KEY },
      update: {
        value: JSON.stringify(nextSettings),
        updatedById: session.user.id,
        businessId: pharmacy?.id ?? null,
      },
      create: {
        key: SETTING_KEY,
        value: JSON.stringify(nextSettings),
        description: "Konfigurasi Webstore Apotik Tamansari",
        updatedById: session.user.id,
        businessId: pharmacy?.id ?? null,
      },
    });

    await logActivity({
      userId: session.user.id,
      userName: session.user.name,
      userRole: session.user.platformRole,
      businessId: pharmacy?.id,
      businessSlug: pharmacy?.slug || "apotik-tamansari",
      module: "SETTING",
      action: "UPDATE",
      entityId: SETTING_KEY,
      entityName: "Pengaturan Webstore",
      description: `Pengaturan Webstore diperbarui oleh ${session.user.name}.`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: "Pengaturan Webstore Apotik Tamansari berhasil disimpan permanen ke database!",
      settings: nextSettings,
    });
  } catch (error: any) {
    console.error("[Store Settings POST Error]", error?.message || error);
    return NextResponse.json(
      { success: false, message: "Gagal memperbarui pengaturan webstore." },
      { status: 500 }
    );
  }
}
