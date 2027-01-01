"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  ClipboardList,
  Plus,
  Search,
  CheckSquare,
  Square,
  Trash2,
  Download,
  Send,
  Copy,
  Check,
  Eye,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  FileText,
  History,
  Settings2,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Edit3,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import { InventoryNavTabs } from "@/components/inventory/inventory-nav-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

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
  createdByName: string;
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
  units?: Array<{ id?: string; unitName: string; isBaseUnit?: boolean }>;
}

interface PbfSupplier {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
}

const SP_TYPE_OPTIONS: Array<{ value: SpType; label: string }> = [
  { value: "REGULER", label: "Reguler (Umum / Obat Bebas & Keras)" },
  { value: "OOT", label: "OOT (Obat-Obat Tertentu)" },
  { value: "PREKURSOR", label: "Prekursor Farmasi" },
  { value: "PSIKOTROPIKA", label: "Psikotropika" },
  { value: "UMUM", label: "Umum / Non-Apotek (Supplier)" },
];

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

function makeLocalId(): string {
  return `sp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeWaPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
}

function formatDateIndo(dateStr: string): string {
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
  const totalQty = sp.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  const preview = sp.items
    .slice(0, 12)
    .map((it, i) => `${i + 1}. ${it.name} — ${it.qty} ${it.unit}${it.notes ? ` (${it.notes})` : ""}`)
    .join("\n");
  const extra =
    sp.items.length > 12 ? `\n... dan ${sp.items.length - 12} item lainnya (lihat PDF lengkap).` : "";

  return (
    `*SURAT PESANAN — ${(sp.senderName || "APOTIK TAMANSARI").toUpperCase()}*\n` +
    `Nomor: ${sp.spNumber}\n` +
    `Tanggal: ${formatDateIndo(sp.orderDate)}\n` +
    `Kepada Yth: ${sp.supplierName}\n` +
    `--------------------------------\n` +
    `Dengan hormat, kami memesan barang berikut (${sp.items.length} item, total ${totalQty}):\n` +
    `${preview}${extra}\n` +
    `--------------------------------\n` +
    `Download PDF A4 Surat Pesanan resmi:\n${sp.pdfUrl}\n\n` +
    (sp.notes ? `Catatan: ${sp.notes}\n\n` : "") +
    `Terima kasih atas kerja samanya.\n` +
    `Hormat kami,\n${sp.responsibleName || sp.senderName}`
  );
}

export default function InventoryPesananPage() {
  const { activeBusiness } = useBusinessStore();
  const { user, isLoading: authLoading } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const slug = activeBusiness.slug || "apotik-tamansari";

  const [activeTab, setActiveTab] = useState<"CREATE" | "HISTORY">("CREATE");
  const [loading, setLoading] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingWaId, setSendingWaId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err" | "warn"; text: string } | null>(null);
  const [lastShareOrder, setLastShareOrder] = useState<SavedSp | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Data from Neon Postgres
  const [orders, setOrders] = useState<SavedSp[]>([]);
  const [suppliers, setSuppliers] = useState<PbfSupplier[]>([]);
  const [products, setProducts] = useState<MasterProduct[]>([]);

  // SP Builder State
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [spNumber, setSpNumber] = useState("");
  const [spType, setSpType] = useState<SpType>(isPharmacy ? "REGULER" : "UMUM");
  const [orderDate, setOrderDate] = useState(todayJakarta);
  const [supplierName, setSupplierName] = useState("");
  const [supplierAddress, setSupplierAddress] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<SpItem[]>([]);

  // Kop / Penanggung Jawab Defaults
  const [showProfileBox, setShowProfileBox] = useState(false);
  const [profile, setProfile] = useState<SpProfile>({
    businessName: activeBusiness.name || "Apotik Tamansari",
    address: activeBusiness.address || "",
    phone: activeBusiness.phone || "",
    responsibleName: "",
    responsibleRole: isPharmacy ? "Apoteker Penanggung Jawab" : "Pemilik / Penanggung Jawab",
    licenseNumber: "",
    city: "",
  });

  // Master Data Picker Filters
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerCategory, setPickerCategory] = useState("ALL");
  const [onlyLowStock, setOnlyLowStock] = useState(true);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [defaultOrderQty, setDefaultOrderQty] = useState(5);
  const [visiblePickerCount, setVisiblePickerCount] = useState(80);

  // Manual Custom Item Inputs
  const [manualName, setManualName] = useState("");
  const [manualUnit, setManualUnit] = useState(isPharmacy ? "Box" : "Pcs");
  const [manualQty, setManualQty] = useState(1);
  const [manualNotes, setManualNotes] = useState("");

  // History filter
  const [historySearch, setHistorySearch] = useState("");

  const showToast = useCallback((type: "ok" | "err" | "warn", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast((curr) => (curr?.text === text ? null : curr)), 6000);
  }, []);

  const fetchOrdersAndSuppliers = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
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
        if (!editingOrderId && data.nextSpNumber) setSpNumber(data.nextSpNumber);
      }
    } catch {
      showToast("err", "Gagal memuat riwayat Surat Pesanan.");
    } finally {
      setLoading(false);
    }
  }, [isOwner, slug, editingOrderId, showToast]);

  const fetchProducts = useCallback(async () => {
    if (!isOwner) {
      setLoadingProducts(false);
      return;
    }
    setLoadingProducts(true);
    try {
      const res = await fetch(`/api/products?businessSlug=${encodeURIComponent(slug)}&_t=${Date.now()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.data)) {
        setProducts(data.data);
      } else if (res.ok && Array.isArray(data?.products)) {
        setProducts(data.products);
      }
    } catch {
      showToast("err", "Gagal memuat daftar Master Data produk.");
    } finally {
      setLoadingProducts(false);
    }
  }, [isOwner, slug, showToast]);

  useEffect(() => {
    if (!authLoading && isOwner) {
      fetchOrdersAndSuppliers();
      fetchProducts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, isOwner, slug]);

  // Categories for dropdown
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const lowStockCount = useMemo(
    () => products.filter((p) => isLowStockProduct(p)).length,
    [products]
  );

  // Filtered Master Data items
  const filteredProducts = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        if (onlyLowStock && !isLowStockProduct(p)) return false;
        if (pickerCategory !== "ALL" && (p.category || "") !== pickerCategory) return false;
        if (!q) return true;
        return (
          (p.name || "").toLowerCase().includes(q) ||
          (p.sku || "").toLowerCase().includes(q) ||
          (p.barcode || "").toLowerCase().includes(q) ||
          (p.category || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.totalStock - b.totalStock || a.name.localeCompare(b.name));
  }, [products, pickerSearch, pickerCategory, onlyLowStock]);

  const visiblePickerProducts = useMemo(
    () => filteredProducts.slice(0, visiblePickerCount),
    [filteredProducts, visiblePickerCount]
  );

  const visibleLowStockItems = useMemo(
    () => filteredProducts.filter((p) => isLowStockProduct(p)),
    [filteredProducts]
  );

  const allLowStockChecked =
    visibleLowStockItems.length > 0 &&
    visibleLowStockItems.every((p) => selectedProductIds.has(p.id));

  // Toggle single product checkbox
  const toggleProductCheck = (id: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // One-click checklist all low stock products
  const handleToggleChecklistAllLowStock = () => {
    if (visibleLowStockItems.length === 0) {
      showToast("warn", "Tidak ada produk stok rendah pada filter saat ini.");
      return;
    }
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (allLowStockChecked) {
        visibleLowStockItems.forEach((p) => next.delete(p.id));
      } else {
        visibleLowStockItems.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  // Add checked master products into SP cart
  const handleAddSelectedToSp = () => {
    if (selectedProductIds.size === 0) {
      showToast("warn", "Centang minimal 1 produk terlebih dahulu.");
      return;
    }
    const existingProductIds = new Set(items.map((it) => it.productId).filter(Boolean));
    const added: SpItem[] = [];
    let skipped = 0;

    products.forEach((p) => {
      if (!selectedProductIds.has(p.id)) return;
      if (existingProductIds.has(p.id)) {
        skipped++;
        return;
      }
      const primaryUnit = p.units?.[0]?.unitName || p.baseUnit || "Pcs";
      added.push({
        id: makeLocalId(),
        source: "MASTER",
        productId: p.id,
        sku: p.sku || p.barcode || null,
        name: p.name,
        unit: primaryUnit,
        qty: Math.max(1, Number(defaultOrderQty) || 1),
        currentStock: p.totalStock,
        notes: "",
      });
    });

    if (added.length > 0) {
      setItems((prev) => [...prev, ...added]);
      showToast(
        "ok",
        `${added.length} produk ditambahkan ke Surat Pesanan${skipped > 0 ? ` (${skipped} sudah ada)` : ""}.`
      );
    } else if (skipped > 0) {
      showToast("warn", "Semua produk terpilih sudah ada di daftar Surat Pesanan.");
    }
    setSelectedProductIds(new Set());
  };

  // Add manual custom item
  const handleAddManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) {
      showToast("warn", "Nama barang manual wajib diisi.");
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        id: makeLocalId(),
        source: "MANUAL",
        productId: null,
        sku: null,
        name: manualName.trim(),
        unit: manualUnit.trim() || "Pcs",
        qty: Math.max(1, Number(manualQty) || 1),
        currentStock: null,
        notes: manualNotes.trim(),
      },
    ]);
    setManualName("");
    setManualQty(1);
    setManualNotes("");
    showToast("ok", "Item manual ditambahkan ke Surat Pesanan.");
  };

  // Autocomplete supplier phone & address
  const handleSupplierNameChange = (val: string) => {
    setSupplierName(val);
    const match = suppliers.find((s) => s.name.toLowerCase() === val.trim().toLowerCase());
    if (match) {
      if (match.phone && !supplierPhone) setSupplierPhone(match.phone);
      if (match.address && !supplierAddress) setSupplierAddress(match.address);
    }
  };

  const resetBuilder = (nextNo?: string) => {
    setEditingOrderId(null);
    if (nextNo) setSpNumber(nextNo);
    setOrderDate(todayJakarta());
    setSupplierName("");
    setSupplierAddress("");
    setSupplierPhone("");
    setNotes("");
    setItems([]);
  };

  const handleLoadOrderToEdit = (sp: SavedSp) => {
    setEditingOrderId(sp.id);
    setSpNumber(sp.spNumber);
    setSpType(sp.spType);
    setOrderDate(sp.orderDate);
    setSupplierName(sp.supplierName);
    setSupplierAddress(sp.supplierAddress || "");
    setSupplierPhone(sp.supplierPhone || "");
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
    setActiveTab("CREATE");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Save SP (POST or PATCH)
  const saveOrder = async (targetStatus: SpStatus = "DRAFT"): Promise<SavedSp | null> => {
    if (!supplierName.trim()) {
      showToast("err", "Nama PBF / Supplier tujuan wajib diisi.");
      return null;
    }
    if (!spNumber.trim()) {
      showToast("err", "Nomor Surat Pesanan wajib diisi.");
      return null;
    }
    if (items.length === 0) {
      showToast("err", "Tambahkan minimal 1 item pesanan terlebih dahulu.");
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
        status: targetStatus,
        saveProfile: true,
      };

      const res = await fetch("/api/inventory/pesanan", {
        method: editingOrderId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingOrderId ? { id: editingOrderId, ...payload } : payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.order) {
        showToast("err", data?.message || "Gagal menyimpan Surat Pesanan.");
        return null;
      }

      const saved = data.order as SavedSp;
      setLastShareOrder(saved);
      setEditingOrderId(saved.id);
      await fetchOrdersAndSuppliers();
      showToast("ok", data.message || `Surat Pesanan ${saved.spNumber} tersimpan!`);
      return saved;
    } catch {
      showToast("err", "Gagal menghubungi server saat menyimpan Surat Pesanan.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const triggerPdfDownload = (url: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSendViaWa = async (sp: SavedSp) => {
    const phone = normalizeWaPhone(sp.supplierPhone || "");
    const message = buildWaMessage(sp);
    if (!phone) {
      // No phone yet — open WhatsApp share chooser with message containing auto-download PDF link
      window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      showToast("warn", "No. WA PBF kosong — WhatsApp dibuka agar Anda bisa memilih kontak tujuan.");
      return;
    }

    setSendingWaId(sp.id);
    try {
      const res = await fetch("/api/wa/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          phone,
          message,
        }),
      });
      const json = await res.json().catch(() => null);

      // Update status to SENT when triggered
      if (sp.status === "DRAFT") {
        fetch("/api/inventory/pesanan", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: sp.id, businessSlug: slug, status: "SENT" }),
        })
          .then(() => fetchOrdersAndSuppliers())
          .catch(() => {});
      }

      if (res.ok && json?.success) {
        showToast("ok", `Surat Pesanan ${sp.spNumber} berhasil dikirim via Gateway WA ke ${phone}!`);
        return;
      }

      const fallbackUrl =
        json?.waMeUrl || `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
      window.open(fallbackUrl, "_blank", "noopener,noreferrer");
      showToast(
        "warn",
        "Gateway WA belum terhubung — tautan WhatsApp (wa.me) dibuka dengan link auto-download PDF A4 siap kirim."
      );
    } catch {
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      showToast("warn", "Membuka WhatsApp manual (wa.me) dengan link download PDF A4.");
    } finally {
      setSendingWaId(null);
    }
  };

  const handleCopyShareLink = async (sp: SavedSp) => {
    try {
      await navigator.clipboard.writeText(sp.pdfUrl);
      setCopiedId(sp.id);
      showToast("ok", "Link auto-download PDF A4 disalin ke clipboard!");
      setTimeout(() => setCopiedId((c) => (c === sp.id ? null : c)), 2000);
    } catch {
      alert(`Salin manual link PDF A4:\n${sp.pdfUrl}`);
    }
  };

  const handleStatusChange = async (sp: SavedSp, nextStatus: SpStatus) => {
    try {
      const res = await fetch("/api/inventory/pesanan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sp.id, businessSlug: slug, status: nextStatus }),
      });
      if (res.ok) {
        showToast("ok", `Status ${sp.spNumber} diubah ke ${nextStatus}.`);
        fetchOrdersAndSuppliers();
      }
    } catch {}
  };

  const handleDeleteOrder = async (sp: SavedSp) => {
    if (
      !window.confirm(
        `Hapus Surat Pesanan ${sp.spNumber} (${sp.supplierName})?\n\nLink download PDF yang sudah dibagikan ke WA juga akan langsung dinonaktifkan.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/inventory/pesanan?id=${encodeURIComponent(sp.id)}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        if (editingOrderId === sp.id) resetBuilder();
        if (lastShareOrder?.id === sp.id) setLastShareOrder(null);
        showToast("ok", json.message || "Surat Pesanan dihapus.");
        fetchOrdersAndSuppliers();
      } else {
        showToast("err", json?.message || "Gagal menghapus Surat Pesanan.");
      }
    } catch {
      showToast("err", "Gagal menghubungi server saat menghapus SP.");
    }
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
        Memverifikasi akses...
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3">
        <ShieldAlert className="h-10 w-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-black text-slate-900">Akses Khusus Owner</h2>
        <p className="text-xs text-slate-600">
          Menu Pesanan (Surat Pesanan PBF) hanya dapat diakses oleh role <strong>OWNER</strong>.
        </p>
        <Link href={activeBusiness?.slug ? `/b/${activeBusiness.slug}/pos` : "/pos"}>
          <Button size="sm" className="bg-slate-900 text-white text-xs font-bold">
            Kembali ke Kasir POS
          </Button>
        </Link>
      </div>
    );
  }

  const totalSpQty = items.reduce((s, it) => s + (Number(it.qty) || 0), 0);

  return (
    <div className="space-y-4 pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2">
            <ClipboardList className={`h-6 w-6 ${isPharmacy ? "text-emerald-600" : "text-amber-600"}`} />
            {isPharmacy ? "MASTER DATA DAN PBF — PESANAN" : "MASTER DATA & SUPPLIER — PESANAN"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Buat <strong>Surat Pesanan (SP)</strong> untuk PBF dari stok rendah Master Data atau item manual, lalu download <strong>PDF A4</strong> atau kirim link auto-download langsung via <strong>WhatsApp</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              fetchOrdersAndSuppliers();
              fetchProducts();
            }}
            className="h-9 text-xs font-semibold"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {activeTab === "HISTORY" ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                resetBuilder();
                setActiveTab("CREATE");
              }}
              className={`h-9 text-xs font-bold text-white ${
                isPharmacy ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"
              }`}
            >
              <Plus className="h-4 w-4 mr-1" />
              Buat SP Baru
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveTab("HISTORY")}
              className="h-9 text-xs font-bold border-slate-300"
            >
              <History className="h-3.5 w-3.5 mr-1.5" />
              Riwayat SP ({orders.length})
            </Button>
          )}
        </div>
      </div>

      {/* Unified Nav Tabs: Master Data | PBF & Tagihan | Pesanan (SP PBF) */}
      <InventoryNavTabs />

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            toast.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : toast.type === "warn"
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span className="font-semibold">{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="text-[11px] font-bold underline">
            Tutup
          </button>
        </div>
      )}

      {/* Quick Share Banner after Saving */}
      {lastShareOrder && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <p className="font-black text-emerald-950 flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-emerald-700 shrink-0" />
              SP {lastShareOrder.spNumber} ({lastShareOrder.supplierName}) siap dikirim!
            </p>
            <p className="text-[11px] text-emerald-800 truncate font-mono">
              Link auto-download PDF A4: {lastShareOrder.pdfUrl}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <a
              href={lastShareOrder.previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-bold hover:bg-emerald-100"
            >
              <Eye className="h-3.5 w-3.5" /> Preview
            </a>
            <button
              type="button"
              onClick={() => triggerPdfDownload(lastShareOrder.pdfUrl)}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" /> PDF A4
            </button>
            <button
              type="button"
              onClick={() => handleCopyShareLink(lastShareOrder)}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-bold hover:bg-emerald-100"
            >
              {copiedId === lastShareOrder.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedId === lastShareOrder.id ? "Tersalin" : "Salin Link"}
            </button>
            <button
              type="button"
              onClick={() => handleSendViaWa(lastShareOrder)}
              disabled={sendingWaId === lastShareOrder.id}
              className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
            >
              <Send className="h-3.5 w-3.5" /> Kirim WA
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tabs: Buat SP | Riwayat SP */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("CREATE")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
            activeTab === "CREATE"
              ? "bg-slate-900 text-white"
              : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          {editingOrderId ? "Edit Surat Pesanan" : "Buat Surat Pesanan"}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("HISTORY")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
            activeTab === "HISTORY"
              ? "bg-slate-900 text-white"
              : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Riwayat SP ({orders.length})
        </button>
      </div>

      {/* === TAB 1: BUAT / EDIT SURAT PESANAN === */}
      {activeTab === "CREATE" && (
        <div className="space-y-4">
          {/* Header Metadata Card */}
          <Card className="bg-white border-slate-200">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold text-slate-900">
                    1. Informasi Surat Pesanan &amp; Tujuan PBF
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {editingOrderId
                      ? "Anda sedang mengedit SP tersimpan — perubahan akan memperbarui link PDF yang sama."
                      : "Pilih PBF yang sudah terdaftar atau ketik nama PBF baru."}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  {editingOrderId && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => resetBuilder()}
                      className="h-8 text-[11px] text-rose-700 border-rose-200 hover:bg-rose-50"
                    >
                      Batal Edit
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowProfileBox((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Kop &amp; Apoteker
                    {showProfileBox ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Nomor SP *</label>
                  <Input
                    value={spNumber}
                    onChange={(e) => setSpNumber(e.target.value)}
                    placeholder="SP/AT/2027/01/001"
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Tanggal Surat *</label>
                  <Input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">Jenis Surat Pesanan</label>
                  <select
                    value={spType}
                    onChange={(e) => setSpType(e.target.value as SpType)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
                  >
                    {SP_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Kepada Yth. (Nama PBF / Supplier) *</label>
                  <Input
                    list="pbf-supplier-datalist"
                    value={supplierName}
                    onChange={(e) => handleSupplierNameChange(e.target.value)}
                    placeholder="Contoh: PT Enseval Putera Megatrading"
                    className="h-9 text-xs"
                  />
                  <datalist id="pbf-supplier-datalist">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">No. WhatsApp PBF (untuk kirim langsung)</label>
                  <Input
                    value={supplierPhone}
                    onChange={(e) => setSupplierPhone(e.target.value)}
                    placeholder="081234567890"
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Alamat PBF (Opsional)</label>
                  <Input
                    value={supplierAddress}
                    onChange={(e) => setSupplierAddress(e.target.value)}
                    placeholder="Alamat kota / jalan PBF"
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Catatan Surat / Pengiriman (Opsional)</label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Mohon kirim sebelum jam 16.00 WIB, sertakan faktur resmi & tanggal expired panjang."
                  className="h-9 text-xs"
                />
              </div>

              {/* Collapsible Kop Surat & Penanggung Jawab Defaults */}
              {showProfileBox && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3 mt-2">
                  <p className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                    Pengaturan Kop Surat &amp; Tanda Tangan (Otomatis Tersimpan sebagai Default)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Nama Usaha / Apotek</label>
                      <Input
                        value={profile.businessName}
                        onChange={(e) => setProfile((p) => ({ ...p, businessName: e.target.value }))}
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">No. Telp / WA Usaha</label>
                      <Input
                        value={profile.phone}
                        onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))}
                        className="h-8 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Kota (untuk tanda tangan)</label>
                      <Input
                        value={profile.city}
                        onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                        placeholder="Contoh: Indramayu"
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Alamat Lengkap Usaha</label>
                      <Input
                        value={profile.address}
                        onChange={(e) => setProfile((p) => ({ ...p, address: e.target.value }))}
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Nama Penanggung Jawab / APA</label>
                      <Input
                        value={profile.responsibleName}
                        onChange={(e) => setProfile((p) => ({ ...p, responsibleName: e.target.value }))}
                        placeholder="apt. Nama Apoteker, S.Farm"
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Jabatan</label>
                      <Input
                        value={profile.responsibleRole}
                        onChange={(e) => setProfile((p) => ({ ...p, responsibleRole: e.target.value }))}
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">No. SIPA / SIA / Izin</label>
                      <Input
                        value={profile.licenseNumber}
                        onChange={(e) => setProfile((p) => ({ ...p, licenseNumber: e.target.value }))}
                        placeholder="Opsional"
                        className="h-8 bg-white text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 2-Column Picker: Master Data + Manual Item */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Master Data Picker */}
            <Card className="xl:col-span-8 bg-white border-slate-200 flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-bold text-slate-900">
                      2A. Pilih Item dari Master Data ({lowStockCount} Stok Rendah)
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Filter stok rendah (&lt; 3 / di bawah minimum), centang satu-satu atau klik <strong>Checklist Semua Stok Rendah</strong>.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-slate-500 whitespace-nowrap">Qty default:</span>
                    <Input
                      type="number"
                      min={1}
                      value={defaultOrderQty}
                      onChange={(e) => setDefaultOrderQty(Math.max(1, Number(e.target.value) || 1))}
                      className="h-8 w-16 font-mono text-center text-xs"
                    />
                  </div>
                </div>

                {/* Filter Controls */}
                <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <Input
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Cari nama produk / SKU..."
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                  <select
                    value={pickerCategory}
                    onChange={(e) => setPickerCategory(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                  >
                    <option value="ALL">Semua Kategori ({categories.length})</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setOnlyLowStock((v) => !v)}
                    className={`h-9 px-3 rounded-lg border text-xs font-bold whitespace-nowrap transition ${
                      onlyLowStock
                        ? "bg-amber-500 text-white border-amber-500"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {onlyLowStock ? `Stok Rendah (${lowStockCount}) ✓` : `Filter Stok Rendah (${lowStockCount})`}
                  </button>
                </div>

                {/* Bulk Checklist & Add Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                  <button
                    type="button"
                    onClick={handleToggleChecklistAllLowStock}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-bold transition"
                  >
                    {allLowStockChecked ? (
                      <CheckSquare className="h-4 w-4 text-amber-700" />
                    ) : (
                      <Square className="h-4 w-4 text-amber-700" />
                    )}
                    {allLowStockChecked
                      ? `Batal Checklist Stok Rendah (${visibleLowStockItems.length})`
                      : `Checklist Semua Stok Rendah (${visibleLowStockItems.length})`}
                  </button>

                  <Button
                    type="button"
                    size="sm"
                    disabled={selectedProductIds.size === 0}
                    onClick={handleAddSelectedToSp}
                    className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Tambahkan {selectedProductIds.size} Item ke SP
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-0 flex-1">
                {loadingProducts ? (
                  <div className="py-10 text-center text-xs text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1 text-emerald-600" />
                    Memuat Master Data...
                  </div>
                ) : filteredProducts.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-400 px-4">
                    Tidak ada produk pada filter ini. Matikan filter stok rendah atau tambah item manual di panel sebelah.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-auto border-t border-slate-200 divide-y divide-slate-100 text-xs">
                    {visiblePickerProducts.map((p) => {
                      const checked = selectedProductIds.has(p.id);
                      const low = isLowStockProduct(p);
                      const unitName = p.units?.[0]?.unitName || p.baseUnit || "Pcs";
                      const alreadyInSp = items.some((it) => it.productId === p.id);
                      return (
                        <label
                          key={p.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer transition ${
                            checked ? "bg-emerald-50" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleProductCheck(p.id)}
                              className="h-4 w-4 rounded accent-emerald-600 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 leading-snug break-words">
                                {p.name}
                                {alreadyInSp && (
                                  <span className="ml-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                    Di SP
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {p.category || "-"} &bull; Satuan: <strong>{unitName}</strong>
                              </p>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md shrink-0 ${
                              p.totalStock <= 0
                                ? "bg-rose-100 text-rose-700"
                                : low
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            Stok: {p.totalStock}
                          </span>
                        </label>
                      );
                    })}
                    {filteredProducts.length > visiblePickerCount && (
                      <button
                        type="button"
                        onClick={() => setVisiblePickerCount((c) => c + 80)}
                        className="w-full py-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                      >
                        Tampilkan lebih banyak ({filteredProducts.length - visiblePickerCount} tersisa)
                      </button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Manual Item Input */}
            <Card className="xl:col-span-4 bg-white border-indigo-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold text-slate-900">
                  2B. Tambah Item Manual (Isi Sendiri)
                </CardTitle>
                <CardDescription className="text-xs">
                  Untuk barang baru atau produk yang belum ada di Master Data.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAddManualItem} className="space-y-3 text-xs">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Nama Barang / Obat *</label>
                    <Input
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="Contoh: Paracetamol 500mg Sirup 60ml"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Satuan *</label>
                      <Input
                        value={manualUnit}
                        onChange={(e) => setManualUnit(e.target.value)}
                        placeholder="Box / Strip / Fls"
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Jumlah *</label>
                      <Input
                        type="number"
                        min={1}
                        value={manualQty}
                        onChange={(e) => setManualQty(Math.max(1, Number(e.target.value) || 1))}
                        className="h-9 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Keterangan (Opsional)</label>
                    <Input
                      value={manualNotes}
                      onChange={(e) => setManualNotes(e.target.value)}
                      placeholder="Contoh: ED minimal 1 tahun / merek bebas"
                      className="h-9 text-xs"
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full h-9 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1.5" />
                    Tambah Item Manual ke SP
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* SP Items Table */}
          <Card className="bg-white border-slate-200 overflow-hidden">
            <CardHeader className="pb-2.5 flex flex-row flex-wrap items-center justify-between gap-2 bg-slate-50 border-b">
              <div>
                <CardTitle className="text-sm font-bold text-slate-900">
                  3. Daftar Item pada Surat Pesanan ({items.length} jenis &bull; {totalSpQty} total qty)
                </CardTitle>
                <CardDescription className="text-[11px]">
                  Ubah nama, satuan, jumlah, atau keterangan langsung sebelum simpan/cetak PDF A4.
                </CardDescription>
              </div>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Kosongkan semua item pada draft SP ini?")) setItems([]);
                  }}
                  className="text-xs font-bold text-rose-600 hover:underline flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Kosongkan
                </button>
              )}
            </CardHeader>

            {items.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 px-4">
                Belum ada item di Surat Pesanan. Pilih produk stok rendah di atas atau tambahkan item manual.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-xs text-left">
                  <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] border-b">
                    <tr>
                      <th className="p-2.5 w-10 text-center">No</th>
                      <th className="p-2.5">Nama Barang / Obat</th>
                      <th className="p-2.5 w-28">Satuan</th>
                      <th className="p-2.5 w-24 text-center">Jumlah</th>
                      <th className="p-2.5 w-48">Keterangan</th>
                      <th className="p-2.5 w-14 text-center">Hapus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((it, idx) => (
                      <tr key={it.id} className="hover:bg-slate-50/70">
                        <td className="p-2.5 text-center text-slate-400 font-mono">{idx + 1}</td>
                        <td className="p-2">
                          <Input
                            value={it.name}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x))
                              )
                            }
                            className="h-8 text-xs font-semibold"
                          />
                          <div className="flex items-center gap-2 mt-1 text-[10px]">
                            <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                              {it.source === "MASTER" ? "Master Data" : "Manual"}
                            </Badge>
                            {it.currentStock !== null && it.currentStock !== undefined && (
                              <span className="text-slate-500">Stok saat ini: {it.currentStock}</span>
                            )}
                          </div>
                        </td>
                        <td className="p-2 align-top">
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
                        <td className="p-2 align-top">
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
                        <td className="p-2 align-top">
                          <Input
                            value={it.notes || ""}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) => (x.id === it.id ? { ...x, notes: e.target.value } : x))
                              )
                            }
                            placeholder="Opsional"
                            className="h-8 text-xs"
                          />
                        </td>
                        <td className="p-2 align-top text-center">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="Hapus item"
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

            {/* Action Buttons */}
            <div className="p-4 bg-slate-50 border-t flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving || items.length === 0}
                onClick={async () => {
                  await saveOrder("DRAFT");
                }}
                className="h-10 text-xs font-bold border-slate-300 bg-white"
              >
                {saving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileText className="h-4 w-4 mr-1.5" />}
                Simpan Draft SP
              </Button>
              <Button
                type="button"
                disabled={saving || items.length === 0}
                onClick={async () => {
                  const saved = await saveOrder("DRAFT");
                  if (saved) triggerPdfDownload(saved.pdfUrl);
                }}
                className="h-10 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white"
              >
                <Download className="h-4 w-4 mr-1.5" />
                Simpan &amp; Download PDF A4
              </Button>
              <Button
                type="button"
                disabled={saving || items.length === 0}
                onClick={async () => {
                  const saved = await saveOrder("SENT");
                  if (saved) await handleSendViaWa(saved);
                }}
                className="h-10 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Send className="h-4 w-4 mr-1.5" />
                Simpan &amp; Kirim WA PBF
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* === TAB 2: RIWAYAT SURAT PESANAN === */}
      {activeTab === "HISTORY" && (
        <Card className="bg-white border-slate-200">
          <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-slate-900">
                Riwayat Surat Pesanan PBF ({filteredHistory.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Setiap SP memiliki link unik yang langsung mengunduh PDF A4 ketika dibuka dari WhatsApp.
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Cari No. SP, PBF, atau barang..."
                className="h-9 pl-8 text-xs"
              />
            </div>
          </CardHeader>

          <CardContent className="space-y-3 text-xs">
            {loading ? (
              <div className="py-10 text-center text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1 text-emerald-600" />
                Memuat riwayat SP...
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="py-10 text-center text-slate-400 border border-dashed rounded-xl">
                Belum ada Surat Pesanan yang disimpan.
              </div>
            ) : (
              filteredHistory.map((sp) => {
                const totalQty = sp.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
                return (
                  <div
                    key={sp.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-black text-sm text-slate-900">
                            {sp.spNumber}
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            {sp.spType}
                          </Badge>
                          <select
                            value={sp.status}
                            onChange={(e) => handleStatusChange(sp, e.target.value as SpStatus)}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border cursor-pointer ${
                              sp.status === "COMPLETED"
                                ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                : sp.status === "SENT"
                                ? "bg-sky-100 text-sky-800 border-sky-300"
                                : "bg-amber-100 text-amber-800 border-amber-300"
                            }`}
                          >
                            <option value="DRAFT">DRAFT</option>
                            <option value="SENT">DIKIRIM</option>
                            <option value="COMPLETED">SELESAI</option>
                          </select>
                        </div>
                        <p className="text-slate-700 font-semibold mt-1">
                          {sp.supplierName}
                          {sp.supplierPhone && (
                            <span className="text-slate-400 font-mono font-normal ml-2">
                              WA: {sp.supplierPhone}
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Tanggal: {formatDateIndo(sp.orderDate)} &bull;{" "}
                          <strong>{sp.items.length} jenis item</strong> ({totalQty} total qty)
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={sp.previewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold"
                          title="Preview PDF di tab baru"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Preview
                        </a>
                        <button
                          type="button"
                          onClick={() => triggerPdfDownload(sp.pdfUrl)}
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-slate-900 text-white hover:bg-slate-800 font-bold"
                        >
                          <Download className="h-3.5 w-3.5" /> PDF A4
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyShareLink(sp)}
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold"
                        >
                          {copiedId === sp.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedId === sp.id ? "Tersalin" : "Link"}
                        </button>
                        <button
                          type="button"
                          disabled={sendingWaId === sp.id}
                          onClick={() => handleSendViaWa(sp)}
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 font-bold"
                        >
                          {sendingWaId === sp.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" />
                          )}
                          Kirim WA
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLoadOrderToEdit(sp)}
                          className="p-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          title="Edit SP"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(sp)}
                          className="p-2 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                          title="Hapus SP & nonaktifkan link"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 truncate">
                      Item: {sp.items.map((it) => `${it.name} (${it.qty} ${it.unit})`).join(", ")}
                    </p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
