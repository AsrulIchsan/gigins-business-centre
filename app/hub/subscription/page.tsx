"use client";

/**
 * /hub/subscription/page.tsx
 * Menu "Token & Langganan" untuk OWNER di samping "Login & Audit Logs".
 * - Status masa aktif, reminder H-3, dan masa tenggang 1 hari
 * - Pembayaran perpanjangan via QRIS Developer
 * - Upload / ambil foto bukti transfer (< 1 MB) -> verifikasi Developer -> auto-terima token baru
 * - Form input token akses (+30 hari) & tombol 1-klik aktifkan token yang sudah disetujui
 */

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  KeyRound,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  Phone,
  ArrowRight,
  CalendarClock,
  Upload,
  Camera,
  Receipt,
  Copy,
  Check,
  Clock,
  Eye,
  X,
  Send,
} from "lucide-react";
import { HubHeader } from "@/components/hub/hub-header";
import { compressProductImage } from "@/lib/image-compress";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface SubscriptionInfo {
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
  originalPriceRupiah?: number;
  priceRupiah: number;
  yearlyOriginalPriceRupiah?: number;
  yearlyPriceRupiah?: number;
  hasQris: boolean;
  qrisImageUrl: string;
  paymentNote: string;
  whatsappContact: string;
}

interface OwnerProofItem {
  id: string;
  amountRupiah: number;
  proofSizeBytes: number;
  notes: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewedAt: string | null;
  reviewNotes: string | null;
  issuedTokenCode: string | null;
  issuedTokenStatus: "UNUSED" | "REDEEMED" | "REVOKED" | null;
  issuedDuration: number;
  createdAt: string;
  imageUrl: string | null;
}

function formatWib(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return (
    d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) + " WIB"
  );
}

