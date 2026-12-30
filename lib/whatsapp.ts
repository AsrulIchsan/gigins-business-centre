/**
 * lib/whatsapp.ts
 * Real Neon-backed WhatsApp configuration, formatting, and text-only dispatch engine.
 * - Stores per-business gateway config in AppSetting (`wa_config:<slug>`)
 * - Logs real message statuses (`SENT` / `FAILED` / `PENDING`) in Neon `WaLog`
 * - NEVER downloads/syncs media (strictly text-only so Vercel/Neon stay lightweight)
 * - Supports:
 *     1. `BRIDGE`: Self-hosted companion Baileys QR worker (`scripts/wa-bridge`)
 *     2. `FONNTE`: Optional Fonnte Cloud API token
 *     3. `MANUAL`: Honest `wa.me` fallback (never fakes DELIVERED!)
 */

import { prisma } from "@/lib/prisma";
import { WaLogStatus } from "@prisma/client";

export type WaGatewayMode = "BRIDGE" | "FONNTE" | "MANUAL";

export interface WaConfig {
  mode: WaGatewayMode;
  bridgeUrl: string;
  bridgeApiKey: string;
  fonnteToken: string;
  ownerPhone: string;
  ownerNotifyEnabled: boolean;
  dailyReportEnabled: boolean;
  dailyReportTime: string; // HH:mm WIB
  blastBatchSize: number; // default 10, max 25
  blastDelaySeconds: number; // anti-ban delay between sends
  syncMedia: false; // strictly disabled to protect Vercel/Neon
  updatedAt: string;
}

export interface MaskedWaConfig {
  mode: WaGatewayMode;
  bridgeUrl: string;
  hasBridgeApiKey: boolean;
  hasFonnteToken: boolean;
  ownerPhone: string;
  ownerNotifyEnabled: boolean;
  dailyReportEnabled: boolean;
  dailyReportTime: string;
  blastBatchSize: number;
  blastDelaySeconds: number;
  syncMedia: false;
  updatedAt: string;
}

const DEFAULT_WA_CONFIG: WaConfig = {
  mode: "MANUAL",
  bridgeUrl: "",
  bridgeApiKey: "",
  fonnteToken: "",
  ownerPhone: "",
  ownerNotifyEnabled: false,
  dailyReportEnabled: false,
  dailyReportTime: "21:00",
  blastBatchSize: 10,
  blastDelaySeconds: 10,
  syncMedia: false,
  updatedAt: new Date(0).toISOString(),
};

export function waConfigKey(businessSlug: string): string {
  return `wa_config:${businessSlug}`;
}

export function normalizeWaPhone(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits || digits.length < 8) return "";
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  if (digits.startsWith("8")) return `62${digits}`;
  return digits;
}

export function buildWaMeUrl(phone: string, text: string): string {
  const normalized = normalizeWaPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

export function maskWaConfig(cfg: WaConfig): MaskedWaConfig {
  return {
    mode: cfg.mode,
    bridgeUrl: cfg.bridgeUrl,
    hasBridgeApiKey: Boolean(cfg.bridgeApiKey),
    hasFonnteToken: Boolean(cfg.fonnteToken),
    ownerPhone: cfg.ownerPhone,
    ownerNotifyEnabled: cfg.ownerNotifyEnabled,
    dailyReportEnabled: cfg.dailyReportEnabled,
    dailyReportTime: cfg.dailyReportTime,
    blastBatchSize: cfg.blastBatchSize,
    blastDelaySeconds: cfg.blastDelaySeconds,
    syncMedia: false,
    updatedAt: cfg.updatedAt,
  };
}

export async function getWaConfig(businessSlug: string): Promise<WaConfig> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: waConfigKey(businessSlug) },
      select: { value: true },
    });
    if (!row?.value) return { ...DEFAULT_WA_CONFIG };
    const parsed = JSON.parse(row.value);
    return {
      ...DEFAULT_WA_CONFIG,
      ...parsed,
      blastBatchSize: Math.min(25, Math.max(1, Number(parsed?.blastBatchSize) || 10)),
      blastDelaySeconds: Math.min(60, Math.max(3, Number(parsed?.blastDelaySeconds) || 10)),
      syncMedia: false,
    };
  } catch {
    return { ...DEFAULT_WA_CONFIG };
  }
}

