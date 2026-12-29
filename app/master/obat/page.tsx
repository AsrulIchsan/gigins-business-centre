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
} from "lucide-react";
import { MockProduct } from "@/lib/mock-data";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import { formatRupiah, calculateMarginPercentage } from "@/lib/utils";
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

export default function MasterDataPage() {
  const { activeBusiness } = useBusinessStore();
  const { user } = useAuth();
  const slug = activeBusiness?.slug || "apotik-tamansari";
  const isPharmacy = activeBusiness?.type === "PHARMACY";
  const canEdit =
    user?.role === "OWNER" ||
    user?.role === "MANAJER" ||
    user?.role === "ADMIN" ||
    user?.role === "APOTEKER" ||
    user?.role === "KASIR";
  const canViewHpp = canEdit;

  const [products, setProducts] = useState<MockProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState<"ALL" | "LOW" | "NEG">("ALL");
  const [visibleCount, setVisibleCount] = useState(100);

  // Unified Edit Modal (Harga Jual Rp, HPP Rp, % Keuntungan Otomatis, Stok)
  const [editingProduct, setEditingProduct] = useState<MockProduct | null>(null);
  const [editUnitIndex, setEditUnitIndex] = useState(0);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editBarcode, setEditBarcode] = useState("");
  const [editHpp, setEditHpp] = useState<number>(0);
  const [editSellPrice, setEditSellPrice] = useState<number>(0);
  const [editStock, setEditStock] = useState<number>(0);
  const [editReason, setEditReason] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Add Product Modal (HPP Rp + Harga Jual Rp -> % Keuntungan otomatis)
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [newBaseUnit, setNewBaseUnit] = useState("Pcs");
  const [newHpp, setNewHpp] = useState<number>(0);
  const [newSellPrice, setNewSellPrice] = useState<number>(0);
  const [newStock, setNewStock] = useState<number>(0);
  const [isSavingNew, setIsSavingNew] = useState(false);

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
  }, [search, categoryFilter, stockFilter]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "ALL" && p.category !== categoryFilter) return false;
      if (stockFilter === "LOW" && p.totalStock > p.minStock) return false;
      if (stockFilter === "NEG" && p.totalStock >= 0) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          (p.genericName || "").toLowerCase().includes(q) ||
          (p.barcode || "").toLowerCase().includes(q) ||
          (p.category || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, search, categoryFilter, stockFilter]);

  const visibleRows = filtered.slice(0, visibleCount);

  const stats = useMemo(() => {
    const totalSku = products.length;
    const lowCount = products.filter((p) => p.totalStock <= p.minStock).length;
    const negCount = products.filter((p) => p.totalStock < 0).length;
    const totalAsset = products.reduce((sum, p) => {
      const unitBuy = p.units[0]?.buyPrice || 0;
      return sum + p.totalStock * unitBuy;
    }, 0);
    return { totalSku, lowCount, negCount, totalAsset };
  }, [products]);

  const openEditModal = (product: MockProduct) => {
    const u = product.units[0];
    setEditingProduct(product);
    setEditUnitIndex(0);
    setEditName(product.name);
    setEditCategory(product.category || "Umum");
    setEditBarcode(product.barcode || "");
    setEditHpp(u ? Number(u.buyPrice || 0) : 0);
    setEditSellPrice(u ? Number(u.sellPrice || 0) : 0);
    setEditStock(Number(product.totalStock || 0));
    setEditReason("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    if (!editName.trim()) {
      alert("Nama produk wajib diisi.");
      return;
    }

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
            barcode: editingProduct.barcode,
            totalStock: editingProduct.totalStock,
            buyPrice: targetUnit.buyPrice,
            sellPrice: targetUnit.sellPrice,
          },
          newData: {
            name: editName.trim(),
            category: editCategory.trim() || "Umum",
            barcode: editBarcode.trim(),
            totalStock: Number(editStock),
            units: updatedUnits.length > 0 ? updatedUnits : [
              {
                unitName: targetUnit.unitName,
                conversionFactor: 1,
                isBaseUnit: true,
                buyPrice: Number(editHpp || 0),
                sellPrice: Number(editSellPrice || 0),
              },
            ],
          },
          reason: editReason.trim() || "Perubahan harga/HPP/stok via Master Data",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        alert(json?.message || "Gagal menyimpan perubahan produk.");
        return;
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
          barcode: newBarcode.trim() || undefined,
          baseUnit: newBaseUnit.trim() || "Pcs",
          buyPrice: Number(newHpp || 0),
          sellPrice: Number(newSellPrice || 0),
          initialStock: Number(newStock || 0),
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
      setNewBarcode("");
      setNewBaseUnit("Pcs");
      setNewHpp(0);
      setNewSellPrice(0);
      setNewStock(0);
      await loadProducts();
    } catch {
      alert("Terjadi kesalahan saat menambah produk.");
    } finally {
      setIsSavingNew(false);
    }
  };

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
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Cari nama produk, SKU / barcode, atau kategori..."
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
        <div className="flex gap-1">
          {[
            { key: "ALL", label: "Semua" },
            { key: "LOW", label: "Menipis" },
            { key: "NEG", label: "Negatif" },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStockFilter(f.key as typeof stockFilter)}
              className={`px-3 h-9 rounded-lg text-xs font-semibold border transition-colors ${
                stockFilter === f.key
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Products Table */}
      <div className="bg-white rounded-xl border shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            Memuat katalog produk dari Neon Postgres...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead className="bg-slate-50 border-b text-slate-500 font-semibold uppercase text-[10px]">
                <tr>
                  <th className="p-3">Produk &amp; SKU</th>
                  <th className="p-3">Kategori</th>
                  <th className="p-3">Satuan</th>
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
                    <td colSpan={canEdit ? 8 : 6} className="p-8 text-center text-slate-400">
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
                        <td className="p-3 font-medium text-slate-700">
                          {product.units.map((un) => un.unitName).join(", ") || product.baseUnit}
                        </td>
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

      {/* UNIFIED EDIT MODAL: Harga Jual (Rp), HPP (Rp), % Keuntungan Otomatis & Stok */}
      {editingProduct && (
        <Dialog open={!!editingProduct} onOpenChange={(open) => !open && setEditingProduct(null)}>
          <DialogContent onClose={() => setEditingProduct(null)} className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Pencil className="h-4 w-4 text-emerald-600" />
                Edit Produk — Harga, HPP &amp; Stok
              </DialogTitle>
              <DialogDescription className="text-xs">
                Masukkan HPP dan Harga Jual dalam Rupiah. Persentase keuntungan dihitung otomatis dari keduanya.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Nama Produk *</label>
                <Input required value={editName} onChange={(e) => setEditName(e.target.value)} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Stok ({editingProduct.baseUnit})
                  </label>
                  <Input
                    type="number"
                    step="1"
                    value={editStock}
                    onChange={(e) => setEditStock(Number(e.target.value))}
                    className="font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Alasan Perubahan (Opsional)
                  </label>
                  <Input
                    placeholder="Mis. Koreksi stok opname / kenaikan PBF"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                  />
                </div>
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
        <DialogContent onClose={() => setIsAddOpen(false)} className="max-w-lg max-h-[90vh] overflow-y-auto">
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
    </div>
  );
}
