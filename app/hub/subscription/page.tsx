"use client";

/**
 * /hub/subscription/page.tsx
 * Menu "Token & Langganan" untuk OWNER di samping "Login & Audit Logs".
 * - Menampilkan status masa aktif token akses
 * - Form input kode token akses (+30 hari)
 * - Foto QRIS pembayaran perpanjangan yang diunggah oleh Developer + tombol konfirmasi WhatsApp
 */

import { useState, useEffect, Suspense } from "react";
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
} from "lucide-react";
import { HubHeader } from "@/components/hub/hub-header";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface SubscriptionInfo {
  enabled: boolean;
  expiresAt: string | null;
  isActive: boolean;
  isExpired: boolean;
  daysRemaining: number;
  lastActivatedAt: string | null;
  lastTokenMasked: string | null;
  priceRupiah: number;
  hasQris: boolean;
  qrisImageUrl: string;
  paymentNote: string;
  whatsappContact: string;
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

  const [loading, setLoading] = useState(true);
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/subscription/status", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSub(data.subscription);
      }
    } catch {
      setFeedback({ type: "err", text: "Gagal memeriksa status langganan." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/subscription/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: tokenInput.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setFeedback({ type: "err", text: json?.message || "Gagal mengaktifkan token." });
        return;
      }
      setSub(json.subscription);
      setTokenInput("");
      setFeedback({ type: "ok", text: json.message || "Token akses berhasil diaktifkan!" });
    } catch {
      setFeedback({ type: "err", text: "Koneksi gagal saat memverifikasi token." });
    } finally {
      setSubmitting(false);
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
              Pantau masa aktif lisensi sistem, lakukan pembayaran perpanjangan via QRIS, dan masukkan token akses bulanan (30 hari).
            </p>
          </div>
          {sub && !sub.isExpired && (
            <Link href="/hub">
              <Button variant="outline" size="sm" className="text-xs font-bold">
                Kembali ke Portal Bisnis <ArrowRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </Link>
          )}
        </div>

        {(isExpiredRedirect || sub?.isExpired) && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-black text-sm">Akses Unit Bisnis Sementara Terkunci</p>
              <p className="mt-0.5 leading-relaxed">
                Masa aktif token akses Anda telah berakhir. Silakan scan QRIS di bawah untuk perpanjangan 30 hari, minta kode token dari Developer, lalu aktifkan token di kolom input untuk langsung membuka kembali seluruh akses bisnis.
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
                      Akses Bebas (Token Nonaktif)
                    </Badge>
                  ) : sub.isExpired ? (
                    <Badge className="mt-1 bg-rose-600 text-white text-xs font-bold">
                      EXPIRED / TERKUNCI
                    </Badge>
                  ) : (
                    <Badge className="mt-1 bg-emerald-600 text-white text-xs font-bold">
                      <ShieldCheck className="w-3.5 h-3.5 mr-1" /> AKTIF
                    </Badge>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Sisa Masa Aktif</span>
                  <span className={`text-xl font-black font-mono mt-0.5 block ${sub.isExpired ? "text-rose-600" : "text-slate-900"}`}>
                    {!sub.enabled ? "Unlimited" : `${sub.daysRemaining} Hari`}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <CalendarClock className="w-3 h-3" /> Berakhir Pada
                  </span>
                  <span className="text-sm font-bold text-slate-800 mt-1 block">
                    {sub.expiresAt ? formatWib(sub.expiresAt) : !sub.enabled ? "Tidak dibatasi saat ini" : "Belum pernah diaktivasi"}
                  </span>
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

        {/* Input Token & QRIS Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Redeem Token Form */}
          <Card className="lg:col-span-6 bg-white border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600" />
                Input Token Akses (Perpanjangan +30 Hari)
              </CardTitle>
              <CardDescription className="text-xs">
                Masukkan kode token dari Developer. Masa berlaku dihitung 30 hari sejak diaktifkan (atau ditambahkan ke sisa hari yang masih aktif).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRedeem} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1.5">
                    Kode Token Akses
                  </label>
                  <Input
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                    placeholder="GBC-XXXX-XXXX-XXXX-XXXX"
                    className="h-11 font-mono text-sm font-bold tracking-wider uppercase text-center border-indigo-200 focus-visible:ring-indigo-500"
                    required
                  />
                </div>

                <Button
                  type="submit"
                  disabled={submitting || !tokenInput.trim()}
                  className="w-full h-11 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-xs shadow-md"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      Memverifikasi Token...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 mr-1.5" />
                      Aktifkan Token Akses
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* QRIS Payment Card */}
          <Card className="lg:col-span-6 bg-white border-purple-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-purple-600" />
                Pembayaran Perpanjangan via QRIS
              </CardTitle>
              <CardDescription className="text-xs">
                Nominal langganan 30 hari:{" "}
                <strong className="text-purple-800 font-mono">
                  {formatRupiah(sub?.priceRupiah || 0)}
                </strong>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-center">
              <div className="mx-auto w-56 h-56 rounded-2xl bg-slate-50 border border-purple-200 flex items-center justify-center overflow-hidden p-3 shadow-xs">
                {sub?.qrisImageUrl ? (
                  <img
                    src={sub.qrisImageUrl}
                    alt="QRIS Pembayaran Langganan"
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <div className="text-slate-400 space-y-1">
                    <QrCode className="w-12 h-12 mx-auto text-slate-300" />
                    <p className="text-[11px] font-medium">
                      QRIS belum diunggah oleh Developer
                    </p>
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {sub?.paymentNote || "Scan QRIS di atas lalu konfirmasi ke Developer untuk menerima token akses 30 hari."}
              </p>

              {sub?.whatsappContact && (
                <a
                  href={toWaHref(
                    sub.whatsappContact,
                    `Halo Developer, saya ingin konfirmasi pembayaran perpanjangan subscription Gigin's Business Centre (${formatRupiah(
                      sub.priceRupiah || 0
                    )}) untuk mendapatkan token akses 30 hari.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                >
                  <Phone className="w-4 h-4" />
                  Kirim Bukti Transfer via WhatsApp
                </a>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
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
