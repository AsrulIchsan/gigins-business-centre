"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Boxes,
  Plus,
  Search,
  Pencil,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Save,
  TrendingUp,
  Trash2,
  Minus,
  CalendarDays,
  Layers,
  MapPin,
  Check,
  X,
  ArrowUpDown,
} from "lucide-react";
import { MockProduct, MockBatch } from "@/lib/mock-data";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import {
  formatRupiah,
  calculateMarginPercentage,
  getDaysUntilExpiration,
  getExpirationBadge,
} from "@/lib/utils";
import { InventoryNavTabs } from "@/components/inventory/inventory-nav-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface EditableBatchRow {
  localKey: string;
  id?: string;
  batchNumber: string;
  purchaseDate: string; // YYYY-MM-DD or ""
  expiredDate: string; // YYYY-MM-DD
  quantity: number;
  buyPrice: number;
}

function toDateInputValue(iso?: string | null): string {
  if (!iso) return "";
  const match = String(iso).match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function getTodayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return "-";
  const datePart = toDateInputValue(iso);
  if (!datePart) return "-";
  const d = new Date(`${datePart}T00:00:00.000Z`);
  if (isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

function getPrimaryBatch(product: MockProduct): MockBatch | null {
  const list = product.batches || [];
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => {
    if (!a.expiredDate && !b.expiredDate) return 0;
    if (!a.expiredDate) return 1;
    if (!b.expiredDate) return -1;
    return new Date(a.expiredDate).getTime() - new Date(b.expiredDate).getTime();
  });
  // FEFO: prefer earliest batch that still has positive stock
  return sorted.find((b) => Number(b.quantity) > 0) || sorted[0];
}

function getCompactExpBadge(expiredDate: string) {
  const days = getDaysUntilExpiration(expiredDate);
  if (days < 0) {
    return { text: `ED ${Math.abs(days)}h`, cls: "bg-red-600 text-white" };
  }
  if (days <= 30) {
    return { text: `H-${days}`, cls: "bg-rose-100 text-rose-800 border border-rose-200" };
  }
  if (days <= 90) {
    return { text: `H-${days}`, cls: "bg-amber-100 text-amber-800 border border-amber-200" };
  }
  if (days <= 180) {
    return { text: `H-${days}`, cls: "bg-yellow-50 text-yellow-800 border border-yellow-200" };
  }
  return { text: "Aman", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" };
}

type MasterSortOption =
  | "NAME_ASC"
  | "NAME_DESC"
  | "SELL_DESC"
  | "SELL_ASC"
  | "HPP_DESC"
  | "HPP_ASC"
  | "PROFIT_RP_DESC"
  | "PROFIT_RP_ASC"
  | "PROFIT_PCT_DESC"
  | "PROFIT_PCT_ASC"
  | "STOCK_DESC"
  | "STOCK_ASC"
  | "EXP_ASC"
  | "LOC_ASC";

export default function MasterDataPage() {
  const { activeBusiness } = useBusinessStore();
  const { user } = useAuth();
  const slug = activeBusiness?.slug || "apotik-tamansari";
  const isPharmacy = activeBusiness?.type === "PHARMACY";
  const canEdit =
    user?.role === "OWNER" ||
    user?.role === "DEVELOPER" ||
    user?.role === "MANAJER" ||
    user?.role === "ADMIN" ||
    user?.role === "APOTEKER" ||
    user?.role === "KASIR";
  const canViewHpp = canEdit;

  const [products, setProducts] = useState<MockProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<MasterSortOption>("NAME_ASC");
  const [stockFilter, setStockFilter] = useState<"ALL" | "LOW" | "NEG" | "EXP90">("ALL");
  const [visibleCount, setVisibleCount] = useState(100);

  // Unified Edit Modal (Harga Jual Rp, HPP Rp, % Keuntungan Otomatis, Batch/Tgl Beli/Expired/Stok)
  const [editingProduct, setEditingProduct] = useState<MockProduct | null>(null);
  const [editUnitIndex, setEditUnitIndex] = useState(0);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editBarcode, setEditBarcode] = useState("");
  const [editHpp, setEditHpp] = useState<number>(0);
  const [editSellPrice, setEditSellPrice] = useState<number>(0);
  const [editBatches, setEditBatches] = useState<EditableBatchRow[]>([]);
  const [editReason, setEditReason] = useState("");
  const [editNotice, setEditNotice] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Add Product Modal (HPP Rp + Harga Jual Rp -> % Keuntungan otomatis + Batch Awal)
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [newBaseUnit, setNewBaseUnit] = useState("Pcs");
  const [newHpp, setNewHpp] = useState<number>(0);
  const [newSellPrice, setNewSellPrice] = useState<number>(0);
  const [newStock, setNewStock] = useState<number>(0);
  const [newBatchNumber, setNewBatchNumber] = useState("");
  const [newPurchaseDate, setNewPurchaseDate] = useState(() => getTodayDateInput());
  const [newExpiredDate, setNewExpiredDate] = useState("");
  const [isSavingNew, setIsSavingNew] = useState(false);

  // Inline quick-edit for Lokasi Obat / Produk directly in table
  const [inlineLocId, setInlineLocId] = useState<string | null>(null);
  const [inlineLocValue, setInlineLocValue] = useState("");
  const [savingLocId, setSavingLocId] = useState<string | null>(null);

  const loadProducts = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/products?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (data?.success && Array.isArray(data.products)) {
        setProducts(data.products);
      }
    } catch (err) {
      console.error("Gagal memuat master data:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    setVisibleCount(100);
  }, [search, categoryFilter, sortBy, stockFilter]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [products]);

  const locations = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      const loc = (p.location || "").trim();
      if (loc) set.add(loc);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (categoryFilter !== "ALL" && p.category !== categoryFilter) return false;
      if (stockFilter === "LOW" && p.totalStock > p.minStock) return false;
      if (stockFilter === "NEG" && p.totalStock >= 0) return false;
      if (stockFilter === "EXP90") {
        const primary = getPrimaryBatch(p);
        if (!primary || !primary.expiredDate || Number(primary.quantity) <= 0) return false;
        if (getDaysUntilExpiration(primary.expiredDate) > 90) return false;
      }
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          (p.genericName || "").toLowerCase().includes(q) ||
          (p.barcode || "").toLowerCase().includes(q) ||
          (p.category || "").toLowerCase().includes(q) ||
          (p.location || "").toLowerCase().includes(q)
        );
      }
      return true;
    });

    const getBuy = (p: MockProduct) => Number(p.units[0]?.buyPrice || 0);
    const getSell = (p: MockProduct) => Number(p.units[0]?.sellPrice || 0);
    const getProfitRp = (p: MockProduct) => getSell(p) - getBuy(p);
    const getProfitPct = (p: MockProduct) => {
      const b = getBuy(p);
      return b > 0 ? calculateMarginPercentage(b, getSell(p)) : -Infinity;
    };
    const getExpMs = (p: MockProduct) => {
      const primary = getPrimaryBatch(p);
      if (!primary?.expiredDate) return Infinity;
      const ms = new Date(primary.expiredDate).getTime();
      return isNaN(ms) ? Infinity : ms;
    };
    const tieBreak = (a: MockProduct, b: MockProduct) => a.name.localeCompare(b.name, "id");

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case "NAME_DESC":
          return b.name.localeCompare(a.name, "id");
        case "SELL_DESC":
          return getSell(b) - getSell(a) || tieBreak(a, b);
        case "SELL_ASC":
          return getSell(a) - getSell(b) || tieBreak(a, b);
        case "HPP_DESC":
          return getBuy(b) - getBuy(a) || tieBreak(a, b);
        case "HPP_ASC":
          return getBuy(a) - getBuy(b) || tieBreak(a, b);
        case "PROFIT_RP_DESC":
          return getProfitRp(b) - getProfitRp(a) || tieBreak(a, b);
        case "PROFIT_RP_ASC":
          return getProfitRp(a) - getProfitRp(b) || tieBreak(a, b);
        case "PROFIT_PCT_DESC":
          return getProfitPct(b) - getProfitPct(a) || tieBreak(a, b);
        case "PROFIT_PCT_ASC": {
          const pa = getBuy(a) > 0 ? calculateMarginPercentage(getBuy(a), getSell(a)) : Infinity;
          const pb = getBuy(b) > 0 ? calculateMarginPercentage(getBuy(b), getSell(b)) : Infinity;
          return pa - pb || tieBreak(a, b);
        }
        case "STOCK_DESC":
          return Number(b.totalStock) - Number(a.totalStock) || tieBreak(a, b);
        case "STOCK_ASC":
          return Number(a.totalStock) - Number(b.totalStock) || tieBreak(a, b);
        case "EXP_ASC":
          return getExpMs(a) - getExpMs(b) || tieBreak(a, b);
        case "LOC_ASC": {
          const la = (a.location || "").trim();
          const lb = (b.location || "").trim();
          if (!la && !lb) return tieBreak(a, b);
          if (!la) return 1;
          if (!lb) return -1;
          return la.localeCompare(lb, "id") || tieBreak(a, b);
        }
        case "NAME_ASC":
        default:
          return tieBreak(a, b);
      }
    });
  }, [products, search, categoryFilter, sortBy, stockFilter]);

  const visibleRows = filtered.slice(0, visibleCount);

  const stats = useMemo(() => {
    const totalSku = products.length;
    const lowCount = products.filter((p) => p.totalStock <= p.minStock).length;
    const negCount = products.filter((p) => p.totalStock < 0).length;
    const expSoonCount = products.filter((p) => {
      const primary = getPrimaryBatch(p);
      return (
        primary &&
        Boolean(primary.expiredDate) &&
        Number(primary.quantity) > 0 &&
        getDaysUntilExpiration(primary.expiredDate as string) <= 90
      );
    }).length;
    const totalAsset = products.reduce((sum, p) => {
      const unitBuy = p.units[0]?.buyPrice || 0;
      return sum + p.totalStock * unitBuy;
    }, 0);
    return { totalSku, lowCount, negCount, expSoonCount, totalAsset };
  }, [products]);

  const openEditModal = (product: MockProduct) => {
    const u = product.units[0];
    setEditingProduct(product);
    setEditUnitIndex(0);
    setEditName(product.name);
    setEditCategory(product.category || "Umum");
    setEditLocation(product.location || "");
    setEditBarcode(product.barcode || "");
    setEditHpp(u ? Number(u.buyPrice || 0) : 0);
    setEditSellPrice(u ? Number(u.sellPrice || 0) : 0);
    setEditBatches(
      (product.batches || []).map((b, idx) => ({
        localKey: b.id || `existing-${idx}-${Date.now()}`,
        id: b.id,
        batchNumber: b.batchNumber,
        purchaseDate: toDateInputValue(b.purchaseDate),
        expiredDate: toDateInputValue(b.expiredDate),
        quantity: Number(b.quantity || 0),
        buyPrice: Number(b.buyPrice || (u ? u.buyPrice : 0) || 0),
      }))
    );
    setEditReason("");
    setEditNotice(null);
  };

  const handleAddBatchRow = () => {
    const today = getTodayDateInput();
    const compactDate = today.replace(/-/g, "");
    const nextNum = editBatches.length + 1;
    const baseUnitObj = editingProduct?.units.find((u) => u.isBaseUnit) || editingProduct?.units[0];
    const defaultBuy = editUnitIndex === 0 ? editHpp : Number(baseUnitObj?.buyPrice || editHpp || 0);
    setEditBatches((prev) => [
      ...prev,
      {
        localKey: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        batchNumber: `BCH-${compactDate}-${String(nextNum).padStart(2, "0")}`,
        purchaseDate: today,
        expiredDate: "",
        quantity: 0,
        buyPrice: defaultBuy,
      },
    ]);
  };

  const handleUpdateBatchField = <K extends keyof EditableBatchRow>(
    localKey: string,
    field: K,
    value: EditableBatchRow[K]
  ) => {
    setEditBatches((prev) =>
      prev.map((row) => (row.localKey === localKey ? { ...row, [field]: value } : row))
    );
  };

  const handleRemoveBatchRow = (localKey: string) => {
    setEditBatches((prev) => prev.filter((row) => row.localKey !== localKey));
  };

  const handleSaveInlineLocation = async (product: MockProduct) => {
    const trimmed = inlineLocValue.trim();
    if (trimmed === (product.location || "").trim()) {
      setInlineLocId(null);
      return;
    }
    setSavingLocId(product.id);
    try {
      const res = await fetch("/api/products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          productId: product.id,
          productName: product.name,
          oldData: { location: product.location || "" },
          newData: { location: trimmed || null },
          reason: "Update lokasi obat dari tabel Master Data",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        alert(json?.message || "Gagal menyimpan lokasi.");
        return;
      }
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, location: trimmed } : p))
      );
      setInlineLocId(null);
    } catch {
      alert("Terjadi kesalahan saat menyimpan lokasi.");
    } finally {
      setSavingLocId(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    if (!editName.trim()) {
      alert("Nama produk wajib diisi.");
      return;
    }

    const seenNums = new Set<string>();
    for (const b of editBatches) {
      if (!b.batchNumber.trim()) {
        alert("Nomor batch tidak boleh kosong.");
        return;
      }
      const key = b.batchNumber.trim().toLowerCase();
      if (seenNums.has(key)) {
        alert(`Nomor batch "${b.batchNumber}" duplikat! Harap bedakan nomor tiap batch.`);
        return;
      }
      seenNums.add(key);
    }

    const computedTotalStock = editBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);

    setIsSavingEdit(true);
    try {
      const targetUnit = editingProduct.units[editUnitIndex] || {
        id: undefined,
        unitName: editingProduct.baseUnit || "Pcs",
        conversionFactor: 1,
        isBaseUnit: true,
        buyPrice: editHpp,
        sellPrice: editSellPrice,
      };
      const updatedUnits = editingProduct.units.map((u, i) =>
        i === editUnitIndex
          ? {
              unitName: u.unitName,
              conversionFactor: Number(u.conversionFactor || 1),
              isBaseUnit: Boolean(u.isBaseUnit),
              buyPrice: Number(editHpp || 0),
              sellPrice: Number(editSellPrice || 0),
            }
          : {
              unitName: u.unitName,
              conversionFactor: Number(u.conversionFactor || 1),
              isBaseUnit: Boolean(u.isBaseUnit),
              buyPrice: Number(u.buyPrice || 0),
              sellPrice: Number(u.sellPrice || 0),
            }
      );

      const res = await fetch("/api/products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          productId: editingProduct.id,
          productName: editName.trim(),
          oldData: {
            name: editingProduct.name,
            category: editingProduct.category,
            location: editingProduct.location || "",
            barcode: editingProduct.barcode,
            totalStock: editingProduct.totalStock,
            buyPrice: targetUnit.buyPrice,
            sellPrice: targetUnit.sellPrice,
            batchCount: editingProduct.batches?.length || 0,
          },
          newData: {
            name: editName.trim(),
            category: editCategory.trim() || "Umum",
            location: editLocation.trim() || null,
            barcode: editBarcode.trim(),
            totalStock: computedTotalStock,
            units:
              updatedUnits.length > 0
                ? updatedUnits
                : [
                    {
                      unitName: targetUnit.unitName,
                      conversionFactor: 1,
                      isBaseUnit: true,
                      buyPrice: Number(editHpp || 0),
                      sellPrice: Number(editSellPrice || 0),
                    },
                  ],
            batches: editBatches.map((b) => ({
              id: b.id,
              batchNumber: b.batchNumber.trim(),
              purchaseDate: b.purchaseDate || null,
              expiredDate: b.expiredDate || null,
              quantity: Number(b.quantity || 0),
              buyPrice: Number(b.buyPrice || 0),
            })),
          },
          reason: editReason.trim() || "Perubahan harga/HPP/batch/expired via Master Data",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        alert(json?.message || "Gagal menyimpan perubahan produk.");
        return;
      }

      if (json?.meta?.softZeroedBatches > 0) {
        setEditNotice(
          `${json.meta.softZeroedBatches} batch lama yang sudah memiliki riwayat transaksi di-set Qty 0 agar histori faktur tetap aman.`
        );
      }
      setEditingProduct(null);
      await loadProducts();
    } catch {
      alert("Terjadi kesalahan saat menyimpan perubahan.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleSaveNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      alert("Nama produk wajib diisi.");
      return;
    }

    setIsSavingNew(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug: slug,
          name: newName.trim(),
          genericName: "",
          category: newCategory.trim() || "Umum",
          location: newLocation.trim() || null,
          barcode: newBarcode.trim() || undefined,
          baseUnit: newBaseUnit.trim() || "Pcs",
          buyPrice: Number(newHpp || 0),
          sellPrice: Number(newSellPrice || 0),
          initialStock: Number(newStock || 0),
          batchNumber: newBatchNumber.trim() || undefined,
          purchaseDate: newPurchaseDate || null,
          expiredDate: newExpiredDate || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        alert(json?.message || "Gagal menambah produk baru.");
        return;
      }
      setIsAddOpen(false);
      setNewName("");
      setNewCategory("");
      setNewLocation("");
      setNewBarcode("");
      setNewBaseUnit("Pcs");
      setNewHpp(0);
      setNewSellPrice(0);
      setNewStock(0);
      setNewBatchNumber("");
      setNewPurchaseDate(getTodayDateInput());
      setNewExpiredDate("");
      await loadProducts();
    } catch {
      alert("Terjadi kesalahan saat menambah produk.");
    } finally {
      setIsSavingNew(false);
    }
  };

  const editTotalBatchStock = editBatches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
  const removedExistingCount = editingProduct
    ? (editingProduct.batches || []).filter(
        (orig) => !editBatches.some((b) => b.id && b.id === orig.id)
      ).length
    : 0;

  const editProfitRp = editSellPrice - editHpp;
  const editProfitPct = editHpp > 0 ? calculateMarginPercentage(editHpp, editSellPrice) : 0;

  const newProfitRp = newSellPrice - newHpp;
  const newProfitPct = newHpp > 0 ? calculateMarginPercentage(newHpp, newSellPrice) : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 rounded-xl border shadow-xs">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2">
            <Boxes className={`h-5 w-5 ${isPharmacy ? "text-emerald-600" : "text-amber-600"}`} />
            Master Data — Harga Jual, HPP &amp; Stok
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Ubah nama, kategori, stok, harga beli (HPP), dan harga jual (Rp). Persen keuntungan dihitung otomatis dari selisih harga jual &amp; HPP.
          </p>
        </div>

        {canEdit && (
          <Button
            size="sm"
            onClick={() => setIsAddOpen(true)}
            className={`text-xs font-bold text-white ${
              isPharmacy ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"
            }`}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Tambah Produk Baru
          </Button>
        )}
      </div>

      {/* Unified Section Tabs: Master Data | PBF & Tagihan */}
      <InventoryNavTabs />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="bg-white border-slate-200">
          <CardHeader className="p-3.5">
            <CardDescription className="text-[11px]">Total SKU</CardDescription>
            <CardTitle className="text-lg sm:text-xl font-bold text-slate-900">
              {stats.totalSku.toLocaleString("id-ID")}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="bg-amber-50/40 border-amber-200">
          <CardHeader className="p-3.5">
            <CardDescription className="text-[11px] text-amber-800">Stok Menipis (&lt;3)</CardDescription>
            <CardTitle className="text-lg sm:text-xl font-bold text-amber-900">
              {stats.lowCount.toLocaleString("id-ID")}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="bg-rose-50/40 border-rose-200">
          <CardHeader className="p-3.5">
            <CardDescription className="text-[11px] text-rose-800">Stok Negatif</CardDescription>
            <CardTitle className="text-lg sm:text-xl font-bold text-rose-900">
              {stats.negCount.toLocaleString("id-ID")}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="bg-emerald-50/40 border-emerald-200">
          <CardHeader className="p-3.5">
            <CardDescription className="text-[11px] text-emerald-800">Nilai Modal Stok</CardDescription>
            <CardTitle className="text-base sm:text-lg font-bold font-mono text-emerald-900">
              {canViewHpp ? formatRupiah(stats.totalAsset) : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Cari nama produk, SKU / barcode, kategori, atau lokasi rak..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-white text-xs h-9"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
        >
          <option value="ALL">Semua Kategori ({categories.length})</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="relative flex items-center">
          <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 pointer-events-none absolute left-2.5" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as MasterSortOption)}
            aria-label="Urutkan produk"
            className="h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 w-full sm:w-auto"
          >
            <option value="NAME_ASC">Urutkan: Nama (A → Z)</option>
            <option value="NAME_DESC">Urutkan: Nama (Z → A)</option>
            <option value="SELL_DESC">Harga Jual: Tertinggi</option>
            <option value="SELL_ASC">Harga Jual: Terendah</option>
            {canViewHpp && <option value="HPP_DESC">HPP: Tertinggi</option>}
            {canViewHpp && <option value="HPP_ASC">HPP: Terendah</option>}
            {canViewHpp && <option value="PROFIT_RP_DESC">Keuntungan (Rp): Tertinggi</option>}
            {canViewHpp && <option value="PROFIT_RP_ASC">Keuntungan (Rp): Terendah</option>}
            {canViewHpp && <option value="PROFIT_PCT_DESC">Margin (%): Tertinggi</option>}
            {canViewHpp && <option value="PROFIT_PCT_ASC">Margin (%): Terendah</option>}
            <option value="STOCK_DESC">Stok: Terbanyak</option>
            <option value="STOCK_ASC">Stok: Terdikit</option>
            {isPharmacy && <option value="EXP_ASC">Expired: Terdekat</option>}
            <option value="LOC_ASC">Lokasi Rak: A → Z</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-1">
          {[
            { key: "ALL", label: "Semua" },
            { key: "LOW", label: "Menipis" },
            { key: "NEG", label: "Negatif" },
            ...(isPharmacy
              ? [{ key: "EXP90", label: `Segera ED${stats.expSoonCount > 0 ? ` (${stats.expSoonCount})` : ""}` }]
              : []),
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStockFilter(f.key as typeof stockFilter)}
              className={`px-3 h-9 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                stockFilter === f.key
                  ? f.key === "EXP90"
                    ? "bg-rose-600 text-white border-rose-600"
                    : "bg-slate-800 text-white border-slate-800"
                  : f.key === "EXP90" && stats.expSoonCount > 0
                  ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {editNotice && (
        <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-2.5 rounded-xl text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>{editNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setEditNotice(null)}
            className="text-[11px] font-bold text-amber-700 hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Products Table */}
      <div className="bg-white rounded-xl border shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            Memuat katalog produk dari Neon Postgres...
          </div>
        ) : (
          <>
          <div className="md:hidden px-3 py-1.5 text-[10px] text-slate-500 bg-slate-50/80 border-b flex items-center justify-between">
            <span>Geser tabel ke kanan untuk melihat semua kolom</span>
            <span className="font-mono font-bold">&rarr;</span>
          </div>
          <div className="overflow-x-auto">
            <table className={`w-full text-left text-xs ${isPharmacy ? "min-w-[1080px]" : "min-w-[920px]"}`}>
              <thead className="bg-slate-50 border-b text-slate-500 font-semibold uppercase text-[10px]">
                <tr>
                  <th className="p-3">Produk &amp; SKU</th>
                  <th className="p-3">Kategori</th>
                  <th className="p-3">{isPharmacy ? "Lokasi Obat" : "Lokasi Produk"}</th>
                  <th className="p-3">Satuan</th>
                  <th className="p-3">Batch &amp; Tgl Beli</th>
                  {isPharmacy && <th className="p-3">Expired</th>}
                  {canViewHpp && <th className="p-3 text-right">HPP (Rp)</th>}
                  <th className="p-3 text-right">Harga Jual (Rp)</th>
                  {canViewHpp && <th className="p-3 text-right">Keuntungan</th>}
                  <th className="p-3 text-right">Stok</th>
                  {canEdit && <th className="p-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y text-slate-700">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={isPharmacy ? (canEdit ? 11 : 8) : (canEdit ? 10 : 7)} className="p-8 text-center text-slate-400">
                      Produk tidak ditemukan.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((product) => {
                    const u = product.units[0];
                    const buy = u ? Number(u.buyPrice || 0) : 0;
                    const sell = u ? Number(u.sellPrice || 0) : 0;
                    const profitRp = sell - buy;
                    const profitPct = buy > 0 ? calculateMarginPercentage(buy, sell) : 0;
                    const isLow = product.totalStock <= product.minStock;
                    const isNeg = product.totalStock < 0;
                    const primaryBatch = getPrimaryBatch(product);
                    const batchCount = product.batches?.length || 0;
                    const expBadge =
                      primaryBatch && primaryBatch.expiredDate
                        ? getCompactExpBadge(primaryBatch.expiredDate)
                        : null;

                    return (
                      <tr key={product.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-3">
                          <div className="font-semibold text-slate-900 whitespace-normal break-words max-w-xs">
                            {product.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            {product.barcode || "-"}
                          </div>
                        </td>
                        <td className="p-3">
                          <Badge variant="secondary" className="text-[10px]">
                            {product.category}
                          </Badge>
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {canEdit && inlineLocId === product.id ? (
                            <div className="flex items-center gap-1">
                              <Input
                                autoFocus
                                list="master-loc-list"
                                value={inlineLocValue}
                                onChange={(e) => setInlineLocValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleSaveInlineLocation(product);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setInlineLocId(null);
                                  }
                                }}
                                placeholder="Mis. Rak A-1"
                                disabled={savingLocId === product.id}
                                className="h-7 w-28 text-[11px] px-2"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveInlineLocation(product)}
                                disabled={savingLocId === product.id}
                                className="h-7 w-6 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 disabled:opacity-50"
                                title="Simpan lokasi"
                              >
                                {savingLocId === product.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Check className="h-3 w-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setInlineLocId(null)}
                                disabled={savingLocId === product.id}
                                className="h-7 w-6 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"
                                title="Batal"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : canEdit ? (
                            <button
                              type="button"
                              onClick={() => {
                                setInlineLocId(product.id);
                                setInlineLocValue(product.location || "");
                              }}
                              className={`group inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] transition-colors ${
                                product.location
                                  ? "bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100 font-semibold"
                                  : "bg-slate-50 border-dashed border-slate-300 text-slate-400 hover:border-emerald-400 hover:text-emerald-700"
                              }`}
                              title="Klik untuk ubah lokasi obat"
                            >
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span>{product.location || "Isi lokasi"}</span>
                              <Pencil className="h-2.5 w-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </button>
                          ) : product.location ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-800">
                              <MapPin className="h-3 w-3 shrink-0" />
                              {product.location}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">-</span>
                          )}
                        </td>
                        <td className="p-3 font-medium text-slate-700">
                          {product.units.map((un) => un.unitName).join(", ") || product.baseUnit}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          {primaryBatch ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[11px] font-semibold text-slate-800">
                                  {primaryBatch.batchNumber}
                                </span>
                                {batchCount > 1 && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    +{batchCount - 1} batch
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                                <CalendarDays className="h-3 w-3" />
                                Beli: {formatDateShort(primaryBatch.purchaseDate)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">-</span>
                          )}
                        </td>
                        {isPharmacy && (
                          <td className="p-3 whitespace-nowrap">
                            {primaryBatch && expBadge ? (
                              <div className="space-y-0.5">
                                <div className="font-mono text-[11px] font-bold text-slate-800">
                                  {formatDateShort(primaryBatch.expiredDate)}
                                </div>
                                <span className={`inline-block text-[9px] font-bold px-1.5 py-0.5 rounded ${expBadge.cls}`}>
                                  {expBadge.text}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">-</span>
                            )}
                          </td>
                        )}
                        {canViewHpp && (
                          <td className="p-3 text-right font-mono text-slate-600 whitespace-nowrap">
                            {formatRupiah(buy)}
                          </td>
                        )}
                        <td className="p-3 text-right font-mono font-bold text-emerald-800 whitespace-nowrap">
                          {formatRupiah(sell)}
                        </td>
                        {canViewHpp && (
                          <td className="p-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-block font-mono text-[11px] font-bold px-1.5 py-0.5 rounded ${
                                profitRp < 0
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {profitPct}% ({formatRupiah(profitRp)})
                            </span>
                          </td>
                        )}
                        <td className="p-3 text-right whitespace-nowrap">
                          <span
                            className={`font-bold font-mono ${
                              isNeg
                                ? "text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded"
                                : isLow
                                ? "text-amber-700"
                                : "text-slate-900"
                            }`}
                          >
                            {product.totalStock}
                          </span>{" "}
                          <span className="text-[10px] text-slate-400">{product.baseUnit}</span>
                        </td>
                        {canEdit && (
                          <td className="p-3 text-right whitespace-nowrap">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditModal(product)}
                              className="h-7 px-2.5 text-xs font-semibold border-emerald-300 text-emerald-800 hover:bg-emerald-50 gap-1"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          </>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-3 border-t bg-slate-50 text-xs text-slate-600">
          <span>
            {isLoading
              ? "Memuat katalog..."
              : `Menampilkan ${visibleRows.length} dari ${filtered.length} produk (total ${products.length})`}
          </span>
          {filtered.length > visibleCount && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setVisibleCount((c) => c + 100)}
              className="text-xs h-7 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
            >
              Tampilkan 100 produk lagi ({filtered.length - visibleCount} tersisa)
            </Button>
          )}
        </div>
      </div>

      {/* UNIFIED EDIT MODAL: Harga Jual (Rp), HPP (Rp), % Keuntungan Otomatis, Batch/Tgl Beli/Expired & Stok */}
      {editingProduct && (
        <Dialog open={!!editingProduct} onOpenChange={(open) => !open && setEditingProduct(null)}>
          <DialogContent onClose={() => setEditingProduct(null)} className="max-w-2xl max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Pencil className="h-4 w-4 text-emerald-600" />
                {isPharmacy
              ? "Edit Produk — Harga, HPP, Batch & Expired"
              : "Edit Produk — Harga, HPP, Batch & Stok"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {isPharmacy
              ? "Kelola harga jual/HPP serta tambah, edit, kurangi, atau hapus batch (tanggal beli & expired). Total stok dihitung otomatis dari jumlah seluruh batch."
              : "Kelola harga jual/HPP serta tambah, edit, kurangi, atau hapus stok/batch. Total stok dihitung otomatis dari jumlah seluruh batch."}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Nama Produk *</label>
                <Input required value={editName} onChange={(e) => setEditName(e.target.value)} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Kategori</label>
                  <Input
                    list="master-cat-list"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                  />
                  <datalist id="master-cat-list">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    {isPharmacy ? "Lokasi Obat / Rak" : "Lokasi Produk / Rak"}
                  </label>
                  <Input
                    list="master-loc-list"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    placeholder="Mis. Rak A-1 / Etalase"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">SKU / Barcode</label>
                  <Input
                    value={editBarcode}
                    onChange={(e) => setEditBarcode(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>

              {/* Unit switcher if product has >1 unit in DB */}
              {editingProduct.units.length > 1 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {editingProduct.units.map((u, idx) => (
                    <button
                      key={u.id || idx}
                      type="button"
                      onClick={() => {
                        setEditUnitIndex(idx);
                        setEditHpp(Number(u.buyPrice || 0));
                        setEditSellPrice(Number(u.sellPrice || 0));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                        editUnitIndex === idx
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-slate-50 text-slate-600 border-slate-200"
                      }`}
                    >
                      Satuan: {u.unitName}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Harga Beli / HPP (Rp)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={editHpp}
                    onChange={(e) => setEditHpp(Number(e.target.value) || 0)}
                    className="font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Harga Jual (Rp)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={editSellPrice}
                    onChange={(e) => setEditSellPrice(Number(e.target.value) || 0)}
                    className="font-mono font-bold text-emerald-800 border-emerald-300"
                  />
                </div>
              </div>

              {/* Auto-calculated profit margin display */}
              <div
                className={`p-3 rounded-xl border flex items-center justify-between ${
                  editProfitRp < 0
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900"
                }`}
              >
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase font-bold block">
                      Keuntungan Otomatis (dari Harga Jual &amp; HPP)
                    </span>
                    <span className="font-mono font-bold text-sm">
                      Laba: {formatRupiah(editProfitRp)}
                    </span>
                  </div>
                </div>
                <span className="text-lg font-black font-mono">
                  {editHpp > 0 ? `${editProfitPct}%` : "—"}
                </span>
              </div>

              {/* Manajemen Batch Produk (No. Batch, Tgl Beli, Expired, Qty, HPP per Batch) */}
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-emerald-600 shrink-0" />
                    <div>
                      <span className="font-bold text-slate-800 block leading-tight">
                        Daftar Batch Produk ({editBatches.length})
                      </span>
                      <span className="text-[10px] text-slate-500">
                        Total Stok:{" "}
                        <strong className="font-mono text-slate-900">
                          {editTotalBatchStock} {editingProduct.baseUnit}
                        </strong>{" "}
                        (otomatis dari seluruh batch)
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {editBatches.length > 0 && canViewHpp && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setEditBatches((prev) =>
                            prev.map((row) => ({ ...row, buyPrice: Number(editHpp || 0) }))
                          )
                        }
                        className="h-7 px-2 text-[10px] font-semibold"
                        title="Terapkan nilai HPP di atas ke semua batch"
                      >
                        Samakan HPP Batch
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAddBatchRow}
                      className="h-7 px-2.5 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      Tambah Batch
                    </Button>
                  </div>
                </div>

                {editBatches.length === 0 ? (
                  <div className="text-center py-4 bg-white rounded-lg border border-dashed border-slate-300 text-slate-500 text-[11px]">
                    Belum ada batch untuk produk ini (total stok akan menjadi <strong>0</strong>). Klik{" "}
                    <strong>+ Tambah Batch</strong> untuk menambahkan stok baru beserta tanggal beli &amp; expired.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                    {editBatches.map((batch, idx) => {
                      const rowExpInfo = batch.expiredDate
                        ? getExpirationBadge(`${batch.expiredDate}T00:00:00.000Z`)
                        : null;
                      return (
                        <div
                          key={batch.localKey}
                          className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2 shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-bold text-slate-400">
                                Batch #{idx + 1}
                              </span>
                              {!batch.id && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                                  BARU
                                </span>
                              )}
                              {rowExpInfo && (
                                <span
                                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${rowExpInfo.badgeColor}`}
                                >
                                  {rowExpInfo.label}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveBatchRow(batch.localKey)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-1.5 py-0.5 rounded transition-colors"
                              title="Hapus batch ini"
                            >
                              <Trash2 className="h-3 w-3" />
                              Hapus
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <div className="sm:col-span-3">
                              <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                                No. Batch *
                              </label>
                              <Input
                                required
                                value={batch.batchNumber}
                                onChange={(e) =>
                                  handleUpdateBatchField(batch.localKey, "batchNumber", e.target.value)
                                }
                                placeholder="BCH-001"
                                className="h-8 text-[11px] font-mono"
                              />
                            </div>
                            <div className={isPharmacy ? "sm:col-span-3" : "sm:col-span-4"}>
                              <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                                Tgl Beli
                              </label>
                              <Input
                                type="date"
                                value={batch.purchaseDate}
                                onChange={(e) =>
                                  handleUpdateBatchField(batch.localKey, "purchaseDate", e.target.value)
                                }
                                className="h-8 text-[11px] font-mono px-2"
                              />
                            </div>
                            {isPharmacy && (
                              <div className="sm:col-span-3">
                                <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                                  Tgl Expired
                                </label>
                                <Input
                                  type="date"
                                  value={batch.expiredDate}
                                  onChange={(e) =>
                                    handleUpdateBatchField(batch.localKey, "expiredDate", e.target.value)
                                  }
                                  className="h-8 text-[11px] font-mono px-2"
                                />
                              </div>
                            )}
                            <div className="sm:col-span-3">
                              <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                                Qty ({editingProduct.baseUnit})
                              </label>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateBatchField(
                                      batch.localKey,
                                      "quantity",
                                      Math.max(0, Number(batch.quantity || 0) - 1)
                                    )
                                  }
                                  className="h-8 w-7 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center shrink-0"
                                  title="Kurangi 1"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <Input
                                  type="number"
                                  step="1"
                                  value={batch.quantity}
                                  onChange={(e) =>
                                    handleUpdateBatchField(
                                      batch.localKey,
                                      "quantity",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="h-8 text-[11px] font-mono font-bold text-center px-1"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateBatchField(
                                      batch.localKey,
                                      "quantity",
                                      Number(batch.quantity || 0) + 1
                                    )
                                  }
                                  className="h-8 w-7 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center shrink-0"
                                  title="Tambah 1"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>

                          {canViewHpp && (
                            <div className="flex items-center gap-2 pt-0.5">
                              <label className="text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                                HPP Batch (Rp):
                              </label>
                              <Input
                                type="number"
                                min={0}
                                step="1"
                                value={batch.buyPrice}
                                onChange={(e) =>
                                  handleUpdateBatchField(
                                    batch.localKey,
                                    "buyPrice",
                                    Number(e.target.value) || 0
                                  )
                                }
                                className="h-7 text-[11px] font-mono w-36"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {removedExistingCount > 0 && (
                  <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    {removedExistingCount} batch lama akan dihapus saat disimpan (bila sudah pernah dipakai transaksi, stoknya otomatis di-set <strong>0</strong> agar histori faktur tetap terjaga).
                  </p>
                )}
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Alasan Perubahan (Opsional)
                </label>
                <Input
                  placeholder="Mis. Koreksi stok opname / pembelian batch baru / pembaruan tanggal expired"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                />
              </div>

              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingProduct(null)}
                  disabled={isSavingEdit}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={isSavingEdit}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  {isSavingEdit ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4 mr-1.5" />
                      Simpan Perubahan
                    </>
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* ADD NEW PRODUCT MODAL */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent onClose={() => setIsAddOpen(false)} className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4 text-emerald-600" />
              Tambah Produk Baru
            </DialogTitle>
            <DialogDescription className="text-xs">
              Data langsung tersimpan ke database Neon Postgres. Persen keuntungan dihitung otomatis dari HPP dan Harga Jual.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveNew} className="space-y-3 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Nama Produk *</label>
              <Input required value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Kategori</label>
                <Input
                  list="master-cat-list-new"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="Umum"
                />
                <datalist id="master-cat-list-new">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  {isPharmacy ? "Lokasi Obat / Rak" : "Lokasi Produk / Rak"}
                </label>
                <Input
                  list="master-loc-list"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Mis. Rak A-1 / Etalase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">SKU / Barcode</label>
                <Input
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  placeholder="Opsional"
                  className="font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Satuan *</label>
                <Input
                  required
                  value={newBaseUnit}
                  onChange={(e) => setNewBaseUnit(e.target.value)}
                  placeholder="Strip / Botol / Pcs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">HPP (Rp)</label>
                <Input
                  type="number"
                  min={0}
                  step="1"
                  value={newHpp}
                  onChange={(e) => setNewHpp(Number(e.target.value) || 0)}
                  className="font-mono font-bold"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Harga Jual (Rp)</label>
                <Input
                  type="number"
                  min={0}
                  step="1"
                  value={newSellPrice}
                  onChange={(e) => setNewSellPrice(Number(e.target.value) || 0)}
                  className="font-mono font-bold text-emerald-800 border-emerald-300"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Stok Awal</label>
                <Input
                  type="number"
                  min={0}
                  step="1"
                  value={newStock}
                  onChange={(e) => setNewStock(Number(e.target.value) || 0)}
                  className="font-mono font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">No. Batch Awal</label>
                <Input
                  value={newBatchNumber}
                  onChange={(e) => setNewBatchNumber(e.target.value)}
                  placeholder="Otomatis jika kosong"
                  className="font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tanggal Beli</label>
                <Input
                  type="date"
                  value={newPurchaseDate}
                  onChange={(e) => setNewPurchaseDate(e.target.value)}
                  className="font-mono"
                />
              </div>
              {isPharmacy && (
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Tanggal Expired</label>
                  <Input
                    type="date"
                    value={newExpiredDate}
                    onChange={(e) => setNewExpiredDate(e.target.value)}
                    className="font-mono"
                  />
                </div>
              )}
            </div>

            <div
              className={`p-3 rounded-xl border flex items-center justify-between ${
                newProfitRp < 0
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-emerald-50 border-emerald-200 text-emerald-900"
              }`}
            >
              <div>
                <span className="text-[10px] uppercase font-bold block">Keuntungan Otomatis</span>
                <span className="font-mono font-bold text-sm">
                  Laba: {formatRupiah(newProfitRp)}
                </span>
              </div>
              <span className="text-lg font-black font-mono">
                {newHpp > 0 ? `${newProfitPct}%` : "—"}
              </span>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddOpen(false)}
                disabled={isSavingNew}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={isSavingNew}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {isSavingNew ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  "Simpan Produk Baru"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Shared location autocomplete list */}
      <datalist id="master-loc-list">
        {locations.map((loc) => (
          <option key={loc} value={loc} />
        ))}
      </datalist>
    </div>
  );
}
