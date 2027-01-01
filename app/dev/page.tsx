"use client";

/**
 * /dev/page.tsx
 * Developer Subscription & Access Control Console (role DEVELOPER only).
 * - Full shortcut access to OWNER portal & all business units
 * - Toggle subscription token enforcement ON / OFF
 * - Generate CSPRNG 30-day access tokens (shown once for copy)
 * - Upload QRIS payment image (<1 MB auto-compressed), monthly price, WhatsApp & note
 * - Inspect & revoke unused tokens
 */

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Terminal,
  KeyRound,
  QrCode,
  ShieldCheck,
  ShieldAlert,
  Plus,
  Copy,
  Check,
  Upload,
  Camera,
  Trash2,
  Loader2,
  Power,
  Building2,
  LogOut,
  RefreshCw,
  Ban,
  CalendarClock,
  Store,
  Save,
} from "lucide-react";
import { compressProductImage } from "@/lib/image-compress";
import { useAuth } from "@/lib/use-auth";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { DevPaymentProofsPanel } from "@/components/dev/payment-proofs-panel";

interface SubscriptionStatus {
  enabled: boolean;
  expiresAt: string | null;
  graceUntil: string | null;
  isActive: boolean;
  isInGracePeriod: boolean;
  isExpired: boolean;
  isLocked: boolean;
  shouldShowReminder: boolean;
  daysRemaining: number;
  graceHoursRemaining: number;
  lastActivatedAt: string | null;
  lastTokenMasked: string | null;
  totalDaysAdded: number;
  originalPriceRupiah: number;
  priceRupiah: number;
  yearlyOriginalPriceRupiah: number;
  yearlyPriceRupiah: number;
  hasQris: boolean;
  qrisImageUrl: string;
  paymentNote: string;
  whatsappContact: string;
}

interface TokenRow {
  id: string;
  codeMasked: string;
  durationDays: number;
  status: "UNUSED" | "REDEEMED" | "REVOKED";
  notes: string | null;
  createdAt: string;
  redeemedByName: string | null;
  redeemedAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  revokedAt: string | null;
}

interface GeneratedTokenItem {
  id: string;
  code: string;
  codeMasked: string;
  durationDays: number;
  notes: string | null;
}

function formatWib(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return (
    d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) + " WIB"
  );
}

