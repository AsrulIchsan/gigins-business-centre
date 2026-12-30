"use client";

import React, { useState } from "react";
import {
  MessageSquare,
  Send,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function DailyWaReportButton({ businessSlug }: { businessSlug: string }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayJakarta);
  const [phone, setPhone] = useState("");
  const [previewText, setPreviewText] = useState("");
  const [waMeUrl, setWaMeUrl] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "err" | "warn"; text: string } | null>(null);

  const loadPreview = async (targetDate: string) => {
    setLoadingPreview(true);
    setStatus(null);
    try {
      const res = await fetch(
        `/api/wa/daily-report?businessSlug=${encodeURIComponent(businessSlug)}&date=${encodeURIComponent(targetDate)}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setStatus({ type: "err", text: data?.message || "Gagal memuat ringkasan harian." });
        return;
      }
      setPreviewText(data.text || "");
      setWaMeUrl(data.waMeUrl || "");
      if (data.ownerPhone && !phone) setPhone(data.ownerPhone);
    } catch {
      setStatus({ type: "err", text: "Gagal menghubungi server." });
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleOpen = () => {
    setOpen(true);
    loadPreview(date);
  };

  const handleSend = async () => {
    if (!phone.trim()) {
      setStatus({ type: "err", text: "Masukkan nomor WhatsApp Owner terlebih dahulu." });
      return;
    }
    setSending(true);
    setStatus(null);
    try {
      const res = await fetch("/api/wa/daily-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessSlug, date, phone: phone.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (json?.waMeUrl) setWaMeUrl(json.waMeUrl);
      if (res.ok && json?.success) {
        setStatus({ type: "ok", text: json.message || "Laporan harian terkirim ke WA Owner!" });
      } else {
        setStatus({
          type: json?.status === "MANUAL" ? "warn" : "err",
          text: json?.message || "Gateway belum aktif — klik Buka di WhatsApp.",
        });
      }
    } catch {
      setStatus({ type: "err", text: "Gagal mengirim laporan harian." });
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(previewText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const cleanPhone = phone.replace(/\D/g, "");
  const fallbackWaHref = cleanPhone
    ? `https://wa.me/${cleanPhone.startsWith("0") ? "62" + cleanPhone.slice(1) : cleanPhone}?text=${encodeURIComponent(previewText)}`
    : waMeUrl;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleOpen}
        className="text-xs font-bold h-9 border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100"
      >
        <MessageSquare className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
        Kirim Laporan WA
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onClose={() => setOpen(false)} className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessageSquare className="h-4 w-4 text-emerald-600" />
              Kirim Laporan Keuangan Harian ke WhatsApp
            </DialogTitle>
            <DialogDescription className="text-xs">
              Ringkasan dihitung langsung dari data riil (Omset, HPP FIFO, Beban Operasional, Laba Bersih &amp; Produk Terlaris).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tanggal Laporan</label>
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    loadPreview(e.target.value);
                  }}
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">No. WA Tujuan (Owner)</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="081234567890"
                  className="h-9 font-mono text-xs"
                />
              </div>
            </div>

            {status && (
              <div
                className={`p-2.5 rounded-lg border flex items-center gap-2 ${
                  status.type === "ok"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : status.type === "warn"
                    ? "bg-amber-50 border-amber-200 text-amber-900"
                    : "bg-rose-50 border-rose-200 text-rose-900"
                }`}
              >
                {status.type === "ok" ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span>{status.text}</span>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-slate-700">Preview Pesan WhatsApp</label>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Tersalin" : "Salin Teks"}
                </button>
              </div>
              {loadingPreview ? (
                <div className="py-10 text-center text-slate-400 border rounded-xl bg-slate-50">
                  <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1 text-emerald-600" />
                  Menyusun laporan riil...
                </div>
              ) : (
                <pre className="p-3 rounded-xl border bg-emerald-50/50 border-emerald-200 text-[11px] font-mono whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto text-slate-800">
                  {previewText || "-"}
                </pre>
              )}
            </div>
          </div>

          <DialogFooter className="flex flex-wrap gap-2 pt-2">
            {fallbackWaHref && previewText && (
              <a
                href={fallbackWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 text-xs font-bold"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Buka WA (Manual)
              </a>
            )}
            <Button
              type="button"
              disabled={sending || loadingPreview || !previewText}
              onClick={handleSend}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold h-9"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5 mr-1.5" />
              )}
              Kirim via Gateway WA
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
