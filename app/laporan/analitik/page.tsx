"use client";

import React from "react";
import {
  TrendingUp,
  Sparkles,
  BarChart3,
  Calendar,
  Truck,
  ArrowUpRight,
  ShieldCheck,
  Percent,
  CheckCircle,
} from "lucide-react";
import { INITIAL_PRODUCTS } from "@/lib/mock-data";
import { formatRupiah } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export default function AnalitikCerdasPage() {
  // Smart Forecasting Data Model (kosong hingga riwayat penjualan tersedia)
  const forecastData: Array<{
    productName: string;
    unit: string;
    currentStock: number;
    avgSalesWeekly: number;
    leadTimeDays: number;
    safetyStock: number;
    reorderPoint: number;
    recommendedOrderQty: number;
    estimatedBudget: number;
    confidence: string;
  }> = [];

  // Price & Competitor Analysis
  const priceAnalysis: Array<{
    productName: string;
    unit: string;
    hpp: number;
    ourPrice: number;
    ourMargin: string;
    marketAvgPrice: number;
    competitorMin: number;
    competitorMax: number;
    status: string;
  }> = [];

  // Discount Impact on Profit Analysis
  const discountImpact: Array<{
    promoName: string;
    transactionsCount: number;
    grossSales: number;
    discountGiven: number;
    netSales: number;
    totalCOGS: number;
    netProfit: number;
    profitMargin: string;
    impactVerdict: string;
  }> = [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-xl border">
        <div>
          <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-teal-600" />
            Laporan Analitik Cerdas (Smart Forecasting & Analisa Profit)
          </h1>
          <p className="text-xs text-slate-500">
            Prediksi kebutuhan restock dari rata-rata penjualan (Safety Stock), analisa harga pasar, dan efektivitas diskon.
          </p>
        </div>

        <Badge variant="cyan" className="text-xs">
          AI Engine: Algoritma Moving Average Terkalibrasi
        </Badge>
      </div>

      {/* SECTION 1: SMART FORECASTING */}
      <Card className="border-slate-200 bg-white">
        <CardHeader>
          <div className="flex justify-between items-start">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Truck className="h-4 w-4 text-emerald-600" />
                1. Smart Restock Forecasting (Prediksi Kebutuhan Belanja PBF)
              </CardTitle>
              <CardDescription>
                Dihitung dari laju penjualan harian (run-rate), lead time pengiriman PBF, dan batas safety stock
              </CardDescription>
            </div>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
              Total Est. Modal Belanja: {formatRupiah(forecastData.reduce((s, f) => s + f.estimatedBudget, 0))}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="p-3">Nama Obat</th>
                  <th className="p-3 text-right">Stok Saat Ini</th>
                  <th className="p-3 text-right">Kecepatan Jual</th>
                  <th className="p-3 text-right">Lead Time PBF</th>
                  <th className="p-3 text-right font-bold text-emerald-800">Saran Order ke PBF</th>
                  <th className="p-3 text-right">Estimasi Anggaran</th>
                  <th className="p-3 text-center">Tingkat Akurasi</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-700">
                {forecastData.map((f, i) => (
                  <tr key={i} className="hover:bg-slate-50/80">
                    <td className="p-3 font-semibold text-slate-800">{f.productName}</td>
                    <td className="p-3 text-right font-bold">{f.currentStock} {f.unit}</td>
                    <td className="p-3 text-right text-slate-600">{f.avgSalesWeekly} {f.unit}/minggu</td>
                    <td className="p-3 text-right text-slate-500">{f.leadTimeDays} Hari</td>
                    <td className="p-3 text-right font-black text-emerald-700 text-sm">
                      Pesan {f.recommendedOrderQty} {f.unit}
                    </td>
                    <td className="p-3 text-right font-bold text-slate-800">
                      {formatRupiah(f.estimatedBudget)}
                    </td>
                    <td className="p-3 text-center">
                      <Badge variant="success" className="text-[10px]">
                        {f.confidence} Akurat
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* SECTION 2: PRICE & COMPETITOR ANALYSIS */}
      <Card className="border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-teal-600" />
            2. Analisa Harga Jual vs HPP & Benchmark Pasar
          </CardTitle>
          <CardDescription>
            Memastikan margin keuntungan tetap sehat tanpa membuat harga apotek kalah saing
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="p-3">Nama Obat</th>
                  <th className="p-3 text-right">HPP Beli</th>
                  <th className="p-3 text-right">Harga Jual Apotek</th>
                  <th className="p-3 text-right">Margin Kita</th>
                  <th className="p-3 text-right">Rata-rata Pasar</th>
                  <th className="p-3 text-right">Rentang Kompetitor</th>
                  <th className="p-3 text-center">Evaluasi Posisi</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-700">
                {priceAnalysis.map((p, i) => (
                  <tr key={i} className="hover:bg-slate-50/80">
                    <td className="p-3 font-semibold text-slate-800">
                      {p.productName} ({p.unit})
                    </td>
                    <td className="p-3 text-right text-slate-500">{formatRupiah(p.hpp)}</td>
                    <td className="p-3 text-right font-bold text-emerald-700">
                      {formatRupiah(p.ourPrice)}
                    </td>
                    <td className="p-3 text-right font-bold text-slate-800">{p.ourMargin}</td>
                    <td className="p-3 text-right text-slate-600 font-medium">
                      {formatRupiah(p.marketAvgPrice)}
                    </td>
                    <td className="p-3 text-right text-[11px] text-slate-400">
                      {formatRupiah(p.competitorMin)} - {formatRupiah(p.competitorMax)}
                    </td>
                    <td className="p-3 text-center">
                      <Badge variant="cyan" className="text-[10px]">
                        {p.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* SECTION 3: DISCOUNT IMPACT ON PROFIT */}
      <Card className="border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Percent className="h-4 w-4 text-purple-600" />
            3. Analisa Dampak Promo & Diskon Terhadap Laba Bersih
          </CardTitle>
          <CardDescription>
            Menilai apakah program diskon member meningkatkan volume tanpa menggerus profit margin
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b text-slate-500 uppercase text-[10px] font-semibold">
                <tr>
                  <th className="p-3">Program Promo</th>
                  <th className="p-3 text-right">Volume Transaksi</th>
                  <th className="p-3 text-right">Omset Kotor</th>
                  <th className="p-3 text-right">Potongan Diskon</th>
                  <th className="p-3 text-right">HPP (COGS)</th>
                  <th className="p-3 text-right font-bold text-emerald-800">Laba Bersih</th>
                  <th className="p-3 text-right">Margin Laba</th>
                  <th className="p-3">Kesimpulan Efektivitas</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-700">
                {discountImpact.map((d, i) => (
                  <tr key={i} className="hover:bg-slate-50/80">
                    <td className="p-3 font-semibold text-slate-800">{d.promoName}</td>
                    <td className="p-3 text-right font-bold">{d.transactionsCount} Struk</td>
                    <td className="p-3 text-right">{formatRupiah(d.grossSales)}</td>
                    <td className="p-3 text-right text-rose-600 font-bold">
                      -{formatRupiah(d.discountGiven)}
                    </td>
                    <td className="p-3 text-right text-slate-500">{formatRupiah(d.totalCOGS)}</td>
                    <td className="p-3 text-right font-black text-emerald-700 text-sm">
                      {formatRupiah(d.netProfit)}
                    </td>
                    <td className="p-3 text-right font-bold text-slate-900">{d.profitMargin}</td>
                    <td className="p-3 text-emerald-700 font-semibold">{d.impactVerdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
