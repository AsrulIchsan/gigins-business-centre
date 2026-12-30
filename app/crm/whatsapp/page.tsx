"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  MessageSquare,
  Send,
  QrCode,
  Phone,
  CheckCheck,
  AlertTriangle,
  Loader2,
  RefreshCw,
  Power,
  ShieldCheck,
  Users,
  Search,
  ExternalLink,
  Check,
  Settings,
  History,
  Save,
  XCircle,
  Clock,
} from "lucide-react";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface WaCustomerItem {
  id: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  tier: string;
  source: "CUSTOMER" | "WEBSTORE";
}

interface WaConfigMasked {
  mode: "BRIDGE" | "FONNTE" | "MANUAL";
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
}

interface WaSessionState {
  state: string;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  connectedName: string | null;
  message?: string;
  lastError?: string | null;
}

interface WaLogItem {
  id: string;
  recipientName: string;
  phoneNumber: string;
  message: string;
  status: "PENDING" | "SENT" | "FAILED" | "DELIVERED";
  error: string | null;
  sentAt: string | null;
  createdAt: string;
}

interface BlastResultItem {
  name: string;
  phone: string;
  status: "SENT" | "FAILED" | "MANUAL";
  error?: string;
  waMeUrl: string;
}

function formatWib(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return (
    d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) + " WIB"
  );
}