export async function saveWaConfig(
  businessSlug: string,
  businessId: string | null,
  patch: Partial<Omit<WaConfig, "syncMedia" | "updatedAt">>,
  updatedById?: string
): Promise<WaConfig> {
  const current = await getWaConfig(businessSlug);
  const next: WaConfig = {
    mode: patch.mode ?? current.mode,
    bridgeUrl:
      patch.bridgeUrl !== undefined
        ? patch.bridgeUrl.trim().replace(/\/+$/, "")
        : current.bridgeUrl,
    bridgeApiKey:
      patch.bridgeApiKey !== undefined && patch.bridgeApiKey !== "__KEEP__"
        ? patch.bridgeApiKey.trim()
        : current.bridgeApiKey,
    fonnteToken:
      patch.fonnteToken !== undefined && patch.fonnteToken !== "__KEEP__"
        ? patch.fonnteToken.trim()
        : current.fonnteToken,
    ownerPhone: patch.ownerPhone !== undefined ? patch.ownerPhone.trim() : current.ownerPhone,
    ownerNotifyEnabled:
      patch.ownerNotifyEnabled !== undefined
        ? Boolean(patch.ownerNotifyEnabled)
        : current.ownerNotifyEnabled,
    dailyReportEnabled:
      patch.dailyReportEnabled !== undefined
        ? Boolean(patch.dailyReportEnabled)
        : current.dailyReportEnabled,
    dailyReportTime:
      patch.dailyReportTime !== undefined ? patch.dailyReportTime : current.dailyReportTime,
    blastBatchSize:
      patch.blastBatchSize !== undefined
        ? Math.min(25, Math.max(1, Math.round(Number(patch.blastBatchSize) || 10)))
        : current.blastBatchSize,
    blastDelaySeconds:
      patch.blastDelaySeconds !== undefined
        ? Math.min(60, Math.max(3, Math.round(Number(patch.blastDelaySeconds) || 10)))
        : current.blastDelaySeconds,
    syncMedia: false,
    updatedAt: new Date().toISOString(),
  };

  await prisma.appSetting.upsert({
    where: { key: waConfigKey(businessSlug) },
    update: {
      value: JSON.stringify(next),
      businessId,
      updatedById: updatedById ?? null,
    },
    create: {
      key: waConfigKey(businessSlug),
      value: JSON.stringify(next),
      description: `Konfigurasi WhatsApp Gateway (${businessSlug}) — text-only tanpa sync media`,
      businessId,
      updatedById: updatedById ?? null,
    },
  });

  return next;
}

