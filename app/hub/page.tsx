"use client";

/**
 * /hub/page.tsx
 * Portal Utama Gigin's Business Centre — hanya untuk OWNER.
 * Menampilkan ringkasan semua unit bisnis, login history, dan activity log terbaru.
 */

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Building2, Pill, Gamepad2, Package, TrendingUp, Users, ShoppingCart,
  Clock, AlertCircle, CheckCircle2, XCircle, ArrowRight,
  BarChart3, Shield, LogOut, Settings, Eye, KeyRound, History, RefreshCw
} from "lucide-react";
import { HubHeader } from "@/components/hub/hub-header";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import { useAuth } from "@/lib/use-auth";

const INITIAL_BUSINESSES = [
  {
    id: "biz-apotik-tamansari",
    slug: "apotik-tamansari",
    name: "Apotik Tamansari",
    type: "PHARMACY",
    icon: Pill,
    color: "emerald",
    stats: { revenue: 0, transactions: 0, lowStock: 0, activeUsers: 0, products: 0, stockValue: 0 },
    lastActivity: "—",
    status: "online",
  },
  {
    id: "biz-toko-mainan-lelea",
    slug: "toko-mainan-pasar-lelea",
    name: "Toko Mainan Pasar Lelea",
    type: "RETAIL_TOYS",
    icon: Gamepad2,
    color: "amber",
    stats: { revenue: 0, transactions: 0, lowStock: 0, activeUsers: 0, products: 0, stockValue: 0 },
    lastActivity: "—",
    status: "online",
  },
  {
    id: "biz-toko-plastik",
    slug: "toko-plastik",
    name: "Toko Plastik",
    type: "RETAIL_PLASTIC",
    icon: Package,
    color: "indigo",
    stats: { revenue: 0, transactions: 0, lowStock: 0, activeUsers: 0, products: 0, stockValue: 0 },
    lastActivity: "—",
    status: "online",
  },
];

function formatRelative(iso: string | null): string {
  if (!iso) return "Belum ada aktivitas";
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return "Baru saja";
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  return new Date(iso).toLocaleDateString("id-ID");
}

function formatRupiah(n: number) {
  return "Rp " + n.toLocaleString("id-ID");
}