export default function DevConsolePage() {
  const { logout } = useAuth();
  const qrisFileRef = useRef<HTMLInputElement | null>(null);
  const qrisCamRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [sub, setSub] = useState<SubscriptionStatus | null>(null);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [counts, setCounts] = useState({ total: 0, unused: 0, redeemed: 0, revoked: 0 });
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Token generator form
  const [durationDays, setDurationDays] = useState(30);
  const [genCount, setGenCount] = useState(1);
  const [genNotes, setGenNotes] = useState("");
  const [generating, setGenerating] = useState(false);
  const [freshTokens, setFreshTokens] = useState<GeneratedTokenItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // QRIS & Billing config form
  const [originalPriceRupiah, setOriginalPriceRupiah] = useState(749000);
  const [priceRupiah, setPriceRupiah] = useState(499000);
  const [yearlyOriginalPriceRupiah, setYearlyOriginalPriceRupiah] = useState(7499000);
  const [yearlyPriceRupiah, setYearlyPriceRupiah] = useState(4999000);
  const [whatsappContact, setWhatsappContact] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [qrisPreview, setQrisPreview] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [toggling, setToggling] = useState(false);

  // Manual expiry control
  const [manualExpiry, setManualExpiry] = useState("");
  const [savingExpiry, setSavingExpiry] = useState(false);

  const showToast = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast((curr) => (curr?.text === text ? null : curr)), 6000);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dev/subscription", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSub(data.subscription);
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
        if (data.counts) setCounts(data.counts);
        setOriginalPriceRupiah(Number(data.subscription?.originalPriceRupiah ?? 749000));
        setPriceRupiah(Number(data.subscription?.priceRupiah || 0));
        setYearlyOriginalPriceRupiah(
          Number(data.subscription?.yearlyOriginalPriceRupiah ?? 7499000)
        );
        setYearlyPriceRupiah(Number(data.subscription?.yearlyPriceRupiah ?? 4999000));
        setWhatsappContact(data.subscription?.whatsappContact || "");
        setPaymentNote(data.subscription?.paymentNote || "");
        setQrisPreview(data.subscription?.qrisImageUrl || "");
        if (data.subscription?.expiresAt) {
          setManualExpiry(new Date(data.subscription.expiresAt).toISOString().slice(0, 10));
        } else {
          setManualExpiry("");
        }
      } else {
        showToast("err", data?.message || "Gagal memuat data developer console.");
      }
    } catch {
      showToast("err", "Koneksi gagal saat memuat data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleEnabled = async () => {
    if (!sub) return;
    const nextVal = !sub.enabled;
    const confirmMsg = nextVal
      ? "Aktifkan kewajiban Token Akses sekarang?\n\nJika masa aktif belum diisi atau sudah habis, OWNER & staf akan langsung diminta input token untuk menggunakan sistem."
      : "Nonaktifkan kewajiban Token Akses?\n\nOWNER & seluruh unit bisnis akan bebas mengakses web tanpa token.";
    if (!window.confirm(confirmMsg)) return;

    setToggling(true);
    try {
      const res = await fetch("/api/dev/subscription", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextVal }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal mengubah status fitur token.");
        return;
      }
      setSub(json.subscription);
      showToast("ok", json.message);
    } catch {
      showToast("err", "Gagal menghubungi server.");
    } finally {
      setToggling(false);
    }
  };

  const handleQrisFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const { dataUrl, sizeBytes, originalBytes } = await compressProductImage(file, 850 * 1024);
      setQrisPreview(dataUrl);
      showToast(
        "ok",
        `QRIS siap disimpan (${Math.round(originalBytes / 1024)} KB → ${Math.round(sizeBytes / 1024)} KB). Klik "Simpan Pengaturan QRIS".`
      );
    } catch (err: any) {
      showToast("err", err?.message || "Gagal memproses foto QRIS.");
    } finally {
      if (qrisFileRef.current) qrisFileRef.current.value = "";
      if (qrisCamRef.current) qrisCamRef.current.value = "";
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const res = await fetch("/api/dev/subscription", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalPriceRupiah: Number(originalPriceRupiah || 0),
          priceRupiah: Number(priceRupiah || 0),
          yearlyOriginalPriceRupiah: Number(yearlyOriginalPriceRupiah || 0),
          yearlyPriceRupiah: Number(yearlyPriceRupiah || 0),
          whatsappContact: whatsappContact.trim(),
          paymentNote: paymentNote.trim(),
          qrisImageUrl: qrisPreview,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal menyimpan pengaturan QRIS.");
        return;
      }
      setSub(json.subscription);
      showToast("ok", "Pengaturan QRIS & pembayaran berhasil disimpan.");
    } catch {
      showToast("err", "Terjadi kesalahan saat menyimpan.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleGenerateTokens = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const res = await fetch("/api/dev/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "GENERATE_TOKEN",
          count: Math.min(10, Math.max(1, Number(genCount) || 1)),
          durationDays: Math.min(365, Math.max(1, Number(durationDays) || 30)),
          notes: genNotes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal membuat token.");
        return;
      }
      setFreshTokens(Array.isArray(json.generatedTokens) ? json.generatedTokens : []);
      setGenNotes("");
      showToast("ok", json.message);
      await loadData();
    } catch {
      showToast("err", "Gagal menghubungi server.");
    } finally {
      setGenerating(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    if (!window.confirm("Cabut token ini? Token tidak akan bisa digunakan oleh Owner.")) return;
    try {
      const res = await fetch("/api/dev/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REVOKE_TOKEN", tokenId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal mencabut token.");
        return;
      }
      showToast("ok", "Token berhasil dicabut.");
      await loadData();
    } catch {
      showToast("err", "Gagal menghubungi server.");
    }
  };

  const handleSetExpiry = async (isoDate: string | null) => {
    setSavingExpiry(true);
    try {
      const res = await fetch("/api/dev/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SET_EXPIRY", expiresAt: isoDate }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("err", json?.message || "Gagal memperbarui masa aktif.");
        return;
      }
      setSub(json.subscription);
      if (json.subscription?.expiresAt) {
        setManualExpiry(new Date(json.subscription.expiresAt).toISOString().slice(0, 10));
      } else {
        setManualExpiry("");
      }
      showToast("ok", json.message);
    } catch {
      showToast("err", "Gagal menghubungi server.");
    } finally {
      setSavingExpiry(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
    } catch {
      alert(`Salin manual: ${text}`);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-16">
      {/* Top Dark Console Header */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-indigo-600 flex items-center justify-center shrink-0">
              <Terminal className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 block">
                Developer Access (Di Atas Owner)
              </span>
              <h1 className="text-sm sm:text-base font-black text-white truncate">
                Gigin&apos;s Business Centre — Lisensi &amp; Subscription
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/hub"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition"
            >
              <Building2 className="w-3.5 h-3.5 text-indigo-400" />
              Portal Owner
            </Link>
            <Link
              href="/b/apotik-tamansari/pos"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition"
            >
              <Store className="w-3.5 h-3.5 text-emerald-400" />
              POS Apotik
            </Link>
            <button
              type="button"
              onClick={loadData}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
              title="Muat ulang"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-xs font-semibold text-rose-200 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {toast && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              toast.type === "ok"
                ? "bg-emerald-950/70 border-emerald-500/40 text-emerald-200"
                : "bg-rose-950/70 border-rose-500/40 text-rose-200"
            }`}
          >
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} className="text-[11px] font-bold underline">
              Tutup
            </button>
          </div>
        )}

        {/* Quick Business Access Strip */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-semibold mr-1">Akses Cepat Unit Bisnis:</span>
          {[
            { href: "/hub", label: "Portal Owner (/hub)" },
            { href: "/hub/subscription", label: "Lihat Halaman Token Owner" },
            { href: "/b/apotik-tamansari/dashboard", label: "Apotik Tamansari" },
            { href: "/b/toko-mainan-pasar-lelea/dashboard", label: "Toko Mainan" },
            { href: "/b/toko-plastik/dashboard", label: "Toko Plastik" },
          ].map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-medium transition"
            >
              {l.label}
            </Link>
          ))}
        </div>

        {/* Master Toggle & Live Status */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-7 bg-slate-900 border-slate-800 text-slate-100">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-black text-white flex items-center gap-2">
                    {sub?.enabled ? (
                      sub.isExpired ? (
                        <ShieldAlert className="w-5 h-5 text-rose-400" />
                      ) : (
                        <ShieldCheck className="w-5 h-5 text-emerald-400" />
                      )
                    ) : (
                      <Power className="w-5 h-5 text-slate-400" />
                    )}
                    Status Fitur Token Akses (Subscription Gate)
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-400 mt-1">
                    Jika <strong>Nonaktif</strong>, Owner tetap bebas mengakses bisnis tanpa token. Jika <strong>Aktif</strong>, Owner wajib mengisi token valid agar web bisa digunakan.
                  </CardDescription>
                </div>

                <Button
                  type="button"
                  disabled={toggling || loading || !sub}
                  onClick={handleToggleEnabled}
                  className={`font-bold text-xs px-4 ${
                    sub?.enabled
                      ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                      : "bg-slate-700 hover:bg-slate-600 text-white"
                  }`}
                >
                  {toggling ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Power className="w-4 h-4 mr-1.5" />
                  )}
                  {sub?.enabled ? "AKTIF (Klik untuk Matikan)" : "NONAKTIF (Klik untuk Aktifkan)"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Mode Token</span>
                <span className={`font-black text-sm mt-0.5 block ${sub?.enabled ? "text-cyan-400" : "text-slate-300"}`}>
                  {sub?.enabled ? "WAJIB" : "BEBAS"}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Status Owner</span>
                <span
                  className={`font-black text-sm mt-0.5 block ${
                    !sub?.enabled
                      ? "text-emerald-400"
                      : sub.isLocked
                      ? "text-rose-400"
                      : sub.isInGracePeriod
                      ? "text-amber-400"
                      : sub.shouldShowReminder
                      ? "text-amber-300"
                      : "text-emerald-400"
                  }`}
                >
                  {!sub?.enabled
                    ? "Akses Bebas"
                    : sub.isLocked
                    ? "TERKUNCI"
                    : sub.isInGracePeriod
                    ? `TENGGANG (${sub.graceHoursRemaining}j)`
                    : sub.shouldShowReminder
                    ? `H-${sub.daysRemaining} (REMINDER)`
                    : "AKTIF"}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Sisa Hari</span>
                <span className="font-mono font-black text-sm text-white mt-0.5 block">
                  {sub?.daysRemaining ?? 0} hari
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Token Belum Pakai</span>
                <span className="font-mono font-black text-sm text-amber-400 mt-0.5 block">
                  {counts.unused}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Manual Expiry Adjust Card */}
          <Card className="lg:col-span-5 bg-slate-900 border-slate-800 text-slate-100">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold text-white flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-cyan-400" />
                Masa Aktif Saat Ini
              </CardTitle>
              <CardDescription className="text-xs text-slate-400">
                Berakhir: <strong className="text-white font-mono">{sub?.expiresAt ? formatWib(sub.expiresAt) : "Belum pernah diaktivasi"}</strong>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex gap-2">
                <Input
                  type="date"
                  value={manualExpiry}
                  onChange={(e) => setManualExpiry(e.target.value)}
                  className="bg-slate-950 border-slate-700 text-white font-mono text-xs h-9"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={savingExpiry || !manualExpiry}
                  onClick={() => handleSetExpiry(`${manualExpiry}T23:59:59.000+07:00`)}
                  className="bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold shrink-0"
                >
                  Atur Tanggal
                </Button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Token terakhir: <code className="text-slate-200">{sub?.lastTokenMasked || "-"}</code></span>
                <button
                  type="button"
                  disabled={savingExpiry}
                  onClick={() => {
                    if (window.confirm("Kosongkan masa aktif (Owner langsung terhitung expired bila mode token AKTIF)?")) {
                      handleSetExpiry(null);
                    }
                  }}
                  className="text-rose-400 hover:text-rose-300 font-semibold underline"
                >
                  Reset / Expired-kan
                </button>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Incoming Owner Payment Proofs (Approve -> Auto-Generate Token / Reject) */}
        <DevPaymentProofsPanel
          onTokenIssued={loadData}
          onToast={showToast}
        />

        {/* One-time Freshly Generated Token Display */}
        {freshTokens.length > 0 && (
          <Card className="bg-emerald-950/50 border-emerald-500/50 text-emerald-100">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-black text-emerald-300 flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                Token Baru Berhasil Dibuat — SALIN SEKARANG!
              </CardTitle>
              <CardDescription className="text-xs text-emerald-200/80">
                Demi keamanan, kode token penuh hanya ditampilkan sekali (di database hanya tersimpan hash SHA-256).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {freshTokens.map((ft) => (
                <div
                  key={ft.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-950/80 border border-emerald-500/40"
                >
                  <div>
                    <code className="text-base sm:text-lg font-mono font-black tracking-wider text-emerald-300">
                      {ft.code}
                    </code>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Durasi: <b>{ft.durationDays} hari</b>
                      {ft.notes ? ` • ${ft.notes}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleCopy(ft.id, ft.code)}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                  >
                    {copiedId === ft.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 mr-1" /> Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 mr-1" /> Salin Token
                      </>
                    )}
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Generator + QRIS Upload */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Token Generator */}
          <Card className="lg:col-span-5 bg-slate-900 border-slate-800 text-slate-100">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                Generate Token Akses (Subscription)
              </CardTitle>
              <CardDescription className="text-xs text-slate-400">
                Default 30 hari (1 bulan) terhitung sejak token diaktifkan Owner (atau ditambah ke sisa hari jika masih aktif).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleGenerateTokens} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-300 font-semibold block mb-1">Durasi (Hari)</label>
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={durationDays}
                      onChange={(e) => setDurationDays(Number(e.target.value) || 30)}
                      className="bg-slate-950 border-slate-700 text-white font-mono h-9"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold block mb-1">Jumlah Token</label>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={genCount}
                      onChange={(e) => setGenCount(Number(e.target.value) || 1)}
                      className="bg-slate-950 border-slate-700 text-white font-mono h-9"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-slate-300 font-semibold block mb-1">Catatan (Opsional)</label>
                  <Input
                    value={genNotes}
                    onChange={(e) => setGenNotes(e.target.value)}
                    placeholder="Mis. Perpanjangan Januari 2027"
                    className="bg-slate-950 border-slate-700 text-white h-9"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={generating}
                  className="w-full bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-bold text-xs h-10"
                >
                  {generating ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      Membuat Token...
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4 mr-1.5" />
                      Generate {genCount} Token ({durationDays} Hari)
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* QRIS & Billing Config */}
          <Card className="lg:col-span-7 bg-slate-900 border-slate-800 text-slate-100">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-white flex items-center gap-2">
                <QrCode className="w-4 h-4 text-purple-400" />
                Upload QRIS Pembayaran Langganan (Otomatis &lt; 1 MB)
              </CardTitle>
              <CardDescription className="text-xs text-slate-400">
                QRIS ini ditampilkan di halaman <strong>Token &amp; Langganan</strong> pada portal Owner (`/hub/subscription`).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-12 gap-4 text-xs">
              <div className="sm:col-span-5 flex flex-col items-center gap-2.5">
                <div className="w-44 h-44 rounded-xl bg-white border border-slate-700 flex items-center justify-center overflow-hidden p-2">
                  {qrisPreview ? (
                    <img src={qrisPreview} alt="QRIS Pembayaran Developer" className="max-w-full max-h-full object-contain" />
                  ) : (
                    <div className="text-center text-slate-400 p-3">
                      <QrCode className="w-10 h-10 mx-auto mb-1 text-slate-300" />
                      <span className="text-[10px]">Belum ada QRIS</span>
                    </div>
                  )}
                </div>

                <input
                  ref={qrisFileRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleQrisFile(e.target.files?.[0])}
                  className="hidden"
                />
                <input
                  ref={qrisCamRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleQrisFile(e.target.files?.[0])}
                  className="hidden"
                />

                <div className="flex flex-wrap justify-center gap-1.5 w-full">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => qrisFileRef.current?.click()}
                    className="bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold h-8"
                  >
                    <Upload className="w-3.5 h-3.5 mr-1" />
                    Upload
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => qrisCamRef.current?.click()}
                    className="border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] h-8"
                  >
                    <Camera className="w-3.5 h-3.5 mr-1" />
                    Kamera
                  </Button>
                  {qrisPreview && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setQrisPreview("")}
                      className="border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 text-[11px] h-8 px-2"
                      title="Hapus QRIS"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="sm:col-span-7 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-300 font-semibold block mb-1">
                      1 Bulan (30 Hr) — Harga Normal (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="1000"
                      value={originalPriceRupiah}
                      onChange={(e) => setOriginalPriceRupiah(Number(e.target.value) || 0)}
                      className="bg-slate-950 border-slate-700 text-slate-300 font-mono h-9"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold block mb-1">
                      1 Bulan (30 Hr) — Harga Promo (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="1000"
                      value={priceRupiah}
                      onChange={(e) => setPriceRupiah(Number(e.target.value) || 0)}
                      className="bg-slate-950 border-emerald-600/60 text-emerald-300 font-mono font-bold h-9"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold block mb-1">
                      1 Tahun (365 Hr) — Harga Normal (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="1000"
                      value={yearlyOriginalPriceRupiah}
                      onChange={(e) => setYearlyOriginalPriceRupiah(Number(e.target.value) || 0)}
                      className="bg-slate-950 border-slate-700 text-slate-300 font-mono h-9"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold block mb-1">
                      1 Tahun (365 Hr) — Harga Promo (Rp)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step="1000"
                      value={yearlyPriceRupiah}
                      onChange={(e) => setYearlyPriceRupiah(Number(e.target.value) || 0)}
                      className="bg-slate-950 border-amber-500/60 text-amber-300 font-mono font-bold h-9"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex flex-col items-start leading-tight">
                      <span className="text-[10px] text-amber-400 font-bold mb-0.5">1 Bulan • 30 Hari</span>
                      {originalPriceRupiah > priceRupiah && (
                        <span className="text-[10px] text-slate-400 line-through font-mono leading-none">
                          {formatRupiah(originalPriceRupiah)}
                        </span>
                      )}
                      <span className="text-sm font-black text-emerald-400 font-mono leading-tight mt-0.5">
                        {formatRupiah(priceRupiah)}
                      </span>
                    </div>
                    {originalPriceRupiah > priceRupiah && (
                      <Badge className="bg-amber-500 text-slate-950 text-[9px] font-bold">
                        PROMO
                      </Badge>
                    )}
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex flex-col items-start leading-tight">
                      <span className="text-[10px] text-amber-400 font-bold mb-0.5">1 Tahun • 365 Hari</span>
                      {yearlyOriginalPriceRupiah > yearlyPriceRupiah && (
                        <span className="text-[10px] text-slate-400 line-through font-mono leading-none">
                          {formatRupiah(yearlyOriginalPriceRupiah)}
                        </span>
                      )}
                      <span className="text-sm font-black text-emerald-400 font-mono leading-tight mt-0.5">
                        {formatRupiah(yearlyPriceRupiah)}
                      </span>
                    </div>
                    {yearlyOriginalPriceRupiah > yearlyPriceRupiah && (
                      <Badge className="bg-amber-500 text-slate-950 text-[9px] font-bold">
                        PROMO
                      </Badge>
                    )}
                  </div>
                </div>
                <div>
                  <label className="text-slate-300 font-semibold block mb-1">
                    No. WhatsApp Konfirmasi Developer
                  </label>
                  <Input
                    value={whatsappContact}
                    onChange={(e) => setWhatsappContact(e.target.value)}
                    placeholder="Contoh: 081234567890"
                    className="bg-slate-950 border-slate-700 text-white font-mono h-9"
                  />
                </div>
                <div>
                  <label className="text-slate-300 font-semibold block mb-1">
                    Instruksi Pembayaran
                  </label>
                  <textarea
                    rows={2}
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    className="w-full p-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs resize-none focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>
                <Button
                  type="button"
                  disabled={savingConfig}
                  onClick={handleSaveConfig}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-9"
                >
                  {savingConfig ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 mr-1.5" />
                      Simpan Pengaturan QRIS
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Token History Table */}
        <Card className="bg-slate-900 border-slate-800 text-slate-100">
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-white">
                Riwayat Token Akses ({counts.total})
              </CardTitle>
              <CardDescription className="text-xs text-slate-400">
                Belum dipakai: {counts.unused} &bull; Terpakai: {counts.redeemed} &bull; Dicabut: {counts.revoked}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="bg-slate-950/70 border-y border-slate-800 text-[10px] uppercase text-slate-400 font-semibold">
                <tr>
                  <th className="p-3">Token (Masked)</th>
                  <th className="p-3">Durasi</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Catatan</th>
                  <th className="p-3">Dipakai Oleh &amp; Waktu</th>
                  <th className="p-3">Masa Berlaku</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {tokens.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      Belum ada token akses yang dibuat.
                    </td>
                  </tr>
                ) : (
                  tokens.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono font-bold text-cyan-300 whitespace-nowrap">
                        {t.codeMasked}
                      </td>
                      <td className="p-3 font-mono whitespace-nowrap">{t.durationDays} hr</td>
                      <td className="p-3 whitespace-nowrap">
                        {t.status === "UNUSED" ? (
                          <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px]">
                            BELUM DIPAKAI
                          </Badge>
                        ) : t.status === "REDEEMED" ? (
                          <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px]">
                            TERPAKAI
                          </Badge>
                        ) : (
                          <Badge className="bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px]">
                            DICABUT
                          </Badge>
                        )}
                      </td>
                      <td className="p-3 text-slate-300 max-w-[180px] truncate">{t.notes || "-"}</td>
                      <td className="p-3 text-slate-300 whitespace-nowrap">
                        {t.redeemedAt ? (
                          <div>
                            <div className="font-semibold text-white">{t.redeemedByName || "Owner"}</div>
                            <div className="text-[10px] text-slate-400">{formatWib(t.redeemedAt)}</div>
                          </div>
                        ) : (
                          <span className="text-slate-500">Dibuat {formatWib(t.createdAt)}</span>
                        )}
                      </td>
                      <td className="p-3 text-[11px] font-mono text-slate-300 whitespace-nowrap">
                        {t.periodEnd ? formatWib(t.periodEnd) : "-"}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        {t.status === "UNUSED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleRevoke(t.id)}
                            className="h-7 px-2.5 text-[11px] border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300"
                          >
                            <Ban className="w-3 h-3 mr-1" />
                            Cabut
                          </Button>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
