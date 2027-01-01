"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Receipt,
  CheckCircle2,
  XCircle,
  Loader2,
  Eye,
  Clock,
  KeyRound,
  X,
  RefreshCw,
} from "lucide-react";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface DevProofItem {
  id: string;
  submittedByName: string;
  amountRupiah: number;
  proofSizeBytes: number;
  notes: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewedAt: string | null;
  reviewNotes: string | null;
  issuedTokenId: string | null;
  issuedTokenCode: string | null;
  issuedTokenMasked: string | null;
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
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) + " WIB"
  );
}

export function DevPaymentProofsPanel({
  onTokenIssued,
  onToast,
}: {
  onTokenIssued: () => void;
  onToast: (type: "ok" | "err", text: string) => void;
}) {
  const [proofs, setProofs] = useState<DevProofItem[]>([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [filter, setFilter] = useState<"PENDING" | "APPROVED" | "REJECTED" | "ALL">("PENDING");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const loadProofs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dev/payment-proofs", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setProofs(Array.isArray(data.proofs) ? data.proofs : []);
        if (data.counts) setCounts(data.counts);
      } else {
        onToast("err", data?.message || "Gagal memuat bukti transfer.");
      }
    } catch {
      onToast("err", "Gagal menghubungi server saat memuat bukti transfer.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadProofs();
  }, [loadProofs]);

  const handleAction = async (proof: DevProofItem, action: "APPROVE" | "REJECT") => {
    const defaultDur = proof.issuedDuration > 0 ? proof.issuedDuration : 30;
    const durationDays = Math.min(365, Math.max(1, Number(durations[proof.id] ?? defaultDur) || defaultDur));
    const reviewNotes = (notesMap[proof.id] || "").trim() || undefined;

    const msg =
      action === "APPROVE"
        ? `Setujui bukti transfer dari ${proof.submittedByName} (${formatRupiah(proof.amountRupiah)})?\n\nSistem akan OTOMATIS membuat token ${durationDays} hari dan mengirimkannya ke halaman Token & Langganan Owner.`
        : `Tolak bukti transfer dari ${proof.submittedByName}?`;
    if (!window.confirm(msg)) return;

    setBusyId(proof.id);
    try {
      const res = await fetch("/api/dev/payment-proofs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "APPROVE"
            ? { action: "APPROVE", proofId: proof.id, durationDays, reviewNotes }
            : { action: "REJECT", proofId: proof.id, reviewNotes }
        ),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        onToast("err", json?.message || "Gagal memproses bukti transfer.");
        return;
      }
      onToast("ok", json.message);
      await loadProofs();
      if (action === "APPROVE") {
        onTokenIssued();
      }
    } catch {
      onToast("err", "Terjadi kesalahan saat memproses bukti transfer.");
    } finally {
      setBusyId(null);
    }
  };

  const visible = proofs.filter((p) => (filter === "ALL" ? true : p.status === filter));

  return (
    <>
      <Card className="bg-slate-900 border-slate-800 text-slate-100">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                <Receipt className="w-4 h-4 text-amber-400" />
                Bukti Transfer Masuk dari Owner
                {counts.pending > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 animate-pulse">
                    {counts.pending} Menunggu
                  </span>
                )}
              </CardTitle>
              <CardDescription className="text-xs text-slate-400 mt-0.5">
                Saat Anda klik <strong>Setujui &amp; Generate Token</strong>, token akses baru (default 30 hari) otomatis dibuat dan langsung tampil di menu <strong>Token &amp; Langganan</strong> Owner.
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={loadProofs}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
              title="Muat ulang bukti transfer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-2">
            {[
              { key: "PENDING" as const, label: `Menunggu (${counts.pending})` },
              { key: "APPROVED" as const, label: `Disetujui (${counts.approved})` },
              { key: "REJECTED" as const, label: `Ditolak (${counts.rejected})` },
              { key: "ALL" as const, label: `Semua (${counts.total})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  filter === tab.key
                    ? tab.key === "PENDING"
                      ? "bg-amber-500 text-slate-950 border-amber-500"
                      : "bg-cyan-600 text-white border-cyan-600"
                    : "bg-slate-950/60 text-slate-400 border-slate-700 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="space-y-3 text-xs">
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              Memuat bukti transfer...
            </div>
          ) : visible.length === 0 ? (
            <div className="py-8 text-center border border-dashed border-slate-700 rounded-xl text-slate-500">
              Tidak ada bukti transfer pada filter ini.
            </div>
          ) : (
            visible.map((p) => {
              const isBusy = busyId === p.id;
              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col md:flex-row gap-4"
                >
                  {/* Proof Thumbnail */}
                  {p.imageUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(p.imageUrl!)}
                      className="relative w-full md:w-32 h-32 rounded-xl overflow-hidden border border-slate-700 bg-slate-900 shrink-0 group"
                      title="Klik untuk perbesar foto bukti transfer"
                    >
                      <img
                        src={p.imageUrl}
                        alt={`Bukti transfer ${p.submittedByName}`}
                        loading="lazy"
                        className="w-full h-full object-contain bg-white"
                      />
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[10px] inline-flex items-center gap-1 opacity-90 group-hover:opacity-100">
                        <Eye className="w-3 h-3" /> Zoom
                      </span>
                    </button>
                  ) : (
                    <div className="w-full md:w-32 h-24 md:h-32 rounded-xl border border-dashed border-slate-700 bg-slate-900/70 shrink-0 flex flex-col items-center justify-center text-slate-500 p-2 text-center">
                      <Receipt className="w-6 h-6 mb-1 text-slate-600" />
                      <span className="text-[10px] leading-tight">Tanpa Foto Bukti</span>
                    </div>
                  )}

                  {/* Details & Controls */}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-white text-sm">
                          {p.submittedByName} &bull;{" "}
                          <span className="text-emerald-400 font-mono">
                            {formatRupiah(p.amountRupiah)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" />
                          Dikirim {formatWib(p.createdAt)} &bull; Paket{" "}
                          <strong className="text-cyan-300">
                            {p.issuedDuration >= 365 ? "1 Tahun (365 Hr)" : `${p.issuedDuration || 30} Hari`}
                          </strong>
                          {p.proofSizeBytes > 0 && (
                            <> &bull; {Math.round(p.proofSizeBytes / 1024)} KB</>
                          )}
                        </p>
                      </div>

                      {p.status === "PENDING" ? (
                        <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px]">
                          MENUNGGU VERIFIKASI
                        </Badge>
                      ) : p.status === "APPROVED" ? (
                        <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px]">
                          DISETUJUI ({p.issuedDuration} HR)
                        </Badge>
                      ) : (
                        <Badge className="bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px]">
                          DITOLAK
                        </Badge>
                      )}
                    </div>

                    {p.notes && (
                      <p className="text-[11px] text-slate-300 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5">
                        Catatan Owner: <strong>{p.notes}</strong>
                      </p>
                    )}

                    {p.status === "PENDING" ? (
                      <div className="pt-1 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <div className="sm:col-span-3">
                            <label className="text-[10px] text-slate-400 block mb-0.5">
                              Durasi Token (Hari)
                            </label>
                            <Input
                              type="number"
                              min={1}
                              max={365}
                              value={durations[p.id] ?? (p.issuedDuration || 30)}
                              onChange={(e) =>
                                setDurations((prev) => ({
                                  ...prev,
                                  [p.id]: Number(e.target.value) || p.issuedDuration || 30,
                                }))
                              }
                              className="h-8 bg-slate-900 border-slate-700 text-white font-mono text-xs"
                            />
                          </div>
                          <div className="sm:col-span-9">
                            <label className="text-[10px] text-slate-400 block mb-0.5">
                              Catatan Verifikasi (Opsional)
                            </label>
                            <Input
                              value={notesMap[p.id] ?? ""}
                              onChange={(e) =>
                                setNotesMap((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              placeholder="Mis. Transfer diterima / bukti kurang jelas"
                              className="h-8 bg-slate-900 border-slate-700 text-white text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleAction(p, "APPROVE")}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs h-8"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            )}
                            Setujui &amp; Generate Token
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => handleAction(p, "REJECT")}
                            className="border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 font-bold text-xs h-8"
                          >
                            <XCircle className="w-3.5 h-3.5 mr-1" />
                            Tolak
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 space-y-1">
                        {p.status === "APPROVED" && p.issuedTokenCode && (
                          <div className="flex flex-wrap items-center gap-2 bg-emerald-950/40 border border-emerald-500/30 rounded-lg px-2.5 py-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <code className="font-mono font-bold text-emerald-300">
                              {p.issuedTokenCode}
                            </code>
                            <Badge className="text-[9px] bg-slate-800 text-slate-200 border border-slate-700">
                              {p.issuedTokenStatus === "REDEEMED"
                                ? "SUDAH DIAKTIFKAN OWNER"
                                : p.issuedTokenStatus === "REVOKED"
                                ? "DICABUT"
                                : "BELUM DIAKTIFKAN"}
                            </Badge>
                          </div>
                        )}
                        {p.reviewNotes && <p>Catatan Dev: {p.reviewNotes}</p>}
                        <p>Diproses: {formatWib(p.reviewedAt)}</p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Lightbox Zoom Modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-w-3xl max-h-[90vh] bg-white rounded-2xl p-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-lg border border-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewUrl}
              alt="Preview bukti transfer"
              className="max-w-full max-h-[82vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </>
  );
}
