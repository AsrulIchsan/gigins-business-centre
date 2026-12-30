"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Image as ImageIcon,
  Search,
  Upload,
  Camera,
  Trash2,
  Loader2,
  CheckCircle,
  AlertCircle,
  Pill,
} from "lucide-react";
import { compressProductImage } from "@/lib/image-compress";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface PhotoProductItem {
  id: string;
  name: string;
  category: string;
  barcode: string;
  unit: string;
  price: number;
  stock: number;
  hasImage: boolean;
  imageSizeBytes: number;
  imageUrl: string | null;
}

interface PhotoCounts {
  total: number;
  withPhoto: number;
  withoutPhoto: number;
}

function formatKb(bytes: number): string {
  if (!bytes || bytes <= 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function WebstoreProductPhotos({
  businessSlug = "apotik-tamansari",
}: {
  businessSlug?: string;
}) {
  const [products, setProducts] = useState<PhotoProductItem[]>([]);
  const [counts, setCounts] = useState<PhotoCounts>({
    total: 0,
    withPhoto: 0,
    withoutPhoto: 0,
  });
  const [filter, setFilter] = useState<"ALL" | "WITH_PHOTO" | "NO_PHOTO">("ALL");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(40);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const uploadInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const cameraInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadPhotos = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        businessSlug,
        filter,
        ...(debouncedSearch ? { q: debouncedSearch } : {}),
      });
      const res = await fetch(`/api/store/product-photos?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setProducts(Array.isArray(data.products) ? data.products : []);
        if (data.counts) setCounts(data.counts);
      } else {
        setToast({
          type: "error",
          text: data?.message || "Gagal memuat daftar foto produk.",
        });
      }
    } catch {
      setToast({ type: "error", text: "Koneksi gagal saat memuat daftar foto produk." });
    } finally {
      setLoading(false);
    }
  }, [businessSlug, filter, debouncedSearch]);

  useEffect(() => {
    loadPhotos();
  }, [loadPhotos]);

  useEffect(() => {
    setVisibleCount(40);
  }, [filter, debouncedSearch]);

  const showToast = (type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  const handleFileChosen = async (product: PhotoProductItem, file: File | null | undefined) => {
    if (!file) return;
    setBusyId(product.id);
    try {
      const { dataUrl, sizeBytes, originalBytes } = await compressProductImage(file);
      const res = await fetch("/api/store/product-photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessSlug,
          productId: product.id,
          dataUrl,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("error", json?.message || "Gagal mengunggah foto produk.");
        return;
      }

      const wasWithoutPhoto = !product.hasImage;
      setCounts((prev) => ({
        total: prev.total,
        withPhoto: wasWithoutPhoto ? prev.withPhoto + 1 : prev.withPhoto,
        withoutPhoto: wasWithoutPhoto ? Math.max(0, prev.withoutPhoto - 1) : prev.withoutPhoto,
      }));
      setProducts((prev) => {
        const updated = prev.map((item) =>
          item.id === product.id
            ? {
                ...item,
                hasImage: true,
                imageSizeBytes: sizeBytes,
                imageUrl: json.imageUrl,
              }
            : item
        );
        return filter === "NO_PHOTO" ? updated.filter((item) => item.id !== product.id) : updated;
      });
      showToast(
        "success",
        `Foto "${product.name}" berhasil disimpan (${formatKb(originalBytes)} → ${formatKb(sizeBytes)}).`
      );
    } catch (err: any) {
      showToast("error", err?.message || "Gagal memproses foto produk.");
    } finally {
      setBusyId(null);
      if (uploadInputRefs.current[product.id]) {
        uploadInputRefs.current[product.id]!.value = "";
      }
      if (cameraInputRefs.current[product.id]) {
        cameraInputRefs.current[product.id]!.value = "";
      }
    }
  };

  const handleDeletePhoto = async (product: PhotoProductItem) => {
    if (!window.confirm(`Hapus foto produk "${product.name}" dari webstore?`)) return;
    setBusyId(product.id);
    try {
      const res = await fetch(
        `/api/store/product-photos?productId=${encodeURIComponent(product.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        showToast("error", json?.message || "Gagal menghapus foto produk.");
        return;
      }

      setCounts((prev) => ({
        total: prev.total,
        withPhoto: Math.max(0, prev.withPhoto - 1),
        withoutPhoto: prev.withoutPhoto + 1,
      }));
      setProducts((prev) => {
        const updated = prev.map((item) =>
          item.id === product.id
            ? { ...item, hasImage: false, imageSizeBytes: 0, imageUrl: null }
            : item
        );
        return filter === "WITH_PHOTO" ? updated.filter((item) => item.id !== product.id) : updated;
      });
      showToast("success", `Foto "${product.name}" berhasil dihapus.`);
    } catch {
      showToast("error", "Terjadi kesalahan saat menghapus foto.");
    } finally {
      setBusyId(null);
    }
  };

  const progressPct =
    counts.total > 0 ? Math.round((counts.withPhoto / counts.total) * 100) : 0;
  const visibleItems = products.slice(0, visibleCount);

  return (
    <Card className="border-slate-200 bg-white">
      <CardHeader className="pb-3 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-emerald-600" />
              Foto Produk Webstore (Otomatis Kompres &lt; 1 MB)
            </CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Unggah dari galeri/komputer atau ambil langsung lewat kamera HP. Foto otomatis dikecilkan di bawah 1 MB dan langsung tampil di etalase Webstore.
            </CardDescription>
          </div>
          <Badge variant="secondary" className="text-[11px] font-mono self-start sm:self-auto">
            {progressPct}% Berfoto ({counts.withPhoto}/{counts.total})
          </Badge>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        {toast && (
          <div
            className={`p-3 rounded-xl border flex items-center gap-2 text-xs ${
              toast.type === "success"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-rose-50 border-rose-300 text-rose-900"
            }`}
          >
            {toast.type === "success" ? (
              <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{toast.text}</span>
          </div>
        )}

        {/* Filter Pills + Search */}
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama produk, kategori, atau SKU..."
              className="pl-9 h-9 text-xs bg-white"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "ALL" as const, label: `Semua (${counts.total})` },
              { key: "WITH_PHOTO" as const, label: `Sudah Ada Foto (${counts.withPhoto})` },
              { key: "NO_PHOTO" as const, label: `Belum Ada Foto (${counts.withoutPhoto})` },
            ].map((pill) => {
              const active = filter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setFilter(pill.key)}
                  className={`px-3 h-9 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                    active
                      ? pill.key === "WITH_PHOTO"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : pill.key === "NO_PHOTO"
                        ? "bg-amber-500 text-white border-amber-500"
                        : "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Product Photo Cards */}
        {loading ? (
          <div className="py-12 text-center text-slate-400 flex flex-col items-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            <span>Memuat daftar produk...</span>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-slate-300 rounded-xl text-slate-500">
            <ImageIcon className="h-8 w-8 mx-auto text-slate-300 mb-2" />
            <p className="font-semibold">Tidak ada produk pada filter ini.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {visibleItems.map((prod) => {
                const isBusy = busyId === prod.id;
                return (
                  <div
                    key={prod.id}
                    className={`p-3 rounded-xl border bg-white flex flex-col gap-3 transition-all ${
                      prod.hasImage ? "border-emerald-200" : "border-slate-200"
                    }`}
                  >
                    <div className="flex gap-3">
                      {/* Thumbnail */}
                      <div className="w-20 h-20 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0 relative">
                        {isBusy ? (
                          <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                        ) : prod.imageUrl ? (
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            loading="lazy"
                            className="w-full h-full object-contain bg-white"
                          />
                        ) : (
                          <Pill className="h-6 w-6 text-slate-300 rotate-45" />
                        )}
                      </div>

                      {/* Info */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-1">
                          <h4 className="font-bold text-slate-800 text-xs leading-snug line-clamp-2 break-words">
                            {prod.name}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                            {prod.category}
                          </Badge>
                          {prod.hasImage ? (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono">
                              {formatKb(prod.imageSizeBytes)}
                            </span>
                          ) : (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                              Belum ada foto
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono font-bold text-emerald-700">
                          {formatRupiah(prod.price)}{" "}
                          <span className="text-[10px] font-normal text-slate-400">
                            / {prod.unit} &bull; Stok {prod.stock}
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Hidden File Inputs */}
                    <input
                      ref={(el) => {
                        uploadInputRefs.current[prod.id] = el;
                      }}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileChosen(prod, e.target.files?.[0])}
                      className="hidden"
                    />
                    <input
                      ref={(el) => {
                        cameraInputRefs.current[prod.id] = el;
                      }}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => handleFileChosen(prod, e.target.files?.[0])}
                      className="hidden"
                    />

                    {/* Actions */}
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => uploadInputRefs.current[prod.id]?.click()}
                        className="flex-1 h-8 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white px-2"
                      >
                        <Upload className="h-3.5 w-3.5 mr-1" />
                        {prod.hasImage ? "Ganti" : "Upload"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => cameraInputRefs.current[prod.id]?.click()}
                        className="flex-1 h-8 text-[11px] font-semibold border-sky-300 text-sky-800 hover:bg-sky-50 px-2"
                      >
                        <Camera className="h-3.5 w-3.5 mr-1" />
                        Kamera
                      </Button>
                      {prod.hasImage && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleDeletePhoto(prod)}
                          className="h-8 w-8 p-0 border-rose-200 text-rose-600 hover:bg-rose-50 shrink-0"
                          title="Hapus foto produk"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t text-xs text-slate-600">
              <span>
                Menampilkan <b>{visibleItems.length}</b> dari <b>{products.length}</b> produk
              </span>
              {products.length > visibleCount && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleCount((c) => c + 40)}
                  className="text-xs h-8 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                >
                  Tampilkan 40 produk lagi ({products.length - visibleCount} tersisa)
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