export default function HubPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"overview" | "login" | "activity">("overview");
  const [businesses, setBusinesses] = useState(INITIAL_BUSINESSES);
  const [platformTotals, setPlatformTotals] = useState({
    revenue: 0,
    transactions: 0,
    lowStock: 0,
    activeUsers: 0,
    products: 0,
  });
  const [loginHistory, setLoginHistory] = useState<Array<{ id: string; user: string; business: string; ip: string; device: string; status: string; time: string }>>([]);
  const [activityLog, setActivityLog] = useState<Array<{ id: string; user: string; business: string; module: string; action: string; desc: string; time: string }>>([]);
  const [isRevokingSessions, setIsRevokingSessions] = useState(false);

  const handleForceRefreshAllSessions = async () => {
    if (
      !confirm(
        "Putus paksa SEMUA sesi login aktif di seluruh perangkat dan kirim perintah refresh otomatis?\n\nSemua akun (termasuk Anda) akan otomatis keluar dan wajib login ulang."
      )
    ) {
      return;
    }
    setIsRevokingSessions(true);
    try {
      const res = await fetch("/api/admin/sessions/revoke-all", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        alert(data?.message || "Gagal memutus paksa semua sesi.");
        return;
      }
      alert(data.message || "Semua sesi berhasil diputus. Mengalihkan ke halaman login...");
      window.location.href = user?.role === "DEVELOPER" ? "/login-dev" : "/login";
    } catch {
      alert("Terjadi kesalahan saat mengirim perintah refresh server.");
    } finally {
      setIsRevokingSessions(false);
    }
  };

  useEffect(() => {
    async function loadHubData() {
      try {
        const [auditRes, sumRes] = await Promise.all([
          fetch("/api/audit-logs?limit=5", { cache: "no-store" }),
          fetch("/api/hub/summary", { cache: "no-store" }),
        ]);
        if (sumRes.status === 402 || auditRes.status === 402) {
          window.location.href = "/hub/subscription?expired=1";
          return;
        }
        const data = await auditRes.json().catch(() => null);
        if (data?.success) {
          if (Array.isArray(data.loginLogs)) {
            setLoginHistory(
              data.loginLogs.slice(0, 5).map((l: any) => ({
                id: l.id,
                user: `${l.userName} (${l.role})`,
                business: l.businessName || "Semua Bisnis",
                ip: l.ipAddress || "-",
                device: l.device || "-",
                status: l.status || "SUCCESS",
                time: l.time || "-",
              }))
            );
          }
          if (Array.isArray(data.activityLogs)) {
            setActivityLog(
              data.activityLogs.slice(0, 5).map((a: any) => ({
                id: a.id,
                user: a.userName,
                business: a.businessName,
                module: a.module,
                action: a.action,
                desc: a.description,
                time: a.time,
              }))
            );
          }
        }
        const sumData = await sumRes.json().catch(() => null);
        if (sumData?.success && Array.isArray(sumData.businesses)) {
          setBusinesses((prev) =>
            prev.map((b) => {
              const live = sumData.businesses.find((sb: any) => sb.slug === b.slug);
              if (!live) return b;
              return {
                ...b,
                stats: {
                  revenue: live.todayRevenue,
                  transactions: live.todayTransactions,
                  lowStock: live.lowStockCount,
                  activeUsers: live.activeUsers,
                  products: live.productCount,
                  stockValue: live.totalStockValue,
                },
                lastActivity: formatRelative(live.lastActivityAt),
              };
            })
          );
          if (sumData.totals) {
            setPlatformTotals(sumData.totals);
          }
        }
      } catch (err) {
        console.error("Gagal memuat data Hub:", err);
      }
    }
    loadHubData();
  }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <HubHeader />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Welcome */}
        <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Selamat datang, {user?.name || "Gigin"} 👋</h2>
            <p className="text-gray-500 mt-1">Kelola semua unit bisnis Anda dari sini.</p>
          </div>
          <button
            type="button"
            onClick={handleForceRefreshAllSessions}
            disabled={isRevokingSessions}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-60 self-start sm:self-center"
            title="Putus semua sesi login aktif dan paksa refresh seluruh tab terbuka"
          >
            <RefreshCw className={`w-4 h-4 ${isRevokingSessions ? "animate-spin" : ""}`} />
            <span>{isRevokingSessions ? "Memproses..." : "Paksa Refresh Semua Sesi"}</span>
          </button>
        </div>

        {/* Business Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {businesses.map((biz) => {
            const Icon = biz.icon;
            const isEmerald = biz.color === "emerald";
            const isIndigo = biz.color === "indigo";
            return (
              <div key={biz.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow">
                {/* Card Header */}
                <div className={`px-6 py-4 ${isEmerald ? "bg-gradient-to-r from-emerald-600 to-teal-600" : isIndigo ? "bg-gradient-to-r from-indigo-600 to-blue-600" : "bg-gradient-to-r from-amber-500 to-orange-500"}`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex items-center justify-center shrink-0 ${
                          biz.type === "PHARMACY"
                            ? "w-11 h-11 rounded-full bg-white p-0.5 shadow-sm ring-2 ring-white/40"
                            : "w-10 h-10 bg-white/20 rounded-xl"
                        }`}
                      >
                        {biz.type === "PHARMACY" ? (
                          <img
                            src={APOTEK_TAMANSARI_LOGO}
                            alt={biz.name}
                            className="w-full h-full object-contain rounded-full"
                          />
                        ) : (
                          <Icon className="w-5 h-5 text-white" />
                        )}
                      </div>
                      <div>
                        <h3 className="font-bold text-white">{biz.name}</h3>
                        <p className="text-xs text-white/80">
                          {biz.type === "PHARMACY" ? "🏥 Apotek" : biz.type === "RETAIL_PLASTIC" ? "📦 Retail Plastik" : "🧸 Retail Mainan"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-2 h-2 bg-green-300 rounded-full animate-pulse" />
                      <span className="text-xs text-white/80">Online</span>
                    </div>
                  </div>
                </div>

                {/* Card Stats */}
                <div className="px-6 py-4 grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500">Pendapatan Hari Ini</p>
                    <p className="font-bold text-gray-900 text-lg">{formatRupiah(biz.stats.revenue)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Transaksi Hari Ini</p>
                    <p className="font-bold text-gray-900 text-lg">{biz.stats.transactions}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Total Produk / Stok</p>
                    <p className="font-bold text-gray-900 text-lg">
                      {biz.stats.products.toLocaleString("id-ID")} SKU
                    </p>
                    <p className="text-[11px] text-gray-400">
                      {formatRupiah(biz.stats.stockValue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Pengguna Aktif</p>
                    <p className="font-bold text-gray-900 text-lg">{biz.stats.activeUsers} orang</p>
                    {biz.stats.lowStock > 0 && (
                      <p className="text-[11px] text-red-500 font-medium">
                        {biz.stats.lowStock.toLocaleString("id-ID")} stok perlu cek
                      </p>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="px-6 pb-4 flex items-center justify-between">
                  <span className="text-xs text-gray-400">Aktivitas: {biz.lastActivity}</span>
                  <div className="flex gap-2">
                    <Link
                      href={`/b/${biz.slug}/dashboard`}
                      className={`flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg ${
                        isEmerald ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : isIndigo ? "bg-indigo-50 text-indigo-700 hover:bg-indigo-100" : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                      } transition-colors`}
                    >
                      Buka Dashboard <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href={`/b/${biz.slug}/pos`}
                      className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
                    >
                      POS
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Tabs */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
          <div className="border-b border-gray-200">
            <div className="flex">
              {[
                { key: "overview", label: "Ringkasan Platform", icon: BarChart3 },
                { key: "login", label: "Login History", icon: Shield },
                { key: "activity", label: "Audit Trail", icon: Eye },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key as typeof activeTab)}
                    className={`flex items-center gap-2 px-5 py-3.5 text-sm font-medium border-b-2 transition-colors ${
                      activeTab === tab.key
                        ? "border-indigo-600 text-indigo-600"
                        : "border-transparent text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-6">
            {/* Overview Tab */}
            {activeTab === "overview" && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: "Total Pendapatan Hari Ini", value: formatRupiah(platformTotals.revenue), icon: TrendingUp, color: "text-emerald-600 bg-emerald-50" },
                  { label: "Total Transaksi", value: platformTotals.transactions.toLocaleString("id-ID"), icon: ShoppingCart, color: "text-blue-600 bg-blue-50" },
                  { label: "Total Pengguna Aktif", value: `${platformTotals.activeUsers} orang`, icon: Users, color: "text-purple-600 bg-purple-50" },
                  { label: "Stok Perlu Perhatian", value: `${platformTotals.lowStock.toLocaleString("id-ID")} produk`, icon: AlertCircle, color: "text-red-600 bg-red-50" },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label} className="p-4 rounded-xl bg-gray-50">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center mb-3 ${item.color}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <p className="text-xs text-gray-500">{item.label}</p>
                      <p className="font-bold text-gray-900 text-lg mt-0.5">{item.value}</p>
                    </div>
                  );
                })}
                <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Menampilkan 4 log perubahan data terbaru</span>
                  <Link
                    href="/hub/audit-logs"
                    className="font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                  >
                    Buka Halaman Audit Trail & Diff Lengkap <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            )}

            {/* Login History Tab */}
            {activeTab === "login" && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                      <th className="pb-3 font-medium">Waktu</th>
                      <th className="pb-3 font-medium">Pengguna</th>
                      <th className="pb-3 font-medium">Bisnis</th>
                      <th className="pb-3 font-medium">IP</th>
                      <th className="pb-3 font-medium">Device</th>
                      <th className="pb-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {loginHistory.map((log) => (
                      <tr key={log.id} className="hover:bg-gray-50">
                        <td className="py-3 text-gray-500 whitespace-nowrap">{log.time}</td>
                        <td className="py-3 font-medium text-gray-900">{log.user}</td>
                        <td className="py-3 text-gray-600">{log.business}</td>
                        <td className="py-3 text-gray-500 font-mono text-xs">{log.ip}</td>
                        <td className="py-3 text-gray-500">{log.device}</td>
                        <td className="py-3">
                          {log.status === "SUCCESS" ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                              <CheckCircle2 className="w-3 h-3" /> Berhasil
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 bg-red-50 px-2 py-0.5 rounded-full">
                              <XCircle className="w-3 h-3" /> Gagal
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Menampilkan 4 riwayat login terbaru</span>
                  <Link
                    href="/hub/audit-logs"
                    className="font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                  >
                    Buka Halaman Audit Logs Lengkap <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            )}

            {/* Audit Trail Tab */}
            {activeTab === "activity" && (
              <div className="space-y-3">
                {activityLog.map((log) => {
                  const actionColors: Record<string, string> = {
                    CREATE: "bg-blue-50 text-blue-700",
                    UPDATE: "bg-amber-50 text-amber-700",
                    DELETE: "bg-red-50 text-red-700",
                    VOID: "bg-red-50 text-red-700",
                    APPROVE: "bg-emerald-50 text-emerald-700",
                  };
                  return (
                    <div key={log.id} className="flex items-start gap-4 p-4 rounded-xl bg-gray-50 hover:bg-gray-100 transition-colors">
                      <div className="flex-shrink-0 mt-0.5">
                        <span className={`inline-block text-xs font-bold px-2 py-0.5 rounded-full ${actionColors[log.action] ?? "bg-gray-100 text-gray-700"}`}>
                          {log.action}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-900">{log.desc}</p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          <span className="font-medium">{log.user}</span> · {log.business} · {log.module}
                        </p>
                      </div>
                      <div className="flex-shrink-0 text-xs text-gray-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {log.time}
                      </div>
                    </div>
                  );
                })}
                <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                  <span className="text-gray-400">Menampilkan 4 log perubahan data terbaru</span>
                  <Link
                    href="/hub/audit-logs"
                    className="font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                  >
                    Buka Halaman Audit Trail & Diff Lengkap <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Quick Links */}
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            href="/hub/access-control"
            className="flex items-center gap-3 p-4 bg-white rounded-2xl border border-gray-200 hover:border-indigo-400 hover:shadow-md transition-all group"
          >
            <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-gray-900 block group-hover:text-indigo-600">
                Role & Access Control
              </span>
              <span className="text-[11px] text-gray-500">Kelola akun, cabang & izin granular</span>
            </div>
          </Link>

          <Link
            href="/hub/audit-logs"
            className="flex items-center gap-3 p-4 bg-white rounded-2xl border border-gray-200 hover:border-indigo-400 hover:shadow-md transition-all group"
          >
            <div className="w-10 h-10 rounded-xl bg-purple-50 flex items-center justify-center text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors">
              <History className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-gray-900 block group-hover:text-purple-600">
                Audit Trail & Login Logs
              </span>
              <span className="text-[11px] text-gray-500">Riwayat login & perbandingan data</span>
            </div>
          </Link>

          <Link
            href="/b/apotik-tamansari/pos"
            className="flex items-center gap-3 p-4 bg-white rounded-2xl border border-gray-200 hover:border-emerald-400 hover:shadow-md transition-all group"
          >
            <div className="w-10 h-10 rounded-full bg-white p-0.5 flex items-center justify-center shadow-xs ring-1 ring-emerald-200 shrink-0">
              <img
                src={APOTEK_TAMANSARI_LOGO}
                alt="Apotek Tamansari"
                className="w-full h-full object-contain rounded-full"
              />
            </div>
            <div>
              <span className="text-xs font-bold text-gray-900 block group-hover:text-emerald-600">
                Kasir POS Apotek
              </span>
              <span className="text-[11px] text-gray-500">Unit Apotik Tamansari</span>
            </div>
          </Link>

          <Link
            href="/b/toko-mainan-pasar-lelea/pos"
            className="flex items-center gap-3 p-4 bg-white rounded-2xl border border-gray-200 hover:border-amber-400 hover:shadow-md transition-all group"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600 group-hover:bg-amber-600 group-hover:text-white transition-colors">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-gray-900 block group-hover:text-amber-600">
                Kasir POS Toko Mainan
              </span>
              <span className="text-[11px] text-gray-500">Unit Toko Mainan Pasar Lelea</span>
            </div>
          </Link>

          <Link
            href="/b/toko-plastik/pos"
            className="flex items-center gap-3 p-4 bg-white rounded-2xl border border-gray-200 hover:border-indigo-400 hover:shadow-md transition-all group"
          >
            <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-gray-900 block group-hover:text-indigo-600">
                Kasir POS Toko Plastik
              </span>
              <span className="text-[11px] text-gray-500">Unit Toko Plastik</span>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
