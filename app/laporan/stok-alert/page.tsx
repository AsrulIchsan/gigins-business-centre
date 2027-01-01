"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";
import {
  Clock,
  ShieldAlert,
  Flame,
  Truck,
  Printer,
  AlertTriangle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { MockProduct } from "@/lib/mock-data";
import { formatRupiah, formatDateIndo, getDaysUntilExpiration, getExpirationBadge } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface FastMovingItem {
  productId: string;
  productName: string;
  category: string;
  baseUnit: string;
  totalQtySold: number;
  totalRevenue: number;
  txCount: number;
  avgDaily: number;
  currentStock: number;
  minStock: number;
  stockCoverageDays: number | null;
  recommendedRestockQty: number;
  lastSoldAt: string | null;
}

export default function StokAlertPage() {
  const pathname = usePathname();
  const { activeBusiness } = useBusinessStore();
  const { user } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const isDynamic = pathname?.startsWith("/b/");
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const canCreateSp = isOwner || (isPharmacy && user?.role === "KASIR");
  const slug = activeBusiness?.slug || "apotik-tamansari";

  const spHref = isDynamic ? `/b/${slug}/inventory/pesanan` : "/inventory/pesanan";
  const masterHref = isDynamic ? `/b/${slug}/master/obat` : "/master/obat";

  const [activeTab, setActiveTab] = useState<"EXPIRED" | "LOW_STOCK" | "FAST_MOVING">(
    isPharmacy ? "EXPIRED" : "LOW_STOCK"
  );
  useEffect(() => {
    if (!isPharmacy && activeTab === "EXPIRED") {
      setActiveTab("LOW_STOCK");
    }
  }, [isPharmacy, activeTab]);
  const [expiredFilter, setExpiredFilter] = useState<number>(90);
  const [fastMovingDays, setFastMovingDays] = useState<number>(30);
  const [products, setProducts] = useState<MockProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);

  const [fastMoving, setFastMoving] = useState<FastMovingItem[]>([]);
  const [fastMovingMeta, setFastMovingMeta] = useState<{
    activeDays: number;
    totalSalesInPeriod: number;
  }>({ activeDays: 0, totalSalesInPeriod: 0 });
  const [loadingFastMoving, setLoadingFastMoving] = useState(true);

  const loadProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const r = await fetch(`/api/products?businessSlug=${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      const d = r.ok ? await r.json() : null;
      if (d?.success && Array.isArray(d.products)) setProducts(d.products);
      else setProducts([]);
    } catch {
      setProducts([]);
    } finally {
      setLoadingProducts(false);
    }
  }, [slug]);

  const loadFastMoving = useCallback(async () => {
    setLoadingFastMoving(true);
    try {
      const r = await fetch(
        `/api/laporan/fast-moving?businessSlug=${encodeURIComponent(slug)}&days=${fastMovingDays}&limit=50`,
        { cache: "no-store" }
      );
      const d = r.ok ? await r.json() : null;
      if (d?.success && Array.isArray(d.items)) {
        setFastMoving(d.items);
        setFastMovingMeta({
          activeDays: Number(d.activeDays || 0),
          totalSalesInPeriod: Number(d.totalSalesInPeriod || 0),
        });
      } else {
        setFastMoving([]);
      }
    } catch {
      setFastMoving([]);
    } finally {
      setLoadingFastMoving(false);
    }
  }, [slug, fastMovingDays]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    loadFastMoving();
  }, [loadFastMoving]);

  // 1. All batches with days to expiry (skip batches without an expiration date)
  const allBatches = products.flatMap((p) =>
    (p.batches || [])
      .filter((b) => Boolean(b.expiredDate))
      .map((b) => {
        const exp = b.expiredDate as string;
        const days = getDaysUntilExpiration(exp);
        const badgeInfo = getExpirationBadge(exp);
        return {
          product: p,
          batch: b,
          days,
          ...badgeInfo,
        };
      })
  );

  const filteredBatches = allBatches
    .filter((b) => b.days <= expiredFilter)
    .sort((a, b) => a.days - b.days);

  // 2. Low stock items (consistent with Master Data < 3 rule)
  const lowStockProducts = products.filter((p) => {
    const stock = Number(p.totalStock ?? 0);
    const min = Number(p.minStock ?? 0);
    return stock < 3 || (min > 0 && stock <= min);
  });

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 rounded-xl border">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
            {isPharmacy
              ? "Laporan Peringatan Stok, Kedaluwarsa & Fast-Moving"
              : "Laporan Stok Menipis & Produk Laris (Fast-Moving)"}
          </h1>
          <p className="text-xs text-slate-500">
            {isPharmacy
              ? "Deteksi dini batch expired (H-30/90/180), stok menipis (< 3), dan obat terlaris dari riwayat penjualan riil."
              : "Pantau stok menipis (< 3) dan produk terlaris dari riwayat penjualan riil."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadProducts();
              loadFastMoving();
            }}
            className="text-xs"
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingProducts || loadingFastMoving ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} className="text-xs print:hidden">
            <Printer className="mr-1.5 h-4 w-4" />
            Cetak
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-xl border print:hidden">
        {isPharmacy && (
          <button
            onClick={() => setActiveTab("EXPIRED")}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
              activeTab === "EXPIRED"
                ? "bg-rose-50 text-rose-700 border border-rose-200"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Clock className="h-4 w-4 text-rose-600" />
            Expired ({filteredBatches.length})
          </button>
        )}
        <button
          onClick={() => setActiveTab("LOW_STOCK")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === "LOW_STOCK"
              ? "bg-amber-50 text-amber-700 border border-amber-200"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          <ShieldAlert className="h-4 w-4 text-amber-600" />
          Stok Menipis ({lowStockProducts.length})
        </button>
        <button
          onClick={() => setActiveTab("FAST_MOVING")}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === "FAST_MOVING"
              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Flame className="h-4 w-4 text-emerald-600" />
          {isPharmacy ? "Obat Laris" : "Produk Laris"} (Fast-Moving) ({fastMoving.length})
        </button>
      </div>

      {/* TAB 1: EXPIRED REPORT */}
      {activeTab === "EXPIRED" && (
        <Card className="border-slate-200 bg-white">
          <CardHeader className="pb-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800">
                Peringatan Batch Mendekati Kedaluwarsa
              </CardTitle>
              <CardDescription className="text-xs">
                Hanya menampilkan batch yang sudah diisi tanggal expired-nya.
              </CardDescription>
            </div>

            <div className="flex gap-1.5 bg-slate-100 p-1 rounded-lg text-xs">
              {[30, 90, 180].map((days) => (
                <button
                  key={days}
                  onClick={() => setExpiredFilter(days)}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                    expiredFilter === days
                      ? "bg-rose-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  H-{days}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {loadingProducts ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-emerald-600" />
                Memuat data batch...
              </div>
            ) : filteredBatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 border border-dashed rounded-xl">
                Tidak ada batch yang mendekati expired dalam {expiredFilter} hari ke depan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                    <tr>
                      <th className="p-3">Nama Produk</th>
                      <th className="p-3">No. Batch</th>
                      <th className="p-3">Tgl Expired</th>
                      <th className="p-3">Sisa Hari</th>
                      <th className="p-3 text-right">Sisa Stok</th>
                      {isOwner && <th className="p-3 text-right">Nilai HPP</th>}
                      <th className="p-3 text-center">Urgensi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-slate-700">
                    {filteredBatches.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80">
                        <td className="p-3 font-semibold text-slate-800">{item.product.name}</td>
                        <td className="p-3 font-mono font-bold">{item.batch.batchNumber}</td>
                        <td className="p-3 font-semibold">{formatDateIndo(item.batch.expiredDate)}</td>
                        <td className="p-3 font-bold text-rose-600">
                          {item.days < 0 ? `${Math.abs(item.days)} hari lalu` : `${item.days} hari lagi`}
                        </td>
                        <td className="p-3 text-right font-black text-slate-800">
                          {item.batch.quantity} {item.product.baseUnit}
                        </td>
                        {isOwner && (
                          <td className="p-3 text-right font-bold text-rose-700">
                            {formatRupiah(item.batch.quantity * item.batch.buyPrice)}
                          </td>
                        )}
                        <td className="p-3 text-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${item.badgeColor}`}>
                            {item.label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 2: LOW STOCK */}
      {activeTab === "LOW_STOCK" && (
        <Card className="border-slate-200 bg-white">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800">
                Daftar {isPharmacy ? "Obat" : "Produk"} Stok Menipis (&lt; 3 / Di Bawah Minimum)
              </CardTitle>
              <CardDescription className="text-xs">
                Segera jadwalkan pemesanan ulang agar tidak terjadi kekosongan stok.
              </CardDescription>
            </div>
            {canCreateSp && (
              <Link href={spHref}>
                <Button size="sm" className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white">
                  <Truck className="h-3.5 w-3.5 mr-1.5" />
                  Buat SP PBF
                </Button>
              </Link>
            )}
          </CardHeader>
          <CardContent>
            {loadingProducts ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-emerald-600" />
                Memuat stok produk...
              </div>
            ) : lowStockProducts.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 border border-dashed rounded-xl">
                Semua stok produk saat ini aman.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                    <tr>
                      <th className="p-3">Nama Produk</th>
                      <th className="p-3">Kategori</th>
                      <th className="p-3 text-right">Stok Saat Ini</th>
                      <th className="p-3 text-right">Batas Min</th>
                      <th className="p-3 text-center">Status</th>
                      <th className="p-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-slate-700">
                    {lowStockProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="p-3 font-semibold text-slate-800">{p.name}</td>
                        <td className="p-3">{p.category}</td>
                        <td className="p-3 text-right font-black text-rose-600 text-sm">
                          {p.totalStock} {p.baseUnit}
                        </td>
                        <td className="p-3 text-right font-bold text-slate-700">
                          {Math.max(2, Number(p.minStock || 0))} {p.baseUnit}
                        </td>
                        <td className="p-3 text-center">
                          <Badge variant="destructive" className="text-[10px]">
                            {Number(p.totalStock) <= 0 ? "Habis / Minus" : "Menipis"}
                          </Badge>
                        </td>
                        <td className="p-3 text-right">
                          <Link href={canCreateSp ? spHref : masterHref}>
                            <Button size="sm" variant="outline" className="h-7 text-xs">
                              {canCreateSp ? "Pesan SP" : "Cek Master"}
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: FAST MOVING */}
      {activeTab === "FAST_MOVING" && (
        <Card className="border-slate-200 bg-white">
          <CardHeader className="pb-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800">
                Analisis {isPharmacy ? "Obat Laris" : "Produk Laris"} (Fast-Moving Items)
              </CardTitle>
              <CardDescription className="text-xs">
                Dihitung langsung dari {fastMovingMeta.totalSalesInPeriod} transaksi selesai dalam {fastMovingDays} hari terakhir
                {fastMovingMeta.activeDays > 0 && fastMovingMeta.activeDays < fastMovingDays
                  ? ` (rentang aktif ${fastMovingMeta.activeDays} hari).`
                  : "."}
              </CardDescription>
            </div>

            <div className="flex gap-1.5 bg-slate-100 p-1 rounded-lg text-xs">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  onClick={() => setFastMovingDays(d)}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                    fastMovingDays === d
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {d} Hari
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {loadingFastMoving ? (
              <div className="py-10 text-center text-xs text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-emerald-600" />
                Menganalisis riwayat penjualan dari Neon Postgres...
              </div>
            ) : fastMoving.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 border border-dashed rounded-xl">
                Belum ada transaksi selesai pada periode {fastMovingDays} hari terakhir.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                    <tr>
                      <th className="p-3">Peringkat &amp; Produk</th>
                      <th className="p-3 text-right">Rata-rata / Hari</th>
                      <th className="p-3 text-right">Terjual ({fastMovingDays} Hr)</th>
                      <th className="p-3 text-right">Omset</th>
                      <th className="p-3 text-right">Sisa Stok</th>
                      <th className="p-3 text-right">Ketahanan Stok</th>
                      <th className="p-3 text-center">Rekomendasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-slate-700">
                    {fastMoving.map((fm, idx) => {
                      const cov = fm.stockCoverageDays;
                      const covColor =
                        cov === null
                          ? "text-slate-400"
                          : cov <= 3
                          ? "text-rose-600"
                          : cov <= 7
                          ? "text-amber-700"
                          : "text-emerald-700";
                      return (
                        <tr key={fm.productId} className="hover:bg-slate-50/80">
                          <td className="p-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-6 h-6 rounded-full font-bold flex items-center justify-center text-[11px] shrink-0 ${
                                  idx < 3
                                    ? "bg-emerald-600 text-white"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                #{idx + 1}
                              </span>
                              <div>
                                <p className="font-semibold text-slate-900">{fm.productName}</p>
                                <p className="text-[10px] text-slate-400">
                                  {fm.category} &bull; {fm.txCount} transaksi
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-800 font-mono">
                            {fm.avgDaily} {fm.baseUnit}/hr
                          </td>
                          <td className="p-3 text-right font-black text-emerald-700 font-mono">
                            {fm.totalQtySold} {fm.baseUnit}
                          </td>
                          <td className="p-3 text-right font-mono font-semibold text-slate-800">
                            {formatRupiah(fm.totalRevenue)}
                          </td>
                          <td className="p-3 text-right font-bold font-mono">
                            <span className={fm.currentStock < 3 ? "text-rose-600" : "text-slate-800"}>
                              {fm.currentStock} {fm.baseUnit}
                            </span>
                          </td>
                          <td className={`p-3 text-right font-bold font-mono ${covColor}`}>
                            {cov === null ? "-" : cov === 0 ? "Habis" : `${cov} hari`}
                          </td>
                          <td className="p-3 text-center">
                            {fm.recommendedRestockQty > 0 ? (
                              canCreateSp ? (
                                <Link href={spHref}>
                                  <Badge className="bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 text-[10px] cursor-pointer">
                                    Pesan +{fm.recommendedRestockQty} {fm.baseUnit}
                                  </Badge>
                                </Link>
                              ) : (
                                <Badge variant="secondary" className="text-[10px]">
                                  Perlu +{fm.recommendedRestockQty} {fm.baseUnit}
                                </Badge>
                              )
                            ) : (
                              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">
                                Stok Aman
                              </Badge>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
