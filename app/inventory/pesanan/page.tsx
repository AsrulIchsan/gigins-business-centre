"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import {
  ClipboardList,
  Plus,
  Search,
  Trash2,
  Download,
  Send,
  Copy,
  Check,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  History,
  Settings2,
  ShieldAlert,
  Edit3,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import { InventoryNavTabs } from "@/components/inventory/inventory-nav-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

type SpType = "REGULER" | "OOT" | "PREKURSOR" | "PSIKOTROPIKA" | "UMUM";
type SpStatus = "DRAFT" | "SENT" | "COMPLETED";

interface SpItem {
  id: string;
  source: "MASTER" | "MANUAL";
  productId?: string | null;
  sku?: string | null;
  name: string;
  unit: string;
  qty: number;
  currentStock?: number | null;
  notes?: string;
}

interface SpProfile {
  businessName: string;
  address: string;
  phone: string;
  responsibleName: string;
  responsibleRole: string;
  licenseNumber: string;
  city: string;
}

interface SavedSp {
  id: string;
  shareToken: string;
  spNumber: string;
  spType: SpType;
  orderDate: string;
  supplierName: string;
  supplierAddress: string;
  supplierPhone: string;
  senderName: string;
  senderAddress: string;
  senderPhone: string;
  responsibleName: string;
  responsibleRole: string;
  licenseNumber: string;
  city: string;
  notes: string;
  items: SpItem[];
  status: SpStatus;
  createdAt: string;
  pdfUrl: string;
  previewUrl: string;
}

interface MasterProduct {
  id: string;
  name: string;
  barcode?: string | null;
  sku?: string | null;
  category?: string | null;
  baseUnit?: string | null;
  totalStock: number;
  minStock: number;
  units?: Array<{ unitName: string }>;
}

interface PbfSupplier {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
}

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isLowStockProduct(p: MasterProduct): boolean {
  const stock = Number(p.totalStock ?? 0);
  const min = Number(p.minStock ?? 0);
  return stock < 3 || (min > 0 && stock <= min);
}

// Untuk SPB / Pesanan PBF: satuan Strip dari database otomatis diubah ke Box
function resolveSpUnit(raw?: string | null): string {
  const u = (raw || "").trim() || "Pcs";
  return u.toLowerCase() === "strip" ? "Box" : u;
}

function normalizeWaPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
}