export async function callWaBridge(
  cfg: WaConfig,
  endpoint: "/status" | "/connect" | "/logout" | "/send",
  options?: { method?: "GET" | "POST"; body?: Record<string, unknown>; timeoutMs?: number }
): Promise<{ ok: boolean; status: number; data: any }> {
  if (!cfg.bridgeUrl) {
    return {
      ok: false,
      status: 400,
      data: { code: "BRIDGE_NOT_CONFIGURED", message: "URL WA Bridge (QR Worker) belum diatur." },
    };
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(cfg.bridgeUrl);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error("Protocol invalid");
    }
  } catch {
    return {
      ok: false,
      status: 400,
      data: { message: "URL WA Bridge tidak valid (harus diawali https:// atau http://)." },
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 12000);
  try {
    const res = await fetch(`${parsedUrl.origin}${parsedUrl.pathname.replace(/\/+$/, "")}${endpoint}`, {
      method: options?.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.bridgeApiKey ? { "x-wa-bridge-secret": cfg.bridgeApiKey } : {}),
      },
      ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      status: 503,
      data: {
        code: "BRIDGE_UNREACHABLE",
        message: isAbort
          ? "WA Bridge tidak merespons (timeout)."
          : "Tidak dapat terhubung ke server WA Bridge. Pastikan worker aktif.",
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Send a text-only WhatsApp message via configured gateway (`BRIDGE` or `FONNTE`),
 * logging the honest outcome in Neon `WaLog`. Returns `waMeUrl` fallback if no gateway is active.
 */
export async function sendWhatsAppText(params: {
  businessId: string | null;
  businessSlug: string;
  phone: string;
  message: string;
  customerId?: string | null;
  skipLogOnManual?: boolean;
}): Promise<{
  ok: boolean;
  mode: WaGatewayMode;
  status: "SENT" | "FAILED" | "MANUAL";
  error?: string;
  waMeUrl: string;
  logId?: string;
}> {
  const normalizedPhone = normalizeWaPhone(params.phone);
  const waMeUrl = buildWaMeUrl(normalizedPhone, params.message);

  if (!normalizedPhone) {
    return {
      ok: false,
      mode: "MANUAL",
      status: "FAILED",
      error: "Nomor WhatsApp tidak valid.",
      waMeUrl: "",
    };
  }

  const cfg = await getWaConfig(params.businessSlug);

  // Mode 1: Self-hosted Baileys QR Bridge (text-only, zero media)
  if (cfg.mode === "BRIDGE" && cfg.bridgeUrl) {
    const res = await callWaBridge(cfg, "/send", {
      method: "POST",
      body: { phone: normalizedPhone, message: params.message },
      timeoutMs: 15000,
    });
    const ok = res.ok && res.data?.success !== false;
    const errorMsg = ok ? null : String(res.data?.message || res.data?.error || `HTTP ${res.status}`);

    const log = await prisma.waLog
      .create({
        data: {
          businessId: params.businessId,
          customerId: params.customerId ?? null,
          phoneNumber: normalizedPhone,
          message: params.message,
          status: ok ? WaLogStatus.SENT : WaLogStatus.FAILED,
          sentAt: ok ? new Date() : null,
          error: errorMsg,
        },
        select: { id: true },
      })
      .catch(() => null);

    return {
      ok,
      mode: "BRIDGE",
      status: ok ? "SENT" : "FAILED",
      error: errorMsg || undefined,
      waMeUrl,
      logId: log?.id,
    };
  }

  // Mode 2: Optional Fonnte Cloud API
  if (cfg.mode === "FONNTE" && cfg.fonnteToken) {
    try {
      const form = new URLSearchParams({
        target: normalizedPhone,
        message: params.message,
      });
      const res = await fetch("https://api.fonnte.com/send", {
        method: "POST",
        headers: {
          Authorization: cfg.fonnteToken,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      const data = await res.json().catch(() => ({}));
      const ok = res.ok && data?.status !== false;
      const errorMsg = ok ? null : String(data?.reason || data?.message || `HTTP ${res.status}`);

      const log = await prisma.waLog
        .create({
          data: {
            businessId: params.businessId,
            customerId: params.customerId ?? null,
            phoneNumber: normalizedPhone,
            message: params.message,
            status: ok ? WaLogStatus.SENT : WaLogStatus.FAILED,
            sentAt: ok ? new Date() : null,
            error: errorMsg,
          },
          select: { id: true },
        })
        .catch(() => null);

      return {
        ok,
        mode: "FONNTE",
        status: ok ? "SENT" : "FAILED",
        error: errorMsg || undefined,
        waMeUrl,
        logId: log?.id,
      };
    } catch (err: any) {
      const errorMsg = err?.message || "Gagal menghubungi Fonnte.";
      await prisma.waLog
        .create({
          data: {
            businessId: params.businessId,
            customerId: params.customerId ?? null,
            phoneNumber: normalizedPhone,
            message: params.message,
            status: WaLogStatus.FAILED,
            error: errorMsg,
          },
        })
        .catch(() => {});
      return {
        ok: false,
        mode: "FONNTE",
        status: "FAILED",
        error: errorMsg,
        waMeUrl,
      };
    }
  }

  // Mode 3: Manual wa.me fallback (no fake DELIVERED!)
  let logId: string | undefined;
  if (!params.skipLogOnManual) {
    const log = await prisma.waLog
      .create({
        data: {
          businessId: params.businessId,
          customerId: params.customerId ?? null,
          phoneNumber: normalizedPhone,
          message: params.message,
          status: WaLogStatus.PENDING,
          error: "Gateway WA belum terhubung — siap kirim manual via wa.me.",
        },
        select: { id: true },
      })
      .catch(() => null);
    logId = log?.id;
  }

  return {
    ok: false,
    mode: "MANUAL",
    status: "MANUAL",
    error: "Gateway WhatsApp belum aktif/terhubung. Gunakan tautan wa.me untuk kirim manual.",
    waMeUrl,
    logId,
  };
}

// ─── Formatters (Text-Only, Crisp & Readable on Mobile WhatsApp) ─────────────

function rp(val: number): string {
  return "Rp " + Math.round(Number(val || 0)).toLocaleString("id-ID");
}

export function formatOwnerSaleAlert(params: {
  businessName: string;
  source: "POS" | "WEBSTORE";
  orderNumber: string;
  customerName?: string;
  paymentMethod: string;
  itemCount: number;
  totalAmount: number;
  cashierName?: string;
  items?: Array<{ name: string; qty: number; unitName?: string; subtotal: number }>;
}): string {
  const timeWib = new Date().toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
  const itemsBlock =
    params.items && params.items.length > 0
      ? params.items
          .slice(0, 8)
          .map(
            (it) =>
              `- ${it.name} (${it.qty} ${it.unitName || "pcs"}): ${rp(it.subtotal)}`
          )
          .join("\n") + (params.items.length > 8 ? `\n- ... (+${params.items.length - 8} item lain)` : "")
      : `${params.itemCount} item`;

  return [
    `*NOTIF TRANSAKSI BARU (${params.source})*`,
    `Unit: *${params.businessName}*`,
    `No: ${params.orderNumber}`,
    `Waktu: ${timeWib} WIB`,
    params.customerName ? `Pelanggan: ${params.customerName}` : null,
    params.cashierName ? `Kasir: ${params.cashierName}` : null,
    `--------------------------------`,
    itemsBlock,
    `--------------------------------`,
    `*Total: ${rp(params.totalAmount)}*`,
    `Metode: ${params.paymentMethod}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Fire-and-forget Owner alert helper called from POS checkout & Webstore orders.
 * Never throws or slows down the cashier response beyond a short background promise.
 */
export async function notifyOwnerNewTransaction(params: {
  businessId: string;
  businessSlug: string;
  businessName: string;
  source: "POS" | "WEBSTORE";
  orderNumber: string;
  customerName?: string;
  paymentMethod: string;
  itemCount: number;
  totalAmount: number;
  cashierName?: string;
  items?: Array<{ name: string; qty: number; unitName?: string; subtotal: number }>;
}): Promise<void> {
  const cfg = await getWaConfig(params.businessSlug);
  if (!cfg.ownerNotifyEnabled || !cfg.ownerPhone) return;
  if (cfg.mode === "MANUAL") return; // manual wa.me cannot auto-push

  const message = formatOwnerSaleAlert(params);
  await sendWhatsAppText({
    businessId: params.businessId,
    businessSlug: params.businessSlug,
    phone: cfg.ownerPhone,
    message,
  });
}

export function formatDailyFinancialReport(params: {
  businessName: string;
  dateLabel: string;
  txCount: number;
  totalRevenue: number;
  cashTotal: number;
  qrisTotal: number;
  transferTotal: number;
  otherTotal: number;
  totalCOGS: number;
  grossProfit: number;
  operatingExpense: number;
  netProfit: number;
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
}): string {
  const grossMargin =
    params.totalRevenue > 0
      ? ((params.grossProfit / params.totalRevenue) * 100).toFixed(1)
      : "0.0";
  const topLines =
    params.topProducts.length > 0
      ? params.topProducts
          .slice(0, 5)
          .map((p, idx) => `${idx + 1}. ${p.name} (${p.qty}x) — ${rp(p.revenue)}`)
          .join("\n")
      : "- Belum ada penjualan";

  return [
    `*LAPORAN KEUANGAN HARIAN*`,
    `Unit: *${params.businessName}*`,
    `Tanggal: ${params.dateLabel}`,
    `================================`,
    `Transaksi Selesai: *${params.txCount}*`,
    `*Total Omset: ${rp(params.totalRevenue)}*`,
    `  • Tunai: ${rp(params.cashTotal)}`,
    `  • QRIS: ${rp(params.qrisTotal)}`,
    `  • Transfer/Debit: ${rp(params.transferTotal)}`,
    params.otherTotal > 0 ? `  • Lainnya/Kredit: ${rp(params.otherTotal)}` : null,
    `--------------------------------`,
    `HPP Riil (FIFO): ${rp(params.totalCOGS)}`,
    `Laba Kotor: *${rp(params.grossProfit)}* (${grossMargin}%)`,
    `Beban Operasional: ${rp(params.operatingExpense)}`,
    `*Laba Bersih: ${rp(params.netProfit)}*`,
    `--------------------------------`,
    `*Produk Terlaris:*`,
    topLines,
    `================================`,
    `_Dikirim otomatis dari Gigin's Business Centre_`,
  ]
    .filter(Boolean)
    .join("\n");
}
