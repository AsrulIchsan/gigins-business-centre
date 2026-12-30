"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  Truck,
  Plus,
  Search,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Camera,
  Eye,
  Trash2,
  X,
  FileImage,
  Loader2,
  Calendar,
  ShieldAlert,
} from "lucide-react";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import { formatRupiah, formatDateIndo } from "@/lib/utils";
import { compressInvoiceImage } from "@/lib/image-compress";
import { InventoryNavTabs } from "@/components/inventory/inventory-nav-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface PbfInvoice {
  id: string;
  purchaseNumber: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string;
  invoiceDate: string;
  dueDate: string | null;
  status: "DRAFT" | "POSTED" | "PARTIAL_PAID" | "PAID" | string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  invoicePhoto: string | null;
  notes: string;
  createdBy: string;
  createdAt: string;
  daysUntilDue: number | null;
  isDueSoon: boolean;
}

interface PbfSupplier {
  id: string;
  name: string;
  code: string;
  phone: string | null;
}

export default function InventoryPbfPage() {
  const { activeBusiness } = useBusinessStore();
  const { user, isLoading: authLoading } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const slug = activeBusiness.slug || "apotik-tamansari";

  const [invoices, setInvoices] = useState<PbfInvoice[]>([]);
  const [suppliers, setSuppliers] = useState<PbfSupplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "UNPAID" | "DUE_SOON" | "PAID">("ALL");

  // Add Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [totalAmount, setTotalAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoInfo, setPhotoInfo] = useState<string>("");
  const [isCompressing, setIsCompressing] = useState(false);

  // Preview Photo Modal
  const [previewInvoice, setPreviewInvoice] = useState<PbfInvoice | null>(null);

  const fetchPbf = async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/inventory/pbf?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (data?.success) {
        setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
        setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);
      }
    } catch (err) {
      console.error("Gagal memuat data PBF:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!isOwner) {
      setLoading(false);
      return;
    }
    fetchPbf();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, isOwner, authLoading]);

  const notifyHeader = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("pbf_updated"));
    }
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressing(true);
    try {
      const result = await compressInvoiceImage(file, 900 * 1024);
      setPhotoDataUrl(result.dataUrl);
      const origKb = (result.originalBytes / 1024).toFixed(0);
      const compKb = (result.sizeBytes / 1024).toFixed(0);
      setPhotoInfo(`Terkompresi otomatis: ${origKb} KB → ${compKb} KB (< 1 MB)`);
    } catch (err: any) {
      alert(err?.message || "Gagal mengompresi foto invoice.");
      setPhotoDataUrl(null);
      setPhotoInfo("");
    } finally {
      setIsCompressing(false);
      e.target.value = "";
    }
  };

  const resetForm = () => {
    setSupplierName("");
    setSupplierPhone("");
    setInvoiceNumber("");
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    const d = new Date();
    d.setDate(d.getDate() + 30);
    setDueDate(d.toISOString().slice(0, 10));
    setTotalAmount("");
    setNotes("");
    setPhotoDataUrl(null);
    setPhotoInfo("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(String(totalAmount).replace(/[^0-9.]/g, ""));
    if (!supplierName.trim() || !invoiceNumber.trim() || !dueDate || isNaN(numericAmount) || numericAmount < 0) {
      alert("Lengkapi Nama PBF, Nomor Invoice, Tanggal Jatuh Tempo, dan Nominal.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/inventory/pbf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          supplierName: supplierName.trim(),
          supplierPhone: supplierPhone.trim(),
          invoiceNumber: invoiceNumber.trim(),
          invoiceDate,
          dueDate,
          totalAmount: numericAmount,
          invoicePhoto: photoDataUrl || null,
          notes: notes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        alert(data?.message || "Gagal menyimpan tagihan PBF.");
        return;
      }
      setIsAddOpen(false);
      resetForm();
      await fetchPbf();
      notifyHeader();
    } catch {
      alert("Terjadi kesalahan saat menyimpan tagihan PBF.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePaid = async (inv: PbfInvoice) => {
    const nextStatus = inv.status === "PAID" ? "POSTED" : "PAID";
    try {
      const res = await fetch("/api/inventory/pbf", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: inv.id, status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        alert(data?.message || "Gagal memperbarui status.");
        return;
      }
      await fetchPbf();
      notifyHeader();
    } catch {
      alert("Gagal memperbarui status tagihan.");
    }
  };

  const handleDelete = async (inv: PbfInvoice) => {
    if (!confirm(`Hapus tagihan PBF "${inv.supplierName}" (${inv.invoiceNumber}) sebesar ${formatRupiah(inv.totalAmount)}?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/inventory/pbf?id=${encodeURIComponent(inv.id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        alert(data?.message || "Gagal menghapus tagihan.");
        return;
      }
      await fetchPbf();
      notifyHeader();
    } catch {
      alert("Gagal menghapus tagihan.");
    }
  };

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (statusFilter === "PAID" && inv.status !== "PAID") return false;
      if (statusFilter === "UNPAID" && inv.status === "PAID") return false;
      if (statusFilter === "DUE_SOON" && !inv.isDueSoon) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          inv.supplierName.toLowerCase().includes(q) ||
          inv.invoiceNumber.toLowerCase().includes(q) ||
          (inv.notes || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [invoices, statusFilter, searchQuery]);

  const summary = useMemo(() => {
    const unpaid = invoices.filter((i) => i.status !== "PAID");
    const dueSoon = invoices.filter((i) => i.isDueSoon);
    const paid = invoices.filter((i) => i.status === "PAID");
    return {
      unpaidCount: unpaid.length,
      unpaidTotal: unpaid.reduce((s, i) => s + i.remainingAmount, 0),
      dueSoonCount: dueSoon.length,
      dueSoonTotal: dueSoon.reduce((s, i) => s + i.remainingAmount, 0),
      paidCount: paid.length,
      paidTotal: paid.reduce((s, i) => s + i.totalAmount, 0),
    };
  }, [invoices]);

  const renderDueBadge = (inv: PbfInvoice) => {
    if (inv.status === "PAID") {
      return <Badge variant="success" className="text-[10px]">LUNAS</Badge>;
    }
    if (inv.daysUntilDue === null) return null;
    if (inv.daysUntilDue < 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
          <AlertTriangle className="h-3 w-3" />
          Lewat {Math.abs(inv.daysUntilDue)} hari
        </span>
      );
    }
    if (inv.daysUntilDue === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white animate-pulse">
          <AlertTriangle className="h-3 w-3" />
          Jatuh Tempo Hari Ini!
        </span>
      );
    }
    if (inv.daysUntilDue <= 7) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">
          <Clock className="h-3 w-3" />
          H-{inv.daysUntilDue} hari
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
        {inv.daysUntilDue} hari lagi
      </span>
    );
  };

  if (authLoading) {
    return (
      <div className="py-16 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        Memverifikasi akses...
      </div>
    );
  }

  if (!isOwner) {
    return (
      <Card className="max-w-lg mx-auto mt-10 border-rose-200 bg-rose-50/50">
        <CardHeader className="text-center space-y-2">
          <ShieldAlert className="h-10 w-10 text-rose-600 mx-auto" />
          <CardTitle className="text-base text-rose-900">Akses Ditolak</CardTitle>
          <CardDescription className="text-xs text-rose-700">
            Halaman PBF &amp; Tagihan hanya dapat diakses oleh akun dengan role <strong>OWNER</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center pb-6">
          <Link href={`/b/${slug}/master/obat`}>
            <Button size="sm" variant="outline" className="text-xs">
              Kembali ke Master Data
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 rounded-xl border shadow-xs">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2">
            <Truck className={`h-5 w-5 ${isPharmacy ? "text-emerald-600" : "text-amber-600"}`} />
            {isPharmacy ? "PBF & Tagihan Invoice" : "PBF / Supplier & Tagihan Invoice"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Catat tagihan supplier, nominal faktur, foto invoice (otomatis kompres &lt; 1 MB), dan peringatan jatuh tempo otomatis H-7 s/d hari H.
          </p>
        </div>

        <Button
          onClick={() => setIsAddOpen(true)}
          className={`text-xs font-bold shadow-xs ${
            isPharmacy ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"
          } text-white`}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Tambah Invoice PBF
        </Button>
      </div>

      {/* Inventory Sub-Tabs */}
      <InventoryNavTabs />

      {/* H-7 Warning Banner */}
      {summary.dueSoonCount > 0 && (
        <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5 text-rose-900">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5 animate-pulse" />
            <div className="text-xs">
              <p className="font-bold">
                Peringatan Jatuh Tempo PBF! ({summary.dueSoonCount} invoice H-7 s/d lewat jatuh tempo)
              </p>
              <p className="text-rose-700">
                Total tagihan mendesak: <strong className="font-mono">{formatRupiah(summary.dueSoonTotal)}</strong>
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setStatusFilter("DUE_SOON")}
            className="text-xs h-7 border-rose-300 text-rose-800 bg-white hover:bg-rose-100 shrink-0"
          >
            Tampilkan Tagihan Mendesak
          </Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="bg-white border-slate-200">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs">Belum Lunas ({summary.unpaidCount})</CardDescription>
            <CardTitle className="text-xl font-bold text-slate-900 font-mono">
              {formatRupiah(summary.unpaidTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="bg-amber-50/40 border-amber-200">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs text-amber-800">
              Jatuh Tempo ≤ 7 Hari ({summary.dueSoonCount})
            </CardDescription>
            <CardTitle className="text-xl font-bold text-amber-900 font-mono">
              {formatRupiah(summary.dueSoonTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="bg-emerald-50/40 border-emerald-200">
          <CardHeader className="pb-1.5">
            <CardDescription className="text-xs text-emerald-800">Sudah Lunas ({summary.paidCount})</CardDescription>
            <CardTitle className="text-xl font-bold text-emerald-900 font-mono">
              {formatRupiah(summary.paidTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Cari nama PBF, nomor invoice, catatan..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-white text-xs h-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "ALL", label: "Semua" },
            { key: "DUE_SOON", label: "Jatuh Tempo ≤7 Hari" },
            { key: "UNPAID", label: "Belum Lunas" },
            { key: "PAID", label: "Lunas" },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key as typeof statusFilter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                statusFilter === f.key
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Invoice List (Responsive table on desktop, stacked cards on mobile) */}
      <div className="bg-white rounded-xl border shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            Memuat data invoice PBF...
          </div>
        ) : filteredInvoices.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400 space-y-2">
            <Truck className="h-8 w-8 mx-auto text-slate-300" />
            <p>Belum ada data invoice PBF.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="p-3">PBF &amp; No. Invoice</th>
                  <th className="p-3">Tgl Invoice</th>
                  <th className="p-3">Jatuh Tempo</th>
                  <th className="p-3 text-right">Nominal</th>
                  <th className="p-3 text-center">Foto Invoice</th>
                  <th className="p-3 text-center">Status</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-700">
                {filteredInvoices.map((inv) => (
                  <tr
                    key={inv.id}
                    className={`transition-colors ${
                      inv.isDueSoon && inv.daysUntilDue !== null && inv.daysUntilDue <= 0
                        ? "bg-rose-50/60"
                        : inv.isDueSoon
                        ? "bg-amber-50/50"
                        : "hover:bg-slate-50/70"
                    }`}
                  >
                    <td className="p-3">
                      <p className="font-bold text-slate-900">{inv.supplierName}</p>
                      <p className="font-mono text-[11px] text-slate-500">{inv.invoiceNumber}</p>
                      {inv.notes && (
                        <p className="text-[10px] text-slate-400 mt-0.5">{inv.notes}</p>
                      )}
                    </td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">
                      {formatDateIndo(inv.invoiceDate)}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">
                        {inv.dueDate ? formatDateIndo(inv.dueDate) : "-"}
                      </div>
                      <div className="mt-1">{renderDueBadge(inv)}</div>
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                      {formatRupiah(inv.totalAmount)}
                    </td>
                    <td className="p-3 text-center">
                      {inv.invoicePhoto ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPreviewInvoice(inv)}
                          className="h-7 px-2 text-[11px] border-sky-200 text-sky-700 hover:bg-sky-50 gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Lihat Foto
                        </Button>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      {inv.status === "PAID" ? (
                        <Badge variant="success" className="text-[10px]">LUNAS</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px] bg-amber-100 text-amber-900">
                          BELUM LUNAS
                        </Badge>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleTogglePaid(inv)}
                          className={`h-7 px-2 text-[11px] font-semibold ${
                            inv.status === "PAID"
                              ? "border-slate-300 text-slate-600"
                              : "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                          {inv.status === "PAID" ? "Batal Lunas" : "Lunas"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(inv)}
                          className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50"
                          title="Hapus invoice"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Invoice Modal */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent onClose={() => setIsAddOpen(false)} className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Truck className="h-5 w-5 text-emerald-600" />
              Tambah Invoice PBF / Supplier
            </DialogTitle>
            <DialogDescription className="text-xs">
              Upload foto invoice bersifat opsional dan akan dikompresi otomatis di bawah 1 MB.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Nama PBF / Supplier *
              </label>
              <Input
                required
                list="pbf-supplier-list"
                placeholder="Ketik nama PBF atau pilih yang ada..."
                value={supplierName}
                onChange={(e) => {
                  setSupplierName(e.target.value);
                  const found = suppliers.find(
                    (s) => s.name.toLowerCase() === e.target.value.toLowerCase()
                  );
                  if (found?.phone) setSupplierPhone(found.phone);
                }}
              />
              <datalist id="pbf-supplier-list">
                {suppliers.map((s) => (
                  <option key={s.id} value={s.name} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Nomor Invoice / Faktur *
                </label>
                <Input
                  required
                  placeholder="Mis. INV-PBF-001"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  No. Telepon / WA (Opsional)
                </label>
                <Input
                  placeholder="08xx..."
                  value={supplierPhone}
                  onChange={(e) => setSupplierPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" /> Tanggal Invoice *
                </label>
                <Input
                  type="date"
                  required
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-rose-500" /> Tanggal Jatuh Tempo *
                </label>
                <Input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Nominal Invoice (Rp) *
              </label>
              <Input
                type="number"
                required
                min={0}
                step="1"
                placeholder="Contoh: 1500000"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                className="font-mono font-bold text-sm"
              />
              {Number(totalAmount) > 0 && (
                <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                  {formatRupiah(Number(totalAmount))}
                </p>
              )}
            </div>

            {/* Optional Compressed Photo Upload */}
            <div className="p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <FileImage className="h-4 w-4 text-slate-500" />
                  Foto Invoice (Opsional, otomatis kompres &lt; 1 MB)
                </label>
                {photoDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDataUrl(null);
                      setPhotoInfo("");
                    }}
                    className="text-rose-600 hover:text-rose-800 text-[11px] font-semibold flex items-center gap-0.5"
                  >
                    <X className="h-3 w-3" /> Hapus Foto
                  </button>
                )}
              </div>

              <label className="flex items-center justify-center gap-2 py-2.5 px-3 bg-white border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-100 transition-colors text-xs font-semibold text-slate-700">
                <Camera className="h-4 w-4 text-emerald-600" />
                <span>{isCompressing ? "Mengompresi gambar..." : photoDataUrl ? "Ganti Foto Invoice" : "Ambil Foto / Pilih Gambar"}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="hidden"
                  disabled={isCompressing}
                />
              </label>

              {photoInfo && (
                <p className="text-[10px] text-emerald-700 font-semibold">{photoInfo}</p>
              )}
              {photoDataUrl && (
                <img
                  src={photoDataUrl}
                  alt="Preview Foto Invoice"
                  className="max-h-48 mx-auto rounded-lg border object-contain bg-white"
                />
              )}
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Catatan (Opsional)
              </label>
              <Input
                placeholder="Mis. Tempo 30 hari, titip bayar transfer BCA..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddOpen(false)}
                disabled={isSaving}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={isSaving || isCompressing}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  "Simpan Invoice PBF"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Photo Preview Modal */}
      <Dialog open={!!previewInvoice} onOpenChange={(open) => !open && setPreviewInvoice(null)}>
        <DialogContent onClose={() => setPreviewInvoice(null)} className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">
              Foto Invoice — {previewInvoice?.supplierName} ({previewInvoice?.invoiceNumber})
            </DialogTitle>
            <DialogDescription className="text-xs">
              Nominal: {previewInvoice ? formatRupiah(previewInvoice.totalAmount) : "-"} &bull; Jatuh Tempo:{" "}
              {previewInvoice?.dueDate ? formatDateIndo(previewInvoice.dueDate) : "-"}
            </DialogDescription>
          </DialogHeader>
          {previewInvoice?.invoicePhoto && (
            <div className="bg-slate-100 rounded-xl p-2 border">
              <img
                src={previewInvoice.invoicePhoto}
                alt={`Invoice ${previewInvoice.invoiceNumber}`}
                className="max-h-[70vh] w-full object-contain rounded-lg"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
