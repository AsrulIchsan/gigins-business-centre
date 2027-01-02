"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ShoppingCart,
  Smartphone,
  Pill,
  AlertTriangle,
  TrendingUp,
  Boxes,
  Truck,
  ArrowUpRight,
  Clock,
  ShieldAlert,
  Sparkles,
  MessageSquare,
  Globe,
  Receipt,
  Store,
  Tag,
  Package,
  Layers,
  Award,
  Flame,
} from "lucide-react";
import { ACTIVE_SHIFT, INITIAL_PRODUCTS, MOCK_ONLINE_ORDERS } from "@/lib/mock-data";
import { formatRupiah, getExpirationBadge } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useBusinessStore } from "@/lib/business-store";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import { useAuth } from "@/lib/use-auth";

export default function DashboardPage() {
  const pathname = usePathname();
  const { activeBusiness, platformName } = useBusinessStore();
  const { user } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const activeCashierName = user?.name || "-";
  const bHref = (path: string) =>
    pathname?.startsWith("/b/") ? `/b/${activeBusiness.slug}${path}` : path;
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const isPlastic = activeBusiness.type === "RETAIL_PLASTIC";

  const [liveStats, setLiveStats] = useState({
    todaySales: 0,
    txCount: 0,
    totalStockValue: 0,
    lowStockCount: 0,
    productCount: 0,
  });
  const [onlineOrders, setOnlineOrders] = useState<Array<any>>([]);
  const [lowStockItems, setLowStockItems] = useState<Array<{
    id: string;
    name: string;
    category: string;
    totalStock: number;
    baseUnit: string;
  }>>([]);
  const [bestSellers, setBestSellers] = useState<Array<{
    productId: string;
    productName: string;
    baseUnit: string;
    totalQtySold: number;
    totalRevenue: number;
    currentStock: number;
  }>>([]);

  useEffect(() => {
    let active = true;
    const slug = activeBusiness.slug;

    const loadSummary = () => {
      fetch(`/api/hub/summary?businessSlug=${encodeURIComponent(slug)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const s = d?.businesses?.[0];
          if (active && s) {
            setLiveStats({
              todaySales: s.todayRevenue || 0,
              txCount: s.todayTransactions || 0,
              totalStockValue: s.totalStockValue || 0,
              lowStockCount: s.lowStockCount || 0,
              productCount: s.productCount || 0,
            });
          }
        })
        .catch(() => {});
    };
    loadSummary();

    const onPosUpdated = () => loadSummary();
    const onStorage = (e: StorageEvent) => {
      if (e.key === "last_pos_sale_sync") loadSummary();
    };
    window.addEventListener("pos_updated", onPosUpdated);
    window.addEventListener("storage", onStorage);

    if (isPharmacy) {
      fetch(`/api/online-orders?businessSlug=${encodeURIComponent(slug)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active) return;
          if (d?.success && Array.isArray(d.orders)) {
            setOnlineOrders(d.orders.slice(0, 5));
          } else {
            setOnlineOrders([]);
          }
        })
        .catch(() => active && setOnlineOrders([]));
      setLowStockItems([]);
      setBestSellers([]);
    } else {
      setOnlineOrders([]);
      fetch(`/api/products?businessSlug=${encodeURIComponent(slug)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active) return;
          const list = Array.isArray(d?.products) ? d.products : [];
          const low = list
            .filter((p: any) => Number(p.totalStock ?? 0) < 3 || (Number(p.minStock || 0) > 0 && Number(p.totalStock ?? 0) <= Number(p.minStock)))
            .sort((a: any, b: any) => Number(a.totalStock) - Number(b.totalStock))
            .slice(0, 6)
            .map((p: any) => ({
              id: p.id,
              name: p.name,
              category: p.category || "-",
              totalStock: Number(p.totalStock ?? 0),
              baseUnit: p.baseUnit || p.units?.[0]?.unitName || "Pcs",
            }));
          setLowStockItems(low);
        })
        .catch(() => active && setLowStockItems([]));

      fetch(`/api/laporan/fast-moving?businessSlug=${encodeURIComponent(slug)}&days=7&limit=6`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active) return;
          if (d?.success && Array.isArray(d.items)) {
            setBestSellers(d.items);
          } else {
            setBestSellers([]);
          }
        })
        .catch(() => active && setBestSellers([]));
    }

    return () => {
      active = false;
      window.removeEventListener("pos_updated", onPosUpdated);
      window.removeEventListener("storage", onStorage);
    };
  }, [activeBusiness.slug, isPharmacy]);

  const expiredAlerts: Array<{
    productName: string;
    batchNumber: string;
    expiredDate: string;
    quantity: number;
    unit: string;
    label: string;
    badgeColor: string;
  }> = [];

  return (
    <>
    <div className="space-y-6">
      {/* Top Banner - Dynamic based on active business unit */}
      <div
        className={`rounded-2xl p-6 text-white shadow-lg transition-all duration-300 ${
          isPharmacy
            ? "bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-800"
            : isPlastic
            ? "bg-gradient-to-r from-indigo-800 via-indigo-700 to-blue-800"
            : "bg-gradient-to-r from-amber-700 via-orange-600 to-amber-900"
        }`}
      >
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs mb-2 border ${
                isPharmacy
                  ? "bg-emerald-900/60 border-emerald-400/30 text-emerald-200"
                  : isPlastic
                  ? "bg-indigo-900/60 border-indigo-400/30 text-indigo-200"
                  : "bg-amber-900/60 border-amber-300/30 text-amber-100"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full animate-ping ${
                  isPharmacy ? "bg-emerald-400" : isPlastic ? "bg-indigo-300" : "bg-amber-300"
                }`}
              />
              <span className="font-semibold tracking-wide">
                {`Pengguna: ${activeCashierName}`}
              </span>
              <span className="hidden sm:inline-block opacity-75">|</span>
              <span className="hidden sm:inline-block font-mono text-[11px] opacity-90">
                {platformName}
              </span>
            </div>

            <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight flex flex-wrap items-center gap-3">
              {isPharmacy && (
                <img
                  src={APOTEK_TAMANSARI_LOGO}
                  alt="Apotek Tamansari"
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white p-0.5 object-contain shadow-md ring-2 ring-white/40 shrink-0"
                />
              )}
              <span>{activeBusiness.name}</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/20 border border-white/20 font-bold uppercase tracking-wider">
                {activeBusiness.typeLabel}
              </span>
            </h1>

            <p className="text-white/90 text-xs sm:text-sm mt-1 max-w-xl leading-relaxed">
              {activeBusiness.description}
            </p>
          </div>

          {/* Quick Action Touch Button (Unified Responsive POS) */}
          <div className="flex flex-wrap gap-2 w-full md:w-auto">
            <Link href={bHref("/pos")} className="flex-1 sm:flex-none">
              <Button
                size="touch"
                className={`w-full font-bold shadow-md ${
                  isPharmacy
                    ? "bg-white text-emerald-800 hover:bg-emerald-50"
                    : "bg-white text-amber-800 hover:bg-amber-50"
                }`}
              >
                <ShoppingCart
                  className={`mr-2 h-5 w-5 ${
                    isPharmacy ? "text-emerald-600" : "text-amber-600"
                  }`}
                />
                Buka Kasir POS
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Penjualan Hari Ini */}
        <Card className={isPharmacy ? "border-emerald-100 bg-white" : "border-amber-100 bg-white"}>
          <CardHeader className="pb-2">
            <CardDescription className="flex justify-between items-center text-slate-500">
              <span>Omset Hari Ini</span>
              <Receipt className={isPharmacy ? "h-4 w-4 text-emerald-600" : "h-4 w-4 text-amber-600"} />
            </CardDescription>
            <CardTitle className="text-xl sm:text-2xl font-bold text-slate-800">
              {formatRupiah(liveStats.todaySales)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex justify-between items-center text-[11px] text-slate-600">
              <span>{liveStats.txCount} Transaksi Selesai</span>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Total Produk Aktif */}
        <Card className={isPharmacy ? "border-teal-100 bg-white" : "border-orange-100 bg-white"}>
          <CardHeader className="pb-2">
            <CardDescription className="flex justify-between items-center text-slate-500">
              <span>Total Produk Aktif</span>
              <TrendingUp className={isPharmacy ? "h-4 w-4 text-teal-600" : "h-4 w-4 text-orange-600"} />
            </CardDescription>
            <CardTitle className={`text-xl sm:text-2xl font-bold ${isPharmacy ? "text-teal-700" : "text-orange-700"}`}>
              {liveStats.productCount.toLocaleString("id-ID")} SKU
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex justify-between items-center text-[11px] text-slate-600">
              <span>Katalog database aktif</span>
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Alert Spesifik Unit Bisnis */}
        <Card className={isPharmacy ? "border-rose-100 bg-rose-50/30" : "border-amber-100 bg-amber-50/30"}>
          <CardHeader className="pb-2">
            <CardDescription className={`flex justify-between items-center ${isPharmacy ? "text-rose-700" : "text-amber-700"}`}>
              <span>Stok Perlu Perhatian</span>
              <AlertTriangle className={`h-4 w-4 ${isPharmacy ? "text-rose-600" : "text-amber-600"}`} />
            </CardDescription>
            <CardTitle className={`text-xl sm:text-2xl font-bold ${isPharmacy ? "text-rose-700" : "text-amber-700"}`}>
              {liveStats.lowStockCount.toLocaleString("id-ID")} Produk
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Link
              href={bHref("/laporan/stok-alert")}
              className={`text-[11px] font-semibold hover:underline flex items-center justify-between ${
                isPharmacy ? "text-rose-600" : "text-amber-700"
              }`}
            >
              <span>{isPharmacy ? "Filter H-30 & H-90" : "Cek Kebutuhan Reorder"}</span>
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>

        {/* Card 4: Total Aset Inventori */}
        <Card className="border-slate-200 bg-white">
          <CardHeader className="pb-2">
            <CardDescription className="flex justify-between items-center text-slate-500">
              <span>Total Nilai Inventori</span>
              <Boxes className="h-4 w-4 text-indigo-600" />
            </CardDescription>
            <CardTitle className="text-xl sm:text-2xl font-bold text-indigo-700">
              {formatRupiah(liveStats.totalStockValue)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Link
              href={bHref("/master/obat")}
              className="text-[11px] text-indigo-600 font-semibold hover:underline flex items-center justify-between"
            >
              <span>Kelola Harga, HPP &amp; Stok</span>
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Main Feature Action Tiles */}
      <div>
        <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-3">
          {isPharmacy ? "Akses Cepat Modul Apotek" : isPlastic ? "Akses Cepat Modul Toko Plastik" : "Akses Cepat Modul Happy Kids"}
        </h2>
        <div className={`grid grid-cols-2 sm:grid-cols-3 ${isOwner ? "lg:grid-cols-6" : "lg:grid-cols-4"} gap-3`}>
          <Link href={bHref("/pos")} className="group">
            <div className="p-4 bg-white rounded-xl border border-slate-200 hover:border-emerald-500 hover:shadow-md transition-all text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <ShoppingCart className="h-5 w-5" />
              </div>
              <p className="font-semibold text-xs text-slate-800">Kasir POS</p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {isPharmacy ? "Resep & Racikan" : "Barcode Cepat"}
              </p>
            </div>
          </Link>

          <Link href={bHref("/master/obat")} className="group">
            <div className="p-4 bg-white rounded-xl border border-slate-200 hover:border-blue-500 hover:shadow-md transition-all text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <Boxes className="h-5 w-5" />
              </div>
              <p className="font-semibold text-xs text-slate-800">Master Data</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Harga, HPP &amp; Stok</p>
            </div>
          </Link>

          {isOwner && (
            <Link href={bHref("/inventory/pbf")} className="group">
              <div className="p-4 bg-white rounded-xl border border-slate-200 hover:border-purple-500 hover:shadow-md transition-all text-center">
                <div className="w-10 h-10 mx-auto rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                  <Truck className="h-5 w-5" />
                </div>
                <p className="font-semibold text-xs text-slate-800">
                  PBF &amp; Tagihan
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Invoice &amp; Jatuh Tempo
                </p>
              </div>
            </Link>
          )}

          <Link href={bHref("/inventory/kartu-stok")} className="group">
            <div className="p-4 bg-white rounded-xl border border-slate-200 hover:border-teal-500 hover:shadow-md transition-all text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-teal-100 text-teal-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <Boxes className="h-5 w-5" />
              </div>
              <p className="font-semibold text-xs text-slate-800">Kartu Stok</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Mutasi Otomatis</p>
            </div>
          </Link>

          <Link href={bHref("/crm/whatsapp")} className="group">
            <div className="p-4 bg-white rounded-xl border border-slate-200 hover:border-green-500 hover:shadow-md transition-all text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-green-100 text-green-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <MessageSquare className="h-5 w-5" />
              </div>
              <p className="font-semibold text-xs text-slate-800">WhatsApp</p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {isPharmacy ? "Struk & Tebus Obat" : "Katalog & Promo Anak"}
              </p>
            </div>
          </Link>

          {isOwner && (
            <Link href={bHref("/akuntansi/laporan")} className="group">
              <div className="p-4 bg-white rounded-xl border border-slate-200 hover:border-amber-500 hover:shadow-md transition-all text-center">
                <div className="w-10 h-10 mx-auto rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                  <Sparkles className="h-5 w-5" />
                </div>
                <p className="font-semibold text-xs text-slate-800">Laba Rugi</p>
                <p className="text-[10px] text-slate-400 mt-0.5">Neraca Keuangan</p>
              </div>
            </Link>
          )}
        </div>
      </div>

      {/* Two-Column Detail Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Column: Alerts or Reorder */}
        {isPharmacy ? (
          <Card className="border-slate-200">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2 text-rose-700">
                  <Clock className="h-4 w-4" />
                  Peringatan Batch Kedaluwarsa (FIFO Watch)
                </CardTitle>
                <CardDescription>
                  Obat dengan tanggal expired terdekat yang harus diprioritaskan keluar
                </CardDescription>
              </div>
              <Link href={bHref("/laporan/stok-alert")}>
                <Button variant="outline" size="sm" className="text-xs">
                  Lihat Semua
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {expiredAlerts.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Belum ada peringatan batch kedaluwarsa.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {expiredAlerts.map((alert, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl border flex items-center justify-between bg-slate-50 hover:bg-slate-100 transition-colors"
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold text-xs text-slate-800">{alert.productName}</p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono bg-slate-200 px-1.5 py-0.2 rounded text-[10px]">
                            Batch: {alert.batchNumber}
                          </span>
                          <span>
                            Stok: <b>{alert.quantity} {alert.unit}</b>
                          </span>
                        </div>
                      </div>
                      <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${alert.badgeColor}`}>
                        {alert.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="border-slate-200">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2 text-amber-700">
                  <Package className="h-4 w-4" />
                  Status Stok Menipis & Reorder ({isPlastic ? "Toko Plastik" : "Happy Kids"})
                </CardTitle>
                <CardDescription>
                  {isPlastic
                    ? "Produk plastik & kemasan terlaris yang perlu segera dipesan ulang ke distributor"
                    : "Mainan terlaris dengan stok rak kritis yang perlu segera dipesan ulang ke distributor"}
                </CardDescription>
              </div>
              <Link href={bHref(isOwner ? "/inventory/pesanan" : "/master/obat")}>
                <Button variant="outline" size="sm" className="text-xs">
                  {isOwner ? "Buat SP" : "Cek Stok"}
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {lowStockItems.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Semua stok produk saat ini aman (&ge; 3).
                </p>
              ) : (
                <div className="space-y-2">
                  {lowStockItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-xl border border-amber-200/80 bg-amber-50/40 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-xs text-slate-800 truncate">{item.name}</p>
                        <p className="text-[10px] text-slate-500">{item.category}</p>
                      </div>
                      <span className={`text-[11px] font-bold font-mono px-2.5 py-0.5 rounded-full shrink-0 ${item.totalStock <= 0 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                        Sisa {item.totalStock} {item.baseUnit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Right Column: Online Channels for Pharmacy OR Best-Sellers for Toys */}
        {isPharmacy ? (
          <Card className="border-slate-200">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2 text-blue-700">
                  <Globe className="h-4 w-4" />
                  Integrasi Pesanan Online Apotek
                </CardTitle>
                <CardDescription>
                  Sinkronisasi otomatis order masuk dari kanal eksternal & Webstore
                </CardDescription>
              </div>
              <Link href={bHref("/online-orders")}>
                <Button variant="outline" size="sm" className="text-xs">
                  Kelola Order
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {onlineOrders.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Belum ada pesanan online masuk.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {onlineOrders.map((order: any) => (
                    <div
                      key={order.id}
                      className="p-3 rounded-xl border border-slate-200 bg-white hover:border-blue-300 transition-colors flex items-center justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              order.channel === "WEBSTORE_INTERNAL" || order.channel === "WEBSTORE"
                                ? "cyan"
                                : "secondary"
                            }
                            className="text-[9px]"
                          >
                            {order.channel === "WEBSTORE_INTERNAL"
                              ? "WEBSTORE TAMANSARI"
                              : "PESANAN ONLINE"}
                          </Badge>
                          <span className="font-mono text-[10px] text-slate-400">
                            {order.orderNumber}
                          </span>
                        </div>
                        <p className="font-semibold text-xs text-slate-800">
                          {order.customerName} &bull; <span className="text-slate-500 font-normal">{order.phone}</span>
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {(order.items || []).map((i: any) => `${i.productName || i.name} (${i.qty} ${i.unitName || i.unit || "Pcs"})`).join(", ")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-xs text-emerald-700">
                          {formatRupiah(order.totalAmount)}
                        </p>
                        <Badge variant={order.status === "PENDING" ? "destructive" : "default"} className="text-[9px] mt-1">
                          {order.status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card className="border-slate-200">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2 text-orange-700">
                  <Flame className="h-4 w-4 text-orange-600" />
                  {isPlastic ? "Produk Plastik Terlaris" : "Mainan Best-Seller & Terlaris Minggu Ini"}
                </CardTitle>
                <CardDescription>
                  {isPlastic
                    ? "Item plastik & kemasan dengan perputaran stok tercepat di Toko Plastik"
                    : "Item dengan perputaran stok tercepat di Happy Kids"}
                </CardDescription>
              </div>
              <Link href={bHref("/pos")}>
                <Button variant="outline" size="sm" className="text-xs">
                  Buka Kasir
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {bestSellers.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Belum ada data penjualan 7 hari terakhir.
                </p>
              ) : (
                <div className="space-y-2">
                  {bestSellers.map((item, idx) => (
                    <div
                      key={item.productId}
                      className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-orange-100 text-orange-800 text-[11px] font-bold flex items-center justify-center shrink-0">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-xs text-slate-800 truncate">{item.productName}</p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            Terjual {item.totalQtySold} {item.baseUnit} &bull; Stok {item.currentStock}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold font-mono text-emerald-700 shrink-0">
                        {formatRupiah(item.totalRevenue)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
    </>
  );
}