export default function WhatsAppMarketingPage() {
  const { activeBusiness } = useBusinessStore();
  const { user } = useAuth();
  const slug = activeBusiness?.slug || "apotik-tamansari";
  const businessName = activeBusiness?.name || "Apotik Tamansari";
  const isOwnerOrMgr =
    user?.role === "OWNER" ||
    user?.role === "DEVELOPER" ||
    user?.role === "MANAJER";

  const [tab, setTab] = useState<"BLAST" | "QR_CONFIG" | "LOGS">("BLAST");
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Config & QR session
  const [config, setConfig] = useState<WaConfigMasked>({
    mode: "MANUAL",
    bridgeUrl: "",
    hasBridgeApiKey: false,
    hasFonnteToken: false,
    ownerPhone: "",
    ownerNotifyEnabled: false,
    dailyReportEnabled: false,
    dailyReportTime: "21:00",
    blastBatchSize: 10,
    blastDelaySeconds: 10,
    syncMedia: false,
  });
  const [bridgeApiKeyInput, setBridgeApiKeyInput] = useState("");
  const [fonnteTokenInput, setFonnteTokenInput] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  const [sessionState, setSessionState] = useState<WaSessionState>({
    state: "NOT_CONFIGURED",
    qrDataUrl: null,
    connectedPhone: null,
    connectedName: null,
  });
  const [loadingQr, setLoadingQr] = useState(false);

  // Customers & safe batch blast
  const [customers, setCustomers] = useState<WaCustomerItem[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [searchCust, setSearchCust] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchSize, setBatchSize] = useState(10);
  const [templateType, setTemplateType] = useState<"PROMO" | "REFILL" | "CUSTOM">("PROMO");
  const [messageText, setMessageText] = useState(
    `Halo {nama}, info promo spesial dari *{bisnis}* pekan ini! Dapatkan penawaran menarik langsung di toko atau pesan lewat Webstore kami. Terima kasih!`
  );
  const [blasting, setBlasting] = useState(false);
  const [blastResults, setBlastResults] = useState<BlastResultItem[]>([]);
  const [clickedManualPhones, setClickedManualPhones] = useState<Set<string>>(new Set());

  // Logs
  const [logs, setLogs] = useState<WaLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const showToast = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast((curr) => (curr?.text === text ? null : curr)), 6000);
  };

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch(`/api/wa/config?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.config) {
        setConfig((prev) => ({ ...prev, ...data.config }));
        if (data.config.blastBatchSize) setBatchSize(Number(data.config.blastBatchSize));
      }
    } catch {}
  }, [slug]);

  const loadSession = useCallback(async () => {
    if (!isOwnerOrMgr) return;
    try {
      const res = await fetch(`/api/wa/session?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSessionState({
          state: data.state || "DISCONNECTED",
          qrDataUrl: data.qrDataUrl || null,
          connectedPhone: data.connectedPhone || null,
          connectedName: data.connectedName || null,
          message: data.message,
          lastError: data.lastError,
        });
      }
    } catch {}
  }, [slug, isOwnerOrMgr]);

  const loadCustomers = useCallback(async () => {
    setLoadingCustomers(true);
    try {
      const res = await fetch(`/api/wa/customers?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.customers)) {
        setCustomers(data.customers);
      }
    } catch {}
    finally {
      setLoadingCustomers(false);
    }
  }, [slug]);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const res = await fetch(`/api/wa/logs?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch {}
    finally {
      setLoadingLogs(false);
    }
  }, [slug]);

  useEffect(() => {
    loadConfig();
    loadCustomers();
    loadSession();
  }, [loadConfig, loadCustomers, loadSession]);

  useEffect(() => {
    if (tab === "LOGS") loadLogs();
  }, [tab, loadLogs]);

  // Poll QR status while waiting for scan
  useEffect(() => {
    if (tab !== "QR_CONFIG") return;
    if (sessionState.state !== "QR_READY" && sessionState.state !== "CONNECTING") return;
    const timer = setInterval(loadSession, 4000);
    return () => clearInterval(timer);
  }, [tab, sessionState.state, loadSession]);

  const applyTemplate = (kind: "PROMO" | "REFILL" | "CUSTOM") => {
    setTemplateType(kind);
    if (kind === "PROMO") {
      setMessageText(
        `Halo {nama}, info promo spesial dari *{bisnis}* pekan ini! Dapatkan penawaran menarik langsung di toko atau pesan lewat Webstore kami. Terima kasih!`
      );
    } else if (kind === "REFILL") {
      setMessageText(
        `Yth. {nama}, pengingat dari *{bisnis}*: kebutuhan obat/produk rutin Anda sudah waktunya diisi ulang? Balas pesan ini jika ingin disiapkan atau diantar ke rumah. Sehat selalu!`
      );
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = searchCust.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.normalizedPhone.includes(q)
    );
  }, [customers, searchCust]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (next.size >= 25) {
        showToast("err", "Maksimal 25 customer per batch agar nomor WhatsApp tetap aman.");
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectFirstN = (n: number) => {
    const capped = Math.min(25, Math.max(1, n));
    const slice = filteredCustomers.slice(0, capped).map((c) => c.id);
    setSelectedIds(new Set(slice));
  };

  const handleConnectQr = async () => {
    setLoadingQr(true);
    try {
      const res = await fetch("/api/wa/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessSlug: slug }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal meminta QR Code login.");
        return;
      }
      setSessionState({
        state: json.state || "CONNECTING",
        qrDataUrl: json.qrDataUrl || null,
        connectedPhone: json.connectedPhone || null,
        connectedName: json.connectedName || null,
      });
      setTimeout(loadSession, 2500);
    } catch {
      showToast("err", "Gagal menghubungi server.");
    } finally {
      setLoadingQr(false);
    }
  };

  const handleLogoutQr = async () => {
    if (!window.confirm("Putuskan sesi WhatsApp dari worker?")) return;
    setLoadingQr(true);
    try {
      await fetch(`/api/wa/session?businessSlug=${encodeURIComponent(slug)}`, {
        method: "DELETE",
      });
      setSessionState({
        state: "DISCONNECTED",
        qrDataUrl: null,
        connectedPhone: null,
        connectedName: null,
      });
      showToast("ok", "Sesi WhatsApp berhasil diputuskan.");
    } finally {
      setLoadingQr(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch("/api/wa/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          mode: config.mode,
          bridgeUrl: config.bridgeUrl,
          bridgeApiKey: bridgeApiKeyInput.trim() || "__KEEP__",
          fonnteToken: fonnteTokenInput.trim() || "__KEEP__",
          ownerPhone: config.ownerPhone,
          ownerNotifyEnabled: config.ownerNotifyEnabled,
          dailyReportEnabled: config.dailyReportEnabled,
          dailyReportTime: config.dailyReportTime,
          blastBatchSize: Math.min(25, Math.max(1, Number(config.blastBatchSize) || 10)),
          blastDelaySeconds: Math.min(60, Math.max(3, Number(config.blastDelaySeconds) || 10)),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal menyimpan pengaturan.");
        return;
      }
      setConfig((prev) => ({ ...prev, ...json.config }));
      setBridgeApiKeyInput("");
      setFonnteTokenInput("");
      showToast("ok", json.message);
      await loadSession();
    } catch {
      showToast("err", "Gagal menyimpan pengaturan WhatsApp.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunBlast = async () => {
    const chosen = customers.filter((c) => selectedIds.has(c.id));
    if (chosen.length === 0) {
      showToast("err", "Pilih minimal 1 customer terlebih dahulu.");
      return;
    }
    if (!messageText.trim()) {
      showToast("err", "Isi pesan wajib diisi.");
      return;
    }

    setBlasting(true);
    setBlastResults([]);
    setClickedManualPhones(new Set());
    try {
      const res = await fetch("/api/wa/blast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          template: messageText.trim(),
          recipients: chosen.map((c) => ({
            customerId: c.id,
            name: c.name,
            phone: c.normalizedPhone,
          })),
          delaySeconds: Math.min(20, Math.max(1, Number(config.blastDelaySeconds) || 2)),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal memproses batch WhatsApp.");
        return;
      }
      setBlastResults(Array.isArray(json.results) ? json.results : []);
      showToast("ok", json.message);
    } catch {
      showToast("err", "Gagal menghubungi server.");
    } finally {
      setBlasting(false);
    }
  };

  const statusBadge = (() => {
    if (sessionState.state === "CONNECTED") {
      return (
        <Badge className="bg-emerald-600 text-white text-xs px-3 py-1">
          QR Terhubung: {sessionState.connectedPhone || "Aktif"} (Text-Only)
        </Badge>
      );
    }
    if (sessionState.state === "FONNTE_CONFIGURED") {
      return (
        <Badge className="bg-sky-600 text-white text-xs px-3 py-1">
          Gateway Fonnte Terkonfigurasi
        </Badge>
      );
    }
    if (sessionState.state === "QR_READY") {
      return (
        <Badge className="bg-amber-500 text-white text-xs px-3 py-1 animate-pulse">
          Menunggu Scan QR Code
        </Badge>
      );
    }
    if (sessionState.state === "UNREACHABLE") {
      return (
        <Badge className="bg-rose-600 text-white text-xs px-3 py-1">
          Worker Bridge Offline
        </Badge>
      );
    }
    return (
      <Badge variant="secondary" className="text-xs px-3 py-1">
        Mode Manual (wa.me) &bull; Tanpa Sync Media
      </Badge>
    );
  })();

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 rounded-xl border shadow-xs">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-emerald-600" />
            WhatsApp Marketing &amp; Notifikasi — {businessName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Login QR (text-only tanpa sinkron media), blast bertahap per 10/15 customer (anti-banned), notif otomatis transaksi ke Owner, dan laporan harian WA.
          </p>
        </div>
        {statusBadge}
      </div>

      {toast && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            toast.type === "ok"
              ? "bg-emerald-50 border-emerald-300 text-emerald-900"
              : "bg-rose-50 border-rose-300 text-rose-900"
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="font-bold underline text-[11px]">
            Tutup
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {[
          { key: "BLAST" as const, label: "Pilih Customer & Blast Bertahap", icon: Users },
          ...(isOwnerOrMgr
            ? [{ key: "QR_CONFIG" as const, label: "Login QR & Pengaturan Notif Owner", icon: QrCode }]
            : []),
          { key: "LOGS" as const, label: "Riwayat Pengiriman (DB)", icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition ${
                active
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SAFE BATCH BLAST & CUSTOMER SELECTION */}
      {tab === "BLAST" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Customer Selection */}
          <Card className="lg:col-span-6 bg-white border-slate-200">
            <CardHeader className="pb-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-bold text-slate-800">
                  1. Pilih Customer ({selectedIds.size} dipilih / maks. 25)
                </CardTitle>
                <button
                  type="button"
                  onClick={loadCustomers}
                  className="text-[11px] font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingCustomers ? "animate-spin" : ""}`} />
                  Muat Ulang
                </button>
              </div>
              <CardDescription className="text-xs">
                Demi keamanan nomor WhatsApp dari blokir, kirim bertahap per 10–15 kontak per sesi.
              </CardDescription>

              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={searchCust}
                  onChange={(e) => setSearchCust(e.target.value)}
                  placeholder="Cari nama atau nomor WhatsApp customer..."
                  className="pl-8 h-8 text-xs"
                />
              </div>

              {/* Quick Batch Pickers */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 font-semibold">Pilih cepat:</span>
                {[10, 15, 20].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setBatchSize(n);
                      selectFirstN(n);
                    }}
                    className="px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold hover:bg-emerald-100"
                  >
                    {n} pertama
                  </button>
                ))}
                <div className="inline-flex items-center gap-1 ml-1">
                  <Input
                    type="number"
                    min={1}
                    max={25}
                    value={batchSize}
                    onChange={(e) => setBatchSize(Math.min(25, Math.max(1, Number(e.target.value) || 10)))}
                    className="w-14 h-7 text-[11px] font-mono text-center px-1"
                  />
                  <button
                    type="button"
                    onClick={() => selectFirstN(batchSize)}
                    className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold text-slate-700"
                  >
                    Terapkan
                  </button>
                </div>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="px-2 py-1 text-rose-600 font-bold hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            </CardHeader>

            <CardContent className="max-h-96 overflow-y-auto space-y-1.5 pt-0">
              {loadingCustomers ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1 text-emerald-600" />
                  Memuat daftar customer dari database...
                </div>
              ) : filteredCustomers.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 border border-dashed rounded-xl">
                  Belum ada kontak customer dengan nomor WhatsApp terdaftar.
                </div>
              ) : (
                filteredCustomers.map((c) => {
                  const checked = selectedIds.has(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border cursor-pointer transition text-xs ${
                        checked
                          ? "bg-emerald-50 border-emerald-300"
                          : "bg-white border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(c.id)}
                          className="rounded border-slate-300 text-emerald-600 h-4 w-4 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{c.name}</p>
                          <p className="text-[11px] font-mono text-slate-500">{c.normalizedPhone}</p>
                        </div>
                      </div>
                      <Badge variant="secondary" className="text-[9px] shrink-0">
                        {c.source === "WEBSTORE" ? "Webstore" : c.tier}
                      </Badge>
                    </label>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Message Composer & Results */}
          <div className="lg:col-span-6 space-y-4">
            <Card className="bg-white border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold text-slate-800">
                  2. Tulis Pesan (Text-Only)
                </CardTitle>
                <CardDescription className="text-xs">
                  Gunakan <code className="bg-slate-100 px-1 rounded">{`{nama}`}</code> untuk nama customer &amp;{" "}
                  <code className="bg-slate-100 px-1 rounded">{`{bisnis}`}</code> untuk nama toko.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex gap-1.5">
                  {[
                    { id: "PROMO" as const, label: "Promo" },
                    { id: "REFILL" as const, label: "Pengingat" },
                    { id: "CUSTOM" as const, label: "Teks Bebas" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => applyTemplate(t.id)}
                      className={`px-3 py-1.5 rounded-lg border font-semibold ${
                        templateType === t.id
                          ? "bg-emerald-50 border-emerald-500 text-emerald-800"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={5}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                />

                <Button
                  type="button"
                  disabled={blasting || selectedIds.size === 0}
                  onClick={handleRunBlast}
                  className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                >
                  {blasting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                      Memproses Batch ({selectedIds.size} customer)...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4 mr-1.5" />
                      Kirim Batch Aman ({selectedIds.size} Customer)
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            {/* Blast Results / Sequential Manual Queue */}
            {blastResults.length > 0 && (
              <Card className="bg-white border-emerald-200">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-bold text-slate-800">
                    Hasil Batch ({blastResults.length} kontak)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5 max-h-64 overflow-y-auto text-xs">
                  {blastResults.map((r, idx) => {
                    const doneManual = clickedManualPhones.has(r.phone);
                    return (
                      <div
                        key={`${r.phone}-${idx}`}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg border bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{r.name}</p>
                          <p className="text-[10px] font-mono text-slate-500">{r.phone}</p>
                          {r.error && <p className="text-[10px] text-rose-600">{r.error}</p>}
                        </div>
                        {r.status === "SENT" ? (
                          <Badge className="bg-emerald-600 text-white text-[10px] shrink-0">
                            <CheckCheck className="h-3 w-3 mr-1" /> Terkirim
                          </Badge>
                        ) : (
                          <a
                            href={r.waMeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              setClickedManualPhones((prev) => new Set(prev).add(r.phone))
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 ${
                              doneManual
                                ? "bg-slate-200 text-slate-600"
                                : "bg-emerald-600 text-white hover:bg-emerald-700"
                            }`}
                          >
                            {doneManual ? <Check className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
                            {doneManual ? "Dibuka" : "Buka WA"}
                          </a>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: QR LOGIN & OWNER NOTIFICATIONS */}
      {tab === "QR_CONFIG" && isOwnerOrMgr && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* QR Login Card */}
          <Card className="lg:col-span-5 bg-white border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <QrCode className="h-4 w-4 text-emerald-600" />
                Login WhatsApp via QR Code
              </CardTitle>
              <CardDescription className="text-xs">
                Mode ringan <strong>text-only</strong> — sinkronisasi media &amp; riwayat chat dinonaktifkan agar tidak membebani Vercel/Neon.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-center text-xs">
              <div className="mx-auto w-60 h-60 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center p-3">
                {sessionState.state === "CONNECTED" ? (
                  <div className="space-y-2 text-emerald-700">
                    <ShieldCheck className="h-12 w-12 mx-auto" />
                    <p className="font-black text-sm">WhatsApp Terhubung</p>
                    <p className="font-mono text-xs">{sessionState.connectedPhone}</p>
                    {sessionState.connectedName && (
                      <p className="text-[11px] text-slate-500">{sessionState.connectedName}</p>
                    )}
                  </div>
                ) : sessionState.qrDataUrl ? (
                  <img
                    src={sessionState.qrDataUrl}
                    alt="QR Login WhatsApp"
                    className="w-52 h-52 object-contain bg-white rounded-lg"
                  />
                ) : (
                  <div className="space-y-2 text-slate-400">
                    <QrCode className="h-12 w-12 mx-auto text-slate-300" />
                    <p className="text-[11px] leading-snug px-2">
                      {sessionState.state === "NOT_CONFIGURED"
                        ? "Isi URL & Secret Worker WA Bridge di sebelah kanan untuk menampilkan QR Code."
                        : sessionState.message || "Klik tombol di bawah untuk memuat QR Code login."}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-center gap-2">
                {sessionState.state === "CONNECTED" ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={loadingQr}
                    onClick={handleLogoutQr}
                    className="border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold"
                  >
                    <Power className="h-3.5 w-3.5 mr-1.5" />
                    Putuskan Sesi WA
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={loadingQr || config.mode !== "BRIDGE"}
                    onClick={handleConnectQr}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    {loadingQr ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <QrCode className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Tampilkan QR Code Login
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={loadSession}
                  className="text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-left text-[11px] text-amber-900 leading-relaxed">
                <strong>Catatan Teknis Vercel:</strong> Koneksi WebSocket QR tidak bisa berjalan langsung di fungsi serverless Vercel. Jalankan worker ringan di folder{" "}
                <code className="bg-amber-100 px-1 rounded">scripts/wa-bridge</code> (VPS / Railway / PC toko), lalu masukkan URL &amp; secret-nya di samping.
              </div>
            </CardContent>
          </Card>

          {/* Gateway & Owner Notification Settings */}
          <Card className="lg:col-span-7 bg-white border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Settings className="h-4 w-4 text-slate-600" />
                Pengaturan Gateway, Notifikasi Transaksi &amp; Laporan Harian
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveConfig} className="space-y-4 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Mode Pengiriman</label>
                  <select
                    value={config.mode}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        mode: e.target.value as WaConfigMasked["mode"],
                      }))
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium"
                  >
                    <option value="BRIDGE">QR Bridge Worker Mandiri (scripts/wa-bridge — Text-Only)</option>
                    <option value="FONNTE">Fonnte Cloud API (Alternatif)</option>
                    <option value="MANUAL">Manual via wa.me (Tanpa Worker)</option>
                  </select>
                </div>

                {config.mode === "BRIDGE" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">URL WA Bridge</label>
                      <Input
                        value={config.bridgeUrl}
                        onChange={(e) => setConfig((prev) => ({ ...prev, bridgeUrl: e.target.value }))}
                        placeholder="https://wa-bridge.domainanda.com"
                        className="h-9 text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Bridge Secret {config.hasBridgeApiKey && <span className="text-emerald-700">(tersimpan)</span>}
                      </label>
                      <Input
                        type="password"
                        value={bridgeApiKeyInput}
                        onChange={(e) => setBridgeApiKeyInput(e.target.value)}
                        placeholder={config.hasBridgeApiKey ? "Biarkan kosong jika tidak diganti" : "WA_BRIDGE_SECRET"}
                        className="h-9 text-xs font-mono bg-white"
                      />
                    </div>
                  </div>
                )}

                {config.mode === "FONNTE" && (
                  <div className="p-3 rounded-xl bg-slate-50 border">
                    <label className="font-semibold text-slate-700 block mb-1">
                      Fonnte API Token {config.hasFonnteToken && <span className="text-emerald-700">(tersimpan)</span>}
                    </label>
                    <Input
                      type="password"
                      value={fonnteTokenInput}
                      onChange={(e) => setFonnteTokenInput(e.target.value)}
                      placeholder={config.hasFonnteToken ? "Biarkan kosong jika tidak diganti" : "Token dari fonnte.com"}
                      className="h-9 text-xs font-mono bg-white"
                    />
                  </div>
                )}

                <div className="border-t pt-3 space-y-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      Nomor WhatsApp Owner (Tujuan Notif &amp; Laporan Harian)
                    </label>
                    <Input
                      value={config.ownerPhone}
                      onChange={(e) => setConfig((prev) => ({ ...prev, ownerPhone: e.target.value }))}
                      placeholder="Contoh: 081234567890"
                      className="h-9 text-xs font-mono"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 cursor-pointer p-2.5 rounded-lg border bg-emerald-50/50 border-emerald-200">
                    <input
                      type="checkbox"
                      checked={config.ownerNotifyEnabled}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, ownerNotifyEnabled: e.target.checked }))
                      }
                      className="mt-0.5 rounded text-emerald-600 h-4 w-4"
                    />
                    <div>
                      <span className="font-bold text-emerald-950 block">
                        Kirim Notifikasi Otomatis Setiap Ada Transaksi Baru
                      </span>
                      <span className="text-[11px] text-emerald-800">
                        Otomatis mengirim ringkasan teks ke WA Owner saat ada transaksi POS maupun pesanan Webstore masuk (aktif jika Gateway terhubung).
                      </span>
                    </div>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Default Batch Blast</label>
                      <Input
                        type="number"
                        min={1}
                        max={25}
                        value={config.blastBatchSize}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            blastBatchSize: Math.min(25, Math.max(1, Number(e.target.value) || 10)),
                          }))
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Jeda Anti-Ban (Detik)</label>
                      <Input
                        type="number"
                        min={3}
                        max={60}
                        value={config.blastDelaySeconds}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            blastDelaySeconds: Math.min(60, Math.max(3, Number(e.target.value) || 10)),
                          }))
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={savingConfig}
                  className="w-full h-10 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs"
                >
                  {savingConfig ? (
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 mr-1.5" />
                  )}
                  Simpan Pengaturan WhatsApp
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: REAL NEON LOGS */}
      {tab === "LOGS" && (
        <Card className="bg-white border-slate-200">
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800">
                Riwayat Pengiriman WhatsApp (Neon Database)
              </CardTitle>
              <CardDescription className="text-xs">
                Status nyata (`SENT`, `FAILED`, `PENDING`) tanpa data dummy.
              </CardDescription>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={loadLogs} className="text-xs">
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loadingLogs ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {loadingLogs ? (
              <div className="py-10 text-center text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1" />
                Memuat log...
              </div>
            ) : logs.length === 0 ? (
              <div className="py-10 text-center text-slate-400 border border-dashed rounded-xl">
                Belum ada log pengiriman pesan WhatsApp.
              </div>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="p-3 rounded-xl border bg-slate-50 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-800">{l.recipientName}</span>
                      <span className="font-mono text-[11px] text-slate-500 flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {l.phoneNumber}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400">{formatWib(l.createdAt)}</span>
                      {l.status === "SENT" || l.status === "DELIVERED" ? (
                        <Badge className="bg-emerald-600 text-white text-[9px]">
                          <CheckCheck className="h-3 w-3 mr-0.5" /> {l.status}
                        </Badge>
                      ) : l.status === "FAILED" ? (
                        <Badge className="bg-rose-600 text-white text-[9px]">
                          <XCircle className="h-3 w-3 mr-0.5" /> GAGAL
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-100 text-amber-800 border border-amber-300 text-[9px]">
                          <Clock className="h-3 w-3 mr-0.5" /> PENDING
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 whitespace-pre-wrap line-clamp-3">
                    {l.message}
                  </p>
                  {l.error && (
                    <p className="text-[10px] text-rose-600 flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3 shrink-0" /> {l.error}
                    </p>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