function toWaHref(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  const normalized = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

function SubscriptionContent() {
  const searchParams = useSearchParams();
  const isExpiredRedirect = searchParams.get("expired") === "1";

  const proofFileRef = useRef<HTMLInputElement | null>(null);
  const proofCamRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [proofs, setProofs] = useState<OwnerProofItem[]>([]);
  const [tokenInput, setTokenInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Package & proof upload form
  const [selectedPlan, setSelectedPlan] = useState<"MONTHLY" | "YEARLY">("MONTHLY");
  const [proofPreview, setProofPreview] = useState("");
  const [proofMeta, setProofMeta] = useState<{ origKb: number; compKb: number } | null>(null);
  const [proofNotes, setProofNotes] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [zoomUrl, setZoomUrl] = useState<string | null>(null);

  const monthlyOriginal = Number(sub?.originalPriceRupiah ?? 749000);
  const monthlyPromo = Number(sub?.priceRupiah ?? 499000);
  const yearlyOriginal = Number(sub?.yearlyOriginalPriceRupiah ?? 7499000);
  const yearlyPromo = Number(sub?.yearlyPriceRupiah ?? 4999000);

  const activePackage =
    selectedPlan === "YEARLY"
      ? {
          plan: "YEARLY" as const,
          label: "1 Tahun",
          days: 365,
          original: yearlyOriginal,
          promo: yearlyPromo,
        }
      : {
          plan: "MONTHLY" as const,
          label: "1 Bulan",
          days: 30,
          original: monthlyOriginal,
          promo: monthlyPromo,
        };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [statusRes, proofsRes] = await Promise.all([
        fetch("/api/subscription/status", { cache: "no-store" }),
        fetch("/api/subscription/proofs", { cache: "no-store" }),
      ]);
      const data = await statusRes.json().catch(() => null);
      if (statusRes.ok && data?.success) {
        setSub(data.subscription);
      }
      const pData = await proofsRes.json().catch(() => null);
      if (proofsRes.ok && pData?.success && Array.isArray(pData.proofs)) {
        setProofs(pData.proofs);
      }
    } catch {
      setFeedback({ type: "err", text: "Gagal memeriksa status langganan." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const redeemCode = async (rawCode: string) => {
    if (!rawCode.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/subscription/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: rawCode.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setFeedback({ type: "err", text: json?.message || "Gagal mengaktifkan token." });
        return;
      }
      setSub(json.subscription);
      setTokenInput("");
      setFeedback({ type: "ok", text: json.message || "Token akses berhasil diaktifkan!" });
      await loadAll();
    } catch {
      setFeedback({ type: "err", text: "Koneksi gagal saat memverifikasi token." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleProofFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const { dataUrl, sizeBytes, originalBytes } = await compressProductImage(file, 850 * 1024);
      setProofPreview(dataUrl);
      setProofMeta({
        origKb: Math.round(originalBytes / 1024),
        compKb: Math.round(sizeBytes / 1024),
      });
    } catch (err: any) {
      setFeedback({ type: "err", text: err?.message || "Gagal memproses foto bukti transfer." });
    } finally {
      if (proofFileRef.current) proofFileRef.current.value = "";
      if (proofCamRef.current) proofCamRef.current.value = "";
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadingProof(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/subscription/proofs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: activePackage.plan,
          proofDataUrl: proofPreview || "",
          notes: proofNotes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setFeedback({ type: "err", text: json?.message || "Gagal mengirim bukti transfer." });
        return;
      }
      setProofPreview("");
      setProofMeta(null);
      setProofNotes("");
      setFeedback({ type: "ok", text: json.message });
      await loadAll();
    } catch {
      setFeedback({ type: "err", text: "Koneksi gagal saat mengirim bukti transfer." });
    } finally {
      setUploadingProof(false);
    }
  };

  const handleCopy = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
    } catch {
      alert(`Salin manual: ${code}`);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <HubHeader />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Page Heading */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center gap-2">
              <KeyRound className="w-6 h-6 text-indigo-600" />
              Token Akses &amp; Langganan
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Scan QRIS, kirim foto bukti transfer untuk diverifikasi Developer, terima token otomatis, dan aktifkan masa berlaku 30 hari.
            </p>
          </div>
          {sub && !sub.isLocked && (
            <Link href="/hub">
              <Button variant="outline" size="sm" className="text-xs font-bold">
                Kembali ke Portal Bisnis <ArrowRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </Link>
          )}
        </div>

        {/* Dynamic Status Banners */}
        {(isExpiredRedirect || sub?.isLocked) && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-black text-sm">Akses Unit Bisnis Terkunci (Masa Tenggang Berakhir)</p>
              <p className="mt-0.5 leading-relaxed">
                Masa aktif dan masa tenggang 1 hari telah berakhir. Silakan scan QRIS, kirim foto bukti transfer di bawah, lalu aktifkan token yang otomatis dikirim setelah disetujui Developer.
              </p>
            </div>
          </div>
        )}

        {sub?.isInGracePeriod && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-black text-sm">
                Masa Tenggang 1 Hari Aktif (Sisa ±{sub.graceHoursRemaining} Jam)
              </p>
              <p className="mt-0.5 leading-relaxed">
                Masa aktif langganan telah lewat, namun seluruh unit bisnis <strong>masih bisa diakses sementara</strong> hingga{" "}
                <b>{formatWib(sub.graceUntil)}</b> agar Anda dapat menyelesaikan pembayaran dan mengaktifkan token baru.
              </p>
            </div>
          </div>
        )}

        {sub?.isActive && sub?.shouldShowReminder && (
          <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm">
                Pengingat: Langganan Berakhir dalam {sub.daysRemaining} Hari
              </p>
              <p className="mt-0.5">
                Masa aktif berakhir pada <b>{formatWib(sub.expiresAt)}</b>. Perpanjang sekarang agar operasional tidak terganggu (sisa hari akan otomatis ditambahkan!).
              </p>
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`p-4 rounded-xl border text-xs flex items-center gap-2.5 ${
              feedback.type === "ok"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-rose-50 border-rose-300 text-rose-900"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span className="font-semibold">{feedback.text}</span>
          </div>
        )}

        {/* Status Summary Card */}
        <Card className="bg-white border-slate-200">
          <CardContent className="p-5">
            {loading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                Memeriksa status langganan...
              </div>
            ) : sub ? (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Status Layanan</span>
                  {!sub.enabled ? (
                    <Badge className="mt-1 bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold">
                      Akses Bebas (Nonaktif)
                    </Badge>
                  ) : sub.isLocked ? (
                    <Badge className="mt-1 bg-rose-600 text-white text-xs font-bold">
                      TERKUNCI
                    </Badge>
                  ) : sub.isInGracePeriod ? (
                    <Badge className="mt-1 bg-amber-500 text-white text-xs font-bold">
                      MASA TENGGANG
                    </Badge>
                  ) : (
                    <Badge className="mt-1 bg-emerald-600 text-white text-xs font-bold">
                      <ShieldCheck className="w-3.5 h-3.5 mr-1" /> AKTIF
                    </Badge>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Sisa Masa Aktif</span>
                  <span className={`text-xl font-black font-mono mt-0.5 block ${sub.isLocked ? "text-rose-600" : sub.isInGracePeriod ? "text-amber-600" : "text-slate-900"}`}>
                    {!sub.enabled
                      ? "Unlimited"
                      : sub.isInGracePeriod
                      ? `${sub.graceHoursRemaining} Jam*`
                      : `${sub.daysRemaining} Hari`}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <CalendarClock className="w-3 h-3" /> Berakhir Pada
                  </span>
                  <span className="text-sm font-bold text-slate-800 mt-1 block">
                    {sub.expiresAt ? formatWib(sub.expiresAt) : !sub.enabled ? "Tidak dibatasi saat ini" : "Belum pernah diaktivasi"}
                  </span>
                  {sub.isInGracePeriod && sub.graceUntil && (
                    <span className="text-[10px] text-amber-700 font-semibold block mt-0.5">
                      *Batas masa tenggang 1 hari: {formatWib(sub.graceUntil)}
                    </span>
                  )}
                  {sub.lastTokenMasked && (
                    <span className="text-[10px] text-slate-400 font-mono block mt-0.5">
                      Token terakhir: {sub.lastTokenMasked}
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Beli / Request Token Perpanjangan (QRIS) — 2 Paket Durasi */}
        <Card className="bg-white border-slate-200 shadow-xs">
          <CardHeader className="pb-4">
            <CardTitle className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <QrCode className="w-5 h-5 text-slate-800" />
              Beli / Request Token Perpanjangan (QRIS)
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm text-slate-500 mt-1">
              Pilih paket durasi, bayar sesuai nominal via QRIS, unggah bukti pembayaran, lalu Developer akan menyetujui dan meng-generate token akses Anda secara otomatis.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* 2 Selectable Duration Package Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                {
                  key: "MONTHLY" as const,
                  title: "1 Bulan",
                  durationLabel: "30 Hari",
                  original: monthlyOriginal,
                  promo: monthlyPromo,
                },
                {
                  key: "YEARLY" as const,
                  title: "1 Tahun",
                  durationLabel: "365 Hari",
                  original: yearlyOriginal,
                  promo: yearlyPromo,
                },
              ].map((pkg) => {
                const isSelected = selectedPlan === pkg.key;
                const hasPromo = pkg.original > pkg.promo;
                return (
                  <button
                    key={pkg.key}
                    type="button"
                    onClick={() => setSelectedPlan(pkg.key)}
                    className={`w-full text-left rounded-2xl border p-4 sm:p-5 transition-all relative ${
                      isSelected
                        ? "bg-[#0c1d31] text-white border-[#0c1d31] shadow-md"
                        : "bg-white text-slate-900 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`text-xs font-bold block ${
                            isSelected ? "text-amber-400" : "text-slate-500"
                          }`}
                        >
                          {pkg.title}
                        </span>
                        <span className="text-lg sm:text-xl font-black tracking-tight block mt-0.5">
                          {pkg.durationLabel}
                        </span>
                      </div>
                      {hasPromo && (
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full tracking-wide ${
                            isSelected
                              ? "bg-amber-600/40 text-amber-300 border border-amber-500/40"
                              : "bg-amber-100 text-amber-800 border border-amber-200"
                          }`}
                        >
                          PROMO
                        </span>
                      )}
                    </div>

                    <div className="mt-3.5 leading-tight">
                      {hasPromo && (
                        <span
                          className={`text-xs line-through font-mono block ${
                            isSelected ? "text-slate-400" : "text-slate-400"
                          }`}
                        >
                          {formatRupiah(pkg.original)}
                        </span>
                      )}
                      <span
                        className={`text-lg font-black font-mono block mt-0.5 ${
                          isSelected ? "text-white" : "text-slate-900"
                        }`}
                      >
                        {formatRupiah(pkg.promo)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bottom 2 Columns: Scan QRIS & Optional Proof Upload + Notes */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left: SCAN QRIS PEMBAYARAN */}
              <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 flex flex-col items-center text-center">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                  SCAN QRIS PEMBAYARAN
                </span>
                <div className="mt-1 mb-3.5 leading-tight">
                  {activePackage.original > activePackage.promo && (
                    <span className="text-xs text-slate-400 line-through font-mono block">
                      {formatRupiah(activePackage.original)}
                    </span>
                  )}
                  <span className="text-xl font-black text-slate-900 font-mono block mt-0.5">
                    {formatRupiah(activePackage.promo)}
                  </span>
                </div>

                <div className="w-full max-w-[280px] aspect-[4/3] rounded-2xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden p-4 shadow-2xs">
                  {sub?.qrisImageUrl ? (
                    <img
                      src={sub.qrisImageUrl}
                      alt="QRIS Pembayaran Langganan"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <p className="text-xs text-slate-500 leading-relaxed px-2">
                      Foto QRIS belum diunggah oleh Developer. Anda tetap dapat mengirim request atau menghubungi Developer.
                    </p>
                  )}
                </div>

                {sub?.paymentNote && (
                  <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
                    {sub.paymentNote}
                  </p>
                )}

                {sub?.whatsappContact && (
                  <a
                    href={toWaHref(
                      sub.whatsappContact,
                      `Halo Developer, saya ingin request token ${activePackage.label} (${activePackage.days} Hari — ${formatRupiah(
                        activePackage.promo
                      )}) Gigin's Business Centre.`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Hubungi WhatsApp Developer
                  </a>
                )}
              </div>

              {/* Right: Proof Upload (Optional) + Notes + Submit Button */}
              <form
                onSubmit={handleSubmitProof}
                className="lg:col-span-7 flex flex-col justify-between gap-4 text-xs"
              >
                <div className="space-y-4">
                  <input
                    ref={proofFileRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleProofFile(e.target.files?.[0])}
                    className="hidden"
                  />
                  <input
                    ref={proofCamRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => handleProofFile(e.target.files?.[0])}
                    className="hidden"
                  />

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-800 block">
                      Upload Bukti Pembayaran QRIS (Opsional / Disarankan)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => proofFileRef.current?.click()}
                        className="h-9 rounded-xl border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs"
                      >
                        <Upload className="w-3.5 h-3.5 mr-1.5" />
                        Pilih Foto Bukti
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => proofCamRef.current?.click()}
                        className="h-9 rounded-xl border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs"
                      >
                        <Camera className="w-3.5 h-3.5 mr-1.5" />
                        Ambil Kamera
                      </Button>
                      {proofPreview && (
                        <button
                          type="button"
                          onClick={() => {
                            setProofPreview("");
                            setProofMeta(null);
                          }}
                          className="text-[11px] font-bold text-rose-600 hover:underline px-1"
                        >
                          Hapus Foto
                        </button>
                      )}
                    </div>

                    {proofPreview && (
                      <div className="flex items-center gap-3 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50">
                        <img
                          src={proofPreview}
                          alt="Preview bukti pembayaran"
                          className="w-16 h-16 rounded-lg object-contain bg-white border border-slate-200 shrink-0"
                        />
                        <div className="text-[11px] text-emerald-800 font-semibold">
                          Foto siap dikirim
                          {proofMeta && (
                            <span className="block font-normal text-emerald-700 mt-0.5">
                              Kompres otomatis: {proofMeta.origKb} KB &rarr; {proofMeta.compKb} KB (&lt; 1 MB)
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 block">
                      Catatan untuk Developer (Opsional)
                    </label>
                    <textarea
                      rows={4}
                      value={proofNotes}
                      onChange={(e) => setProofNotes(e.target.value)}
                      placeholder="Contoh: Sudah bayar via BCA Mobile QRIS a.n. ..."
                      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-400 resize-y"
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={uploadingProof}
                  className="w-full h-12 rounded-xl bg-[#d4a84f] hover:bg-[#c3963c] text-slate-950 font-extrabold text-xs sm:text-sm shadow-sm transition-colors"
                >
                  {uploadingProof ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Mengirim Request Token...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4 mr-2" />
                      Kirim Request Token ({activePackage.days} Hari &mdash; {formatRupiah(activePackage.promo)})
                    </>
                  )}
                </Button>
              </form>
            </div>
          </CardContent>
        </Card>

        {/* Manual Token Input Card */}
        <Card className="bg-white border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              Aktivasi Token Akses Manual
            </CardTitle>
            <CardDescription className="text-xs">
              Jika Anda menerima kode token secara langsung atau ingin memasukkan kode token hasil persetujuan, tempelkan di sini.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                redeemCode(tokenInput);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <Input
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                placeholder="GBC-XXXX-XXXX-XXXX-XXXX"
                className="h-10 font-mono text-sm font-bold tracking-wider uppercase flex-1"
                required
              />
              <Button
                type="submit"
                disabled={submitting || !tokenInput.trim()}
                className="h-10 px-5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-xs shrink-0"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    Memverifikasi...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 mr-1.5" />
                    Aktifkan Token
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Payment Proof History & Auto-Generated Tokens */}
        <Card className="bg-white border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">
              Riwayat Bukti Transfer &amp; Token Otomatis ({proofs.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Token baru akan tampil otomatis di sini segera setelah bukti transfer Anda disetujui Developer.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {proofs.length === 0 ? (
              <p className="text-center text-slate-400 py-6 border border-dashed rounded-xl">
                Belum ada bukti transfer yang dikirim.
              </p>
            ) : (
              proofs.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row gap-3"
                >
                  {p.imageUrl ? (
                    <button
                      type="button"
                      onClick={() => setZoomUrl(p.imageUrl!)}
                      className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0"
                      title="Lihat foto bukti transfer"
                    >
                      <img src={p.imageUrl} alt="Bukti transfer" className="w-full h-full object-contain" />
                      <span className="absolute bottom-0.5 right-0.5 p-0.5 rounded bg-slate-900/70 text-white">
                        <Eye className="w-3 h-3" />
                      </span>
                    </button>
                  ) : (
                    <div className="w-20 h-20 rounded-xl border border-dashed border-slate-300 bg-white shrink-0 flex flex-col items-center justify-center text-slate-400 p-1 text-center">
                      <Receipt className="w-5 h-5 mb-0.5 text-slate-300" />
                      <span className="text-[9px] leading-tight">Tanpa Foto</span>
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold font-mono text-slate-900">
                          {formatRupiah(p.amountRupiah)}
                        </span>
                        <span className="text-slate-400 text-[11px] ml-2">
                          {formatWib(p.createdAt)}
                        </span>
                      </div>
                      {p.status === "PENDING" ? (
                        <Badge className="bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                          MENUNGGU VERIFIKASI
                        </Badge>
                      ) : p.status === "APPROVED" ? (
                        <Badge className="bg-emerald-600 text-white text-[10px] font-bold">
                          DISETUJUI (+{p.issuedDuration} HR)
                        </Badge>
                      ) : (
                        <Badge className="bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                          DITOLAK
                        </Badge>
                      )}
                    </div>

                    {p.notes && <p className="text-slate-600 text-[11px]">Catatan: {p.notes}</p>}
                    {p.reviewNotes && (
                      <p className={`text-[11px] font-medium ${p.status === "REJECTED" ? "text-rose-700" : "text-emerald-800"}`}>
                        Balasan Developer: {p.reviewNotes}
                      </p>
                    )}

                    {/* Auto-issued Token Box */}
                    {p.status === "APPROVED" && p.issuedTokenCode && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-2 mt-1">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-emerald-800 block">
                            Token Baru Anda:
                          </span>
                          <code className="font-mono font-black text-sm text-emerald-950 tracking-wider">
                            {p.issuedTokenCode}
                          </code>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopy(p.id, p.issuedTokenCode!)}
                            className="h-8 text-[11px] border-emerald-300 bg-white text-emerald-800"
                          >
                            {copiedId === p.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 mr-1" /> Tersalin
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 mr-1" /> Salin
                              </>
                            )}
                          </Button>
                          {p.issuedTokenStatus === "REDEEMED" ? (
                            <Badge className="bg-slate-800 text-white text-[10px] py-1">
                              Sudah Diaktifkan
                            </Badge>
                          ) : p.issuedTokenStatus === "REVOKED" ? (
                            <Badge className="bg-rose-600 text-white text-[10px] py-1">
                              Dicabut
                            </Badge>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              disabled={submitting}
                              onClick={() => redeemCode(p.issuedTokenCode!)}
                              className="h-8 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                              Aktifkan Sekarang
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </main>

      {/* Lightbox Zoom */}
      {zoomUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setZoomUrl(null)}
        >
          <div className="relative max-w-2xl max-h-[90vh] bg-white rounded-2xl p-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setZoomUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={zoomUrl} alt="Bukti transfer" className="max-w-full max-h-[82vh] object-contain rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
}

export default function HubSubscriptionPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-500">
          Memuat halaman token...
        </div>
      }
    >
      <SubscriptionContent />
    </Suspense>
  );
}