function formatDateShort(dateStr: string): string {
  if (!dateStr) return "-";
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00.000Z`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function buildWaMessage(sp: SavedSp): string {
  const lines = sp.items
    .slice(0, 15)
    .map((it, i) => `${i + 1}. ${it.name} — ${it.qty} ${it.unit}`)
    .join("\n");
  const extra = sp.items.length > 15 ? `\n... +${sp.items.length - 15} item lain (lihat PDF).` : "";

  return (
    `*SURAT PESANAN — ${(sp.senderName || "APOTIK TAMANSARI").toUpperCase()}*\n` +
    `No: ${sp.spNumber} (${formatDateShort(sp.orderDate)})\n` +
    `Kepada: ${sp.supplierName}\n\n` +
    `${lines}${extra}\n\n` +
    `Download PDF A4:\n${sp.pdfUrl}\n\n` +
    (sp.notes ? `Catatan: ${sp.notes}\n\n` : "") +
    `Terima kasih.`
  );
}

export default function InventoryPesananPage() {
  const { activeBusiness } = useBusinessStore();
  const { user, businessAccesses, isLoading: authLoading } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const slug = activeBusiness.slug || "apotik-tamansari";
  const canAccessPesanan =
    isOwner ||
    (isPharmacy &&
      user?.role === "KASIR" &&
      businessAccesses.some(
        (a) =>
          a.businessSlug === slug &&
          (a.businessType === "PHARMACY" || a.businessSlug === "apotik-tamansari")
      ));

  const [tab, setTab] = useState<"CREATE" | "HISTORY">("CREATE");
  const [loading, setLoading] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err" | "warn"; text: string } | null>(null);

  const [orders, setOrders] = useState<SavedSp[]>([]);
  const [suppliers, setSuppliers] = useState<PbfSupplier[]>([]);
  const [products, setProducts] = useState<MasterProduct[]>([]);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [spNumber, setSpNumber] = useState("");
  const [spType, setSpType] = useState<SpType>(isPharmacy ? "REGULER" : "UMUM");
  const [orderDate, setOrderDate] = useState(todayJakarta);
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierAddress, setSupplierAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<SpItem[]>([]);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [profile, setProfile] = useState<SpProfile>({
    businessName: activeBusiness.name || "Apotik Tamansari",
    address: activeBusiness.address || "",
    phone: activeBusiness.phone || "",
    responsibleName: "",
    responsibleRole: isPharmacy ? "Apoteker Penanggung Jawab" : "Pemilik / Penanggung Jawab",
    licenseNumber: "",
    city: "",
  });

  // Simple product picker (ALL products by default; low stock is optional filter!)
  const [search, setSearch] = useState("");
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(50);

  // Compact inline manual item form
  const [showManual, setShowManual] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualUnit, setManualUnit] = useState(isPharmacy ? "Box" : "Pcs");
  const [manualQty, setManualQty] = useState(1);

  const [historySearch, setHistorySearch] = useState("");

  const notify = useCallback((type: "ok" | "err" | "warn", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast((c) => (c?.text === text ? null : c)), 5000);
  }, []);

  const loadOrders = useCallback(async () => {
    if (!canAccessPesanan) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/inventory/pesanan?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);
        if (data.profile) setProfile(data.profile);
        if (!editingId && data.nextSpNumber) setSpNumber(data.nextSpNumber);
      }
    } catch {
      notify("err", "Gagal memuat riwayat pesanan.");
    } finally {
      setLoading(false);
    }
  }, [canAccessPesanan, slug, editingId, notify]);

  const loadProducts = useCallback(async () => {
    if (!canAccessPesanan) return;
    setLoadingProducts(true);
    try {
      const res = await fetch(`/api/products?businessSlug=${encodeURIComponent(slug)}&_t=${Date.now()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.data)) setProducts(data.data);
      else if (res.ok && Array.isArray(data?.products)) setProducts(data.products);
    } catch {
      notify("err", "Gagal memuat master data produk.");
    } finally {
      setLoadingProducts(false);
    }
  }, [canAccessPesanan, slug, notify]);

  useEffect(() => {
    if (!authLoading && canAccessPesanan) {
      loadOrders();
      loadProducts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, canAccessPesanan, slug]);

  const lowStockCount = useMemo(
    () => products.filter((p) => isLowStockProduct(p)).length,
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (onlyLowStock && !isLowStockProduct(p)) return false;
        if (!q) return true;
        return (
          (p.name || "").toLowerCase().includes(q) ||
          (p.sku || "").toLowerCase().includes(q) ||
          (p.barcode || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, search, onlyLowStock]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleLimit),
    [filteredProducts, visibleLimit]
  );

  const lowInFilter = useMemo(
    () => filteredProducts.filter((p) => isLowStockProduct(p)),
    [filteredProducts]
  );

  const allLowChecked =
    lowInFilter.length > 0 && lowInFilter.every((p) => checkedIds.has(p.id));

  const addSingleProduct = (p: MasterProduct) => {
    if (items.some((it) => it.productId === p.id)) {
      setItems((prev) =>
        prev.map((it) => (it.productId === p.id ? { ...it, qty: it.qty + 1 } : it))
      );
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        source: "MASTER",
        productId: p.id,
        sku: p.sku || p.barcode || null,
        name: p.name,
        unit: resolveSpUnit(p.units?.[0]?.unitName || p.baseUnit),
        qty: 1,
        currentStock: p.totalStock,
        notes: "",
      },
    ]);
  };

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCheckAllLowStock = () => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (allLowChecked) {
        lowInFilter.forEach((p) => next.delete(p.id));
      } else {
        lowInFilter.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  const addCheckedProducts = () => {
    const existingIds = new Set(items.map((it) => it.productId).filter(Boolean));
    const toAdd: SpItem[] = [];
    products.forEach((p) => {
      if (!checkedIds.has(p.id) || existingIds.has(p.id)) return;
      toAdd.push({
        id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        source: "MASTER",
        productId: p.id,
        sku: p.sku || p.barcode || null,
        name: p.name,
        unit: resolveSpUnit(p.units?.[0]?.unitName || p.baseUnit),
        qty: 1,
        currentStock: p.totalStock,
        notes: "",
      });
    });
    if (toAdd.length > 0) {
      setItems((prev) => [...prev, ...toAdd]);
      notify("ok", `${toAdd.length} produk ditambahkan ke daftar pesanan.`);
    } else {
      notify("warn", "Produk yang dipilih sudah ada di daftar pesanan.");
    }
    setCheckedIds(new Set());
  };

  const addManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    setItems((prev) => [
      ...prev,
      {
        id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        source: "MANUAL",
        productId: null,
        sku: null,
        name: manualName.trim(),
        unit: manualUnit.trim() || "Pcs",
        qty: Math.max(1, Number(manualQty) || 1),
        currentStock: null,
        notes: "",
      },
    ]);
    setManualName("");
    setManualQty(1);
  };

  const handleSupplierChange = (val: string) => {
    setSupplierName(val);
    const match = suppliers.find((s) => s.name.toLowerCase() === val.trim().toLowerCase());
    if (match) {
      if (match.phone && !supplierPhone) setSupplierPhone(match.phone);
      if (match.address && !supplierAddress) setSupplierAddress(match.address);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setOrderDate(todayJakarta());
    setSupplierName("");
    setSupplierPhone("");
    setSupplierAddress("");
    setNotes("");
    setItems([]);
    loadOrders();
  };

  const saveOrder = async (status: SpStatus): Promise<SavedSp | null> => {
    if (!supplierName.trim()) {
      notify("err", "Isi nama PBF / Supplier terlebih dahulu.");
      return null;
    }
    if (!spNumber.trim()) {
      notify("err", "Nomor SP wajib diisi.");
      return null;
    }
    if (items.length === 0) {
      notify("err", "Pilih minimal 1 item untuk dipesan.");
      return null;
    }

    setSaving(true);
    try {
      const payload = {
        businessSlug: slug,
        spNumber: spNumber.trim(),
        spType,
        orderDate,
        supplierName: supplierName.trim(),
        supplierAddress: supplierAddress.trim(),
        supplierPhone: supplierPhone.trim(),
        senderName: profile.businessName.trim(),
        senderAddress: profile.address.trim(),
        senderPhone: profile.phone.trim(),
        responsibleName: profile.responsibleName.trim(),
        responsibleRole: profile.responsibleRole.trim(),
        licenseNumber: profile.licenseNumber.trim(),
        city: profile.city.trim(),
        notes: notes.trim(),
        items,
        status,
        saveProfile: true,
      };

      const res = await fetch("/api/inventory/pesanan", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { id: editingId, ...payload } : payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.order) {
        notify("err", json?.message || "Gagal menyimpan Surat Pesanan.");
        return null;
      }
      const saved = json.order as SavedSp;
      setEditingId(saved.id);
      await loadOrders();
      notify("ok", `SP ${saved.spNumber} tersimpan.`);
      return saved;
    } catch {
      notify("err", "Koneksi gagal saat menyimpan SP.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const downloadPdf = (url: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const sendWa = async (sp: SavedSp) => {
    const phone = normalizeWaPhone(sp.supplierPhone || "");
    const message = buildWaMessage(sp);
    if (!phone) {
      window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      notify("warn", "No. WA PBF kosong — pilih kontak langsung di WhatsApp.");
      return;
    }
    setSendingId(sp.id);
    try {
      const res = await fetch("/api/wa/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessSlug: slug, phone, message }),
      });
      const json = await res.json().catch(() => null);
      if (sp.status === "DRAFT") {
        fetch("/api/inventory/pesanan", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: sp.id, businessSlug: slug, status: "SENT" }),
        })
          .then(() => loadOrders())
          .catch(() => {});
      }
      if (res.ok && json?.success) {
        notify("ok", `SP ${sp.spNumber} terkirim via WA Gateway ke ${phone}.`);
        return;
      }
      window.open(
        json?.waMeUrl || `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
        "_blank",
        "noopener,noreferrer"
      );
      notify("warn", "Membuka WhatsApp dengan link auto-download PDF A4.");
    } catch {
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
    } finally {
      setSendingId(null);
    }
  };

  const copyLink = async (sp: SavedSp) => {
    try {
      await navigator.clipboard.writeText(sp.pdfUrl);
      setCopiedId(sp.id);
      notify("ok", "Link auto-download PDF disalin.");
      setTimeout(() => setCopiedId((c) => (c === sp.id ? null : c)), 2000);
    } catch {
      alert(sp.pdfUrl);
    }
  };

  const deleteSp = async (sp: SavedSp) => {
    if (!window.confirm(`Hapus SP ${sp.spNumber}? Link download WA juga akan dinonaktifkan.`)) return;
    try {
      const res = await fetch(`/api/inventory/pesanan?id=${encodeURIComponent(sp.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        if (editingId === sp.id) resetForm();
        notify("ok", "Surat Pesanan dihapus.");
        loadOrders();
      }
    } catch {
      notify("err", "Gagal menghapus SP.");
    }
  };

  const editSp = (sp: SavedSp) => {
    setEditingId(sp.id);
    setSpNumber(sp.spNumber);
    setSpType(sp.spType);
    setOrderDate(sp.orderDate);
    setSupplierName(sp.supplierName);
    setSupplierPhone(sp.supplierPhone || "");
    setSupplierAddress(sp.supplierAddress || "");
    setNotes(sp.notes || "");
    setItems(sp.items.map((it) => ({ ...it })));
    setProfile({
      businessName: sp.senderName || profile.businessName,
      address: sp.senderAddress || profile.address,
      phone: sp.senderPhone || profile.phone,
      responsibleName: sp.responsibleName || profile.responsibleName,
      responsibleRole: sp.responsibleRole || profile.responsibleRole,
      licenseNumber: sp.licenseNumber || profile.licenseNumber,
      city: sp.city || profile.city,
    });
    setTab("CREATE");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.spNumber.toLowerCase().includes(q) ||
        o.supplierName.toLowerCase().includes(q) ||
        o.items.some((it) => it.name.toLowerCase().includes(q))
    );
  }, [orders, historySearch]);

  if (authLoading) {
    return (
      <div className="py-16 text-center text-xs text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2 text-emerald-600" />
        Memuat...
      </div>
    );
  }

  if (!canAccessPesanan) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3">
        <ShieldAlert className="h-9 w-9 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Akses Khusus Owner / Kasir Apotik</h2>
        <p className="text-xs text-slate-600">
          Menu Pesanan PBF hanya tersedia untuk akun OWNER dan Kasir Apotik.
        </p>
        <Link href={activeBusiness?.slug ? `/b/${activeBusiness.slug}/pos` : "/pos"}>
          <Button size="sm" className="bg-slate-900 text-white text-xs">
            Kembali ke POS
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8 max-w-5xl mx-auto">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center gap-2.5">
          {isPharmacy ? (
            <img
              src={APOTEK_TAMANSARI_LOGO}
              alt="Logo Apotek Tamansari"
              className="w-9 h-9 rounded-full bg-white p-0.5 object-contain shadow-xs ring-1 ring-emerald-200 shrink-0"
            />
          ) : (
            <ClipboardList className="h-6 w-6 text-amber-600" />
          )}
          Pesanan (SP PBF)
        </h1>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
          <button
            type="button"
            onClick={() => setTab("CREATE")}
            className={`px-3 py-1.5 rounded-lg font-bold transition ${
              tab === "CREATE" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
            }`}
          >
            {editingId ? "Edit SP" : "Buat SP"}
          </button>
          <button
            type="button"
            onClick={() => setTab("HISTORY")}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 transition ${
              tab === "HISTORY" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Riwayat ({orders.length})
          </button>
        </div>
      </div>

      <InventoryNavTabs />

      {toast && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            toast.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : toast.type === "warn"
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          <span className="flex items-center gap-2 font-semibold">
            {toast.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            {toast.text}
          </span>
          <button type="button" onClick={() => setToast(null)} className="text-[11px] font-bold underline">
            Tutup
          </button>
        </div>
      )}

      {/* === TAB 1: BUAT SP (SIMPLIFIED) === */}
      {tab === "CREATE" && (
        <div className="space-y-4">
          {/* Block 1: Info PBF & Nomor SP */}
          <Card className="bg-white border-slate-200">
            <CardContent className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="lg:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">Nama PBF / Supplier *</label>
                  <Input
                    list="sp-suppliers"
                    value={supplierName}
                    onChange={(e) => handleSupplierChange(e.target.value)}
                    placeholder="Contoh: PT Enseval / Kimia Farma"
                    className="h-9 text-xs"
                  />
                  <datalist id="sp-suppliers">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">No. WA PBF</label>
                  <Input
                    value={supplierPhone}
                    onChange={(e) => setSupplierPhone(e.target.value)}
                    placeholder="0812..."
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Tanggal</label>
                  <Input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-2 text-slate-500">
                  <span>No. SP:</span>
                  <Input
                    value={spNumber}
                    onChange={(e) => setSpNumber(e.target.value)}
                    className="h-7 w-44 font-mono text-[11px] font-bold text-slate-800"
                  />
                  {editingId && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="text-[11px] text-rose-600 font-bold hover:underline"
                    >
                      Batal Edit
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  Opsi lanjutan (Jenis SP, Alamat, Kop &amp; SIPA)
                  {showAdvanced ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
              </div>

              {showAdvanced && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Jenis SP</label>
                    <select
                      value={spType}
                      onChange={(e) => setSpType(e.target.value as SpType)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="REGULER">Reguler</option>
                      <option value="OOT">OOT</option>
                      <option value="PREKURSOR">Prekursor</option>
                      <option value="PSIKOTROPIKA">Psikotropika</option>
                      <option value="UMUM">Umum / Supplier</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Alamat PBF</label>
                    <Input
                      value={supplierAddress}
                      onChange={(e) => setSupplierAddress(e.target.value)}
                      placeholder="Opsional"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Catatan Pengiriman</label>
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Opsional"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Nama Usaha (Kop)</label>
                    <Input
                      value={profile.businessName}
                      onChange={(e) => setProfile((p) => ({ ...p, businessName: e.target.value }))}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Nama Penanggung Jawab / APA</label>
                    <Input
                      value={profile.responsibleName}
                      onChange={(e) => setProfile((p) => ({ ...p, responsibleName: e.target.value }))}
                      placeholder="apt. Nama Apoteker"
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">No. SIPA / SIA &amp; Kota</label>
                    <div className="flex gap-1.5">
                      <Input
                        value={profile.licenseNumber}
                        onChange={(e) => setProfile((p) => ({ ...p, licenseNumber: e.target.value }))}
                        placeholder="No. SIPA"
                        className="h-8 bg-white text-xs flex-1"
                      />
                      <Input
                        value={profile.city}
                        onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                        placeholder="Kota"
                        className="h-8 bg-white text-xs w-24"
                      />
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Block 2: Simple Search & Add Items */}
          <Card className="bg-white border-slate-200 overflow-hidden">
            <CardContent className="p-4 space-y-3 text-xs">
              <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari obat / produk di Master Data..."
                    className="h-9 pl-8 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOnlyLowStock((v) => !v)}
                  className={`h-9 px-3 rounded-lg border font-bold whitespace-nowrap transition ${
                    onlyLowStock
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  Stok Rendah ({lowStockCount}){onlyLowStock ? " ✓" : ""}
                </button>
                <button
                  type="button"
                  onClick={() => setShowManual((v) => !v)}
                  className={`h-9 px-3 rounded-lg border font-bold whitespace-nowrap inline-flex items-center justify-center gap-1 transition ${
                    showManual
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Isi Manual
                </button>
              </div>

              {/* Compact Inline Manual Input */}
              {showManual && (
                <form
                  onSubmit={addManualItem}
                  className="p-2.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col sm:flex-row gap-2"
                >
                  <Input
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Nama barang manual..."
                    className="h-8 bg-white text-xs flex-1"
                  />
                  <div className="flex gap-2">
                    <Input
                      value={manualUnit}
                      onChange={(e) => setManualUnit(e.target.value)}
                      placeholder="Satuan"
                      className="h-8 bg-white text-xs w-24"
                    />
                    <Input
                      type="number"
                      min={1}
                      value={manualQty}
                      onChange={(e) => setManualQty(Math.max(1, Number(e.target.value) || 1))}
                      className="h-8 bg-white text-xs font-mono w-16 text-center"
                    />
                    <Button type="submit" size="sm" className="h-8 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">
                      Tambah
                    </Button>
                  </div>
                </form>
              )}

              {/* Optional Bulk Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3">
                  <span className="text-slate-500">
                    Menampilkan <strong>{filteredProducts.length}</strong> produk
                  </span>
                  {lowInFilter.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleCheckAllLowStock}
                      className="font-bold text-amber-700 hover:underline"
                    >
                      {allLowChecked
                        ? `Batal centang stok rendah (${lowInFilter.length})`
                        : `Checklist semua stok rendah (${lowInFilter.length})`}
                    </button>
                  )}
                </div>
                {checkedIds.size > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={addCheckedProducts}
                    className="h-7 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                  >
                    Masukkan {checkedIds.size} Item
                  </Button>
                )}
              </div>

              {/* Clean Scrollable Product List */}
              {loadingProducts ? (
                <div className="py-6 text-center text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1 text-emerald-600" />
                  Memuat produk...
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="py-6 text-center text-slate-400 border rounded-xl">
                  Produk tidak ditemukan.
                </div>
              ) : (
                <div className="max-h-56 overflow-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {visibleProducts.map((p) => {
                    const checked = checkedIds.has(p.id);
                    const low = isLowStockProduct(p);
                    const unit = resolveSpUnit(p.units?.[0]?.unitName || p.baseUnit);
                    const inList = items.find((it) => it.productId === p.id);
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-2 px-3 py-1.5 transition ${
                          checked ? "bg-emerald-50" : "hover:bg-slate-50"
                        }`}
                      >
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCheck(p.id)}
                            className="h-3.5 w-3.5 accent-emerald-600 shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 break-words">{p.name}</span>
                            <span className="text-[10px] text-slate-400 ml-2 whitespace-nowrap">
                              {unit}
                            </span>
                          </div>
                        </label>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                              p.totalStock <= 0
                                ? "bg-rose-100 text-rose-700"
                                : low
                                ? "bg-amber-100 text-amber-800"
                                : "text-slate-500"
                            }`}
                          >
                            Stok {p.totalStock}
                          </span>
                          <button
                            type="button"
                            onClick={() => addSingleProduct(p)}
                            className="h-6 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                          >
                            {inList ? `+1 (${inList.qty})` : "+ Tambah"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredProducts.length > visibleLimit && (
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 60)}
                      className="w-full py-2 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                    >
                      Muat lagi ({filteredProducts.length - visibleLimit} tersisa)
                    </button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Block 3: Daftar Pesanan & Actions */}
          <Card className="bg-white border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">
                Daftar Pesanan ({items.length} item)
              </span>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setItems([])}
                  className="text-[11px] font-semibold text-rose-600 hover:underline"
                >
                  Kosongkan
                </button>
              )}
            </div>

            {items.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Belum ada item. Klik <strong>+ Tambah</strong> pada produk di atas atau pakai <strong>Isi Manual</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-xs">
                  <thead className="bg-slate-100/70 text-slate-500 text-[10px] uppercase border-b">
                    <tr>
                      <th className="p-2 w-9 text-center">#</th>
                      <th className="p-2 text-left">Nama Barang</th>
                      <th className="p-2 w-24 text-left">Satuan</th>
                      <th className="p-2 w-20 text-center">Qty</th>
                      <th className="p-2 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((it, idx) => (
                      <tr key={it.id}>
                        <td className="p-2 text-center text-slate-400 font-mono">{idx + 1}</td>
                        <td className="p-1.5">
                          <Input
                            value={it.name}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x))
                              )
                            }
                            className="h-8 text-xs font-medium"
                          />
                        </td>
                        <td className="p-1.5">
                          <Input
                            value={it.unit}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, unit: e.target.value } : x))
                              )
                            }
                            className="h-8 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <Input
                            type="number"
                            min={1}
                            value={it.qty}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.id === it.id
                                    ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) }
                                    : x
                                )
                              )
                            }
                            className="h-8 text-xs font-mono font-bold text-center"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                            title="Hapus"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="p-3 bg-slate-50 border-t flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving || items.length === 0}
                onClick={() => saveOrder("DRAFT")}
                className="h-9 text-xs font-semibold bg-white"
              >
                Simpan Draft
              </Button>
              <Button
                type="button"
                disabled={saving || items.length === 0}
                onClick={async () => {
                  const saved = await saveOrder("DRAFT");
                  if (saved) downloadPdf(saved.pdfUrl);
                }}
                className="h-9 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                )}
                Download PDF A4
              </Button>
              <Button
                type="button"
                disabled={saving || items.length === 0}
                onClick={async () => {
                  const saved = await saveOrder("SENT");
                  if (saved) await sendWa(saved);
                }}
                className="h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Send className="h-3.5 w-3.5 mr-1.5" />
                Kirim WA (Auto-Download PDF)
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* === TAB 2: RIWAYAT (SIMPLE) === */}
      {tab === "HISTORY" && (
        <Card className="bg-white border-slate-200">
          <CardContent className="p-4 space-y-3 text-xs">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Cari No. SP atau nama PBF..."
                className="h-9 pl-8 text-xs"
              />
            </div>

            {loading ? (
              <div className="py-8 text-center text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1 text-emerald-600" />
                Memuat...
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="py-8 text-center text-slate-400 border border-dashed rounded-xl">
                Belum ada Surat Pesanan.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border rounded-xl">
                {filteredHistory.map((sp) => (
                  <div
                    key={sp.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">
                        <span className="font-mono">{sp.spNumber}</span> &bull; {sp.supplierName}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {formatDateShort(sp.orderDate)} &bull; {sp.items.length} item &bull;{" "}
                        <span
                          className={
                            sp.status === "SENT"
                              ? "text-sky-700 font-semibold"
                              : sp.status === "COMPLETED"
                              ? "text-emerald-700 font-semibold"
                              : "text-amber-700 font-semibold"
                          }
                        >
                          {sp.status}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => downloadPdf(sp.pdfUrl)}
                        className="h-8 px-2.5 rounded-lg bg-slate-900 text-white font-bold inline-flex items-center gap-1"
                      >
                        <Download className="h-3.5 w-3.5" /> PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => copyLink(sp)}
                        className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 inline-flex items-center gap-1 font-semibold"
                      >
                        {copiedId === sp.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Link
                      </button>
                      <button
                        type="button"
                        disabled={sendingId === sp.id}
                        onClick={() => sendWa(sp)}
                        className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                      >
                        <Send className="h-3.5 w-3.5" /> WA
                      </button>
                      <button
                        type="button"
                        onClick={() => editSp(sp)}
                        className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700"
                        title="Edit"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSp(sp)}
                        className="p-2 rounded-lg border border-rose-200 bg-white text-rose-600"
                        title="Hapus"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
