"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  Bell,
  Search,
  Clock,
  UserCheck,
  AlertTriangle,
  ShoppingBag,
  Menu,
  ChevronDown,
  Building2,
  Check,
  Pill,
  Sparkles,
  ArrowRightLeft,
  Store,
  LogOut,
  Bot,
} from "lucide-react";
import { formatRupiah } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useBusinessStore, BusinessType } from "@/lib/business-store";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import { useAuth } from "@/lib/use-auth";
import { useSidebarStore } from "@/lib/sidebar-store";
import { useAiPharmacistStore } from "@/lib/ai-pharmacist-store";

export function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const {
    activeBusiness,
    availableBusinesses,
    statsLoaded,
    switchBusiness,
    syncLiveSummaries,
    platformName,
  } = useBusinessStore();
  const { user, businessAccesses, logout } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const { isOpen: isSidebarOpen, toggle: toggleSidebar } = useSidebarStore();
  const { isOpen: isAiOpen, toggle: toggleAiChat, close: closeAiChat } = useAiPharmacistStore();
  const [showRoleMenu, setShowRoleMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showBusinessMenu, setShowBusinessMenu] = useState(false);
  const [subReminder, setSubReminder] = useState<{ text: string; tone: "amber" | "rose" } | null>(null);
  const [pbfDueAlerts, setPbfDueAlerts] = useState<
    Array<{
      id: string;
      invoiceNumber: string;
      supplierName: string;
      dueDate: string | null;
      remainingAmount: number;
      daysUntilDue: number | null;
      urgency: "OVERDUE" | "TODAY" | "UPCOMING";
    }>
  >([]);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // Load live per-business metrics (today's sales in WIB, stock value, etc.) from Neon Postgres
  const lastSummaryFetchRef = React.useRef<number>(0);
  const fetchLiveSummaries = React.useCallback(() => {
    if (!user) return;
    lastSummaryFetchRef.current = Date.now();
    fetch("/api/hub/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.success && Array.isArray(d.businesses)) {
          syncLiveSummaries(d.businesses);
        }
      })
      .catch(() => {});
  }, [user, syncLiveSummaries]);

  React.useEffect(() => {
    if (!user) return;
    fetchLiveSummaries();
    const interval = setInterval(fetchLiveSummaries, 60 * 1000);
    const onPosUpdated = () => fetchLiveSummaries();
    const onStorage = (e: StorageEvent) => {
      if (e.key === "last_pos_sale_sync") fetchLiveSummaries();
    };
    window.addEventListener("pos_updated", onPosUpdated);
    window.addEventListener("storage", onStorage);
    return () => {
      clearInterval(interval);
      window.removeEventListener("pos_updated", onPosUpdated);
      window.removeEventListener("storage", onStorage);
    };
  }, [user, fetchLiveSummaries]);

  React.useEffect(() => {
    if (showBusinessMenu && Date.now() - lastSummaryFetchRef.current > 5000) {
      fetchLiveSummaries();
    }
  }, [showBusinessMenu, fetchLiveSummaries]);

  const getUserRoleForSlug = (slug: string): string => {
    if (user?.role === "DEVELOPER") return "DEVELOPER";
    if (user?.role === "OWNER") return "OWNER";
    const acc = businessAccesses.find((a) => a.businessSlug === slug);
    return acc?.role || user?.role || activeBusiness.role;
  };

  const visibleBusinesses = isOwner
    ? availableBusinesses
    : availableBusinesses.filter((b) =>
        businessAccesses.some((a) => a.businessSlug === b.slug)
      );
  const dropdownBusinesses = visibleBusinesses.length > 0 ? visibleBusinesses : [activeBusiness];

  // Load real PBF due-date warning alerts (H-7 up to due date / overdue) — OWNER ONLY
  React.useEffect(() => {
    if (!isOwner) {
      setPbfDueAlerts([]);
      return;
    }
    let active = true;
    const loadAlerts = () => {
      const slug = activeBusiness?.slug || "apotik-tamansari";
      fetch(`/api/inventory/pbf?businessSlug=${encodeURIComponent(slug)}&includePhoto=false`, {
        cache: "no-store",
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.success && Array.isArray(d.dueAlerts)) {
            setPbfDueAlerts(d.dueAlerts);
          }
        })
        .catch(() => {});
    };
    loadAlerts();
    const interval = setInterval(loadAlerts, 5 * 60 * 1000);
    window.addEventListener("pbf_updated", loadAlerts);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("pbf_updated", loadAlerts);
    };
  }, [activeBusiness?.slug, isOwner]);

  // Subscription H-3 & 1-day grace period reminder (strictly OWNER only, never shown to staff)
  React.useEffect(() => {
    if (user?.role !== "OWNER") {
      setSubReminder(null);
      return;
    }
    let active = true;
    fetch("/api/subscription/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.success || !d.subscription) return;
        const s = d.subscription;
        if (!s.enabled || !s.shouldShowReminder) {
          setSubReminder(null);
        } else if (s.isLocked) {
          setSubReminder({
            tone: "rose",
            text: "Langganan & masa tenggang 1 hari berakhir — akses terkunci.",
          });
        } else if (s.isInGracePeriod) {
          setSubReminder({
            tone: "amber",
            text: `Masa tenggang 1 hari aktif (sisa ±${s.graceHoursRemaining} jam). Perpanjang token sekarang.`,
          });
        } else {
          setSubReminder({
            tone: "amber",
            text: `Pengingat: Langganan akan berakhir dalam ${s.daysRemaining} hari.`,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.role, pathname]);

  // Global Keyboard Shortcut: F2 untuk fokus ke pencarian cepat
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const getInitials = (name?: string) => {
    if (!name) return "U";
    const parts = name.split(" ").filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  };

  const isPharmacy =
    activeBusiness.type === "PHARMACY" ||
    activeBusiness.slug.includes("apotik") ||
    activeBusiness.slug.includes("apotek");
  const isPlastic = activeBusiness.type === "RETAIL_PLASTIC";

  React.useEffect(() => {
    if (!isPharmacy && isAiOpen) {
      closeAiChat();
    }
  }, [isPharmacy, isAiOpen, closeAiChat]);

  const handleSwitch = (slug: string) => {
    switchBusiness(slug);
    setShowBusinessMenu(false);
    if (pathname?.startsWith("/b/")) {
      const parts = pathname.split("/");
      parts[2] = slug;
      router.push(parts.join("/"));
    }
  };

  return (
    <>
    {subReminder && (
      <div
        className={`px-3 py-1.5 text-[11px] font-semibold flex flex-wrap items-center justify-center gap-2 border-b ${
          subReminder.tone === "rose"
            ? "bg-rose-600 text-white border-rose-700"
            : "bg-amber-100 text-amber-950 border-amber-300"
        }`}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{subReminder.text}</span>
        <Link
          href="/hub/subscription"
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
            subReminder.tone === "rose"
              ? "bg-white text-rose-700"
              : "bg-amber-900 text-white"
          }`}
        >
          Token &amp; Langganan
        </Link>
      </div>
    )}
    <header className="h-16 border-b bg-white sticky top-0 z-30 flex items-center justify-between gap-2 px-3 sm:px-4 lg:px-6 shadow-xs min-w-0">
      {/* Left: Strip Tiga (Sidebar Toggle) + Multi-Business Switcher */}
      <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
        {/* Tombol Strip Tiga / Hamburger Toggle */}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={isSidebarOpen ? "Tutup Sidebar" : "Buka Sidebar"}
          className={`p-2 rounded-xl border transition-all flex items-center justify-center shrink-0 shadow-2xs ${
            isSidebarOpen
              ? "bg-slate-800 text-white border-slate-800 ring-2 ring-slate-400"
              : "bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-100 border-slate-300"
          }`}
          title={isSidebarOpen ? "Tutup Menu Navigasi" : "Buka Menu Navigasi (Sidebar)"}
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* Mobile View */}
        <div className="flex items-center space-x-2 lg:hidden min-w-0">
          <button
            onClick={() => setShowBusinessMenu(!showBusinessMenu)}
            className="flex items-center space-x-2 text-left min-w-0"
          >
            <div
              className={`rounded-lg flex items-center justify-center shrink-0 ${
                isPharmacy
                  ? "w-8 h-8 rounded-full bg-white p-0.5 shadow-xs"
                  : isPlastic
                  ? "p-1.5 bg-indigo-600 text-white"
                  : "p-1.5 bg-amber-600 text-white"
              }`}
            >
              {isPharmacy ? (
                <img
                  src={APOTEK_TAMANSARI_LOGO}
                  alt={activeBusiness.name}
                  className="w-full h-full object-contain rounded-full"
                />
              ) : (
                <Store className="h-5 w-5" />
              )}
            </div>
            <div>
              <span className="font-bold text-slate-800 text-xs sm:text-sm leading-tight block truncate max-w-[140px]">
                {activeBusiness.name}
              </span>
              <span
                className={`text-[9px] font-semibold ${
                  isPharmacy ? "text-emerald-600" : isPlastic ? "text-indigo-600" : "text-amber-600"
                }`}
              >
                {activeBusiness.typeLabel}
              </span>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>

        {/* Desktop Business Selector Switcher */}
        <div className="hidden lg:block relative">
          <button
            onClick={() => setShowBusinessMenu(!showBusinessMenu)}
            className={`flex items-center space-x-3 px-3 py-1.5 rounded-xl border transition-all text-left group ${
              isPharmacy
                ? "bg-emerald-50/70 border-emerald-200 hover:bg-emerald-100/70 hover:border-emerald-300"
                : isPlastic
                ? "bg-indigo-50/70 border-indigo-200 hover:bg-indigo-100/70 hover:border-indigo-300"
                : "bg-amber-50/70 border-amber-200 hover:bg-amber-100/70 hover:border-amber-300"
            }`}
          >
            <div
              className={`flex items-center justify-center shadow-xs shrink-0 ${
                isPharmacy
                  ? "w-9 h-9 rounded-full bg-white p-0.5 ring-1 ring-emerald-200"
                  : isPlastic
                  ? "w-8 h-8 rounded-lg bg-indigo-600 text-white"
                  : "w-8 h-8 rounded-lg bg-amber-600 text-white"
              }`}
            >
              {isPharmacy ? (
                <img
                  src={APOTEK_TAMANSARI_LOGO}
                  alt={activeBusiness.name}
                  className="w-full h-full object-contain rounded-full"
                />
              ) : (
                <Store className="h-4 w-4" />
              )}
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                  {platformName}
                </span>
                <span
                  className={`text-[9px] px-1 py-0 rounded font-semibold uppercase ${
                    isPharmacy
                      ? "bg-emerald-200 text-emerald-800"
                      : isPlastic
                      ? "bg-indigo-200 text-indigo-800"
                      : "bg-amber-200 text-amber-800"
                  }`}
                >
                  {getUserRoleForSlug(activeBusiness.slug)}
                </span>
              </div>
              <div className="flex items-center space-x-1">
                <span className="text-xs font-bold text-slate-800">
                  {activeBusiness.name}
                </span>
                <ChevronDown className="h-3 w-3 text-slate-400 group-hover:text-slate-600 transition-transform" />
              </div>
            </div>
          </button>

          {/* Business Switcher Dropdown */}
          {showBusinessMenu && (
            <div className="absolute left-0 mt-2 w-80 max-w-[calc(100vw-1rem)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-2 z-50 animate-in fade-in-50 zoom-in-95">
              <div className="px-3 py-2 border-b border-slate-100 mb-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                    <Building2 className="h-3 w-3 text-slate-400" />
                    Pilih Unit Bisnis
                  </span>
                  <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">
                    {dropdownBusinesses.length} Unit Aktif
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Platform Multi-Business: ERP & POS Terintegrasi
                </p>
              </div>

              <div className="space-y-1.5">
                {dropdownBusinesses.map((biz) => {
                  const isCurrent = activeBusiness.id === biz.id;
                  const isBizPharm = biz.type === "PHARMACY";
                  const isBizPlastic = biz.type === "RETAIL_PLASTIC";
                  return (
                    <button
                      key={biz.id}
                      onClick={() => handleSwitch(biz.slug)}
                      className={`w-full text-left p-2.5 rounded-xl transition-all flex items-start justify-between border ${
                        isCurrent
                          ? isBizPharm
                            ? "bg-emerald-50/80 border-emerald-300 text-emerald-950 shadow-xs"
                            : isBizPlastic
                            ? "bg-indigo-50/80 border-indigo-300 text-indigo-950 shadow-xs"
                            : "bg-amber-50/80 border-amber-300 text-amber-950 shadow-xs"
                          : "border-transparent hover:bg-slate-50 text-slate-700"
                      }`}
                    >
                      <div className="flex items-start space-x-2.5">
                        <div
                          className={`mt-0.5 flex items-center justify-center shrink-0 shadow-xs ${
                            isBizPharm
                              ? "w-8 h-8 rounded-full bg-white p-0.5 ring-1 ring-emerald-200"
                              : isBizPlastic
                              ? "w-7 h-7 rounded-lg bg-indigo-600 text-white"
                              : "w-7 h-7 rounded-lg bg-amber-600 text-white"
                          }`}
                        >
                          {isBizPharm ? (
                            <img
                              src={APOTEK_TAMANSARI_LOGO}
                              alt={biz.name}
                              className="w-full h-full object-contain rounded-full"
                            />
                          ) : (
                            <Store className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center space-x-1.5">
                            <span className="text-xs font-bold">{biz.name}</span>
                            <span
                              className={`text-[9px] px-1 py-0.2 rounded font-medium ${
                                isBizPharm
                                  ? "bg-emerald-100 text-emerald-800"
                                  : isBizPlastic
                                  ? "bg-indigo-100 text-indigo-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {biz.typeLabel}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                            {biz.address}
                          </p>
                          <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-400">
                            <span>Role: <strong className="text-slate-600">{getUserRoleForSlug(biz.slug)}</strong></span>
                            <span>•</span>
                            <span className="text-emerald-700 font-medium">
                              Omset Hari Ini: {statsLoaded ? formatRupiah(biz.stats.todaySales) : "Memuat..."}
                            </span>
                          </div>
                        </div>
                      </div>

                      {isCurrent && (
                        <div
                          className={`p-1 rounded-full text-white shrink-0 mt-1 ${
                            isBizPharm ? "bg-emerald-600" : isBizPlastic ? "bg-indigo-600" : "bg-amber-600"
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 pt-2 border-t border-slate-100 px-3 py-1.5 bg-slate-50 rounded-xl text-[10px] text-slate-500 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <ArrowRightLeft className="h-3 w-3 text-slate-400" />
                  Pindah unit mengubah konteks data secara instan
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Quick Search */}
        <div className="hidden xl:flex items-center w-72 relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder={
              isPharmacy
                ? "Cari obat, resep, atau barcode (F2)..."
                : isPlastic
                ? "Cari produk plastik, kemasan, atau barcode (F2)..."
                : "Cari mainan, kode rak, atau barcode (F2)..."
            }
            className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-4 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-600 focus:bg-white transition-all"
          />
          <kbd className="absolute right-2.5 top-2 text-[10px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded font-mono">
            F2
          </kbd>
        </div>
      </div>

      {/* Right Action Section */}
      <div className="flex items-center space-x-2 sm:space-x-3">
        {/* Kasir Register Status (Dot hijau online saja — klik menuju POS) */}
        <Link
          href={
            pathname?.startsWith("/b/")
              ? `/b/${activeBusiness.slug}/pos`
              : "/pos"
          }
          aria-label="Kasir Aktif - Transaksi Berjalan Terus"
          title="POS Kasir Aktif - Transaksi Berjalan Terus Menerus"
          className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-50/80 border border-emerald-200 hover:bg-emerald-100/70 transition-all hover:shadow-xs shrink-0"
        >
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
          </span>
        </Link>

        {/* Tanya Asisten Obat (AI) — Menu Header (Pharmacy Only, menggantikan floating bubble) */}
        {isPharmacy && (
          <button
            type="button"
            onClick={() => {
              setShowNotifications(false);
              setShowRoleMenu(false);
              setShowBusinessMenu(false);
              toggleAiChat();
            }}
            aria-label="Tanya Asisten Obat"
            aria-pressed={isAiOpen}
            className={`relative flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all shrink-0 ${
              isAiOpen
                ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
            }`}
            title="Tanya Asisten Obat (AI)"
          >
            <Bot className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline whitespace-nowrap">Tanya Asisten Obat</span>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isAiOpen ? "bg-white" : "bg-emerald-500 animate-pulse"
              }`}
            />
          </button>
        )}

        {/* Notifications Dropdown (Real PBF H-7 Due-Date Warnings — OWNER ONLY) */}
        <div className="relative">
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="relative p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            title={isOwner ? "Notifikasi Jatuh Tempo PBF" : "Notifikasi"}
          >
            <Bell className="h-5 w-5" />
            {isOwner && pbfDueAlerts.length > 0 && (
              <span className="absolute top-1 right-1 min-w-4 h-4 px-1 bg-rose-500 text-white rounded-full text-[9px] flex items-center justify-center font-bold animate-pulse">
                {pbfDueAlerts.length}
              </span>
            )}
          </button>

          {showNotifications && (
            <div className="fixed sm:absolute left-2 right-2 sm:left-auto sm:right-0 top-[4.25rem] sm:top-auto sm:mt-2 sm:w-96 bg-white rounded-xl shadow-xl border p-3 z-50 animate-in fade-in-50">
              <div className="flex justify-between items-center mb-2 pb-2 border-b">
                <span className="font-semibold text-xs text-slate-800">
                  Notifikasi {activeBusiness.name}
                </span>
                {isOwner && pbfDueAlerts.length > 0 ? (
                  <Badge variant="destructive" className="text-[10px]">
                    {pbfDueAlerts.length} Jatuh Tempo PBF
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[10px]">
                    Aman
                  </Badge>
                )}
              </div>
              <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
                {!isOwner ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    Tidak ada notifikasi baru.
                  </p>
                ) : pbfDueAlerts.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    Tidak ada tagihan PBF mendekati jatuh tempo (H-7).
                  </p>
                ) : (
                  pbfDueAlerts.map((alert) => {
                    const isOverdue = alert.urgency === "OVERDUE";
                    const isToday = alert.urgency === "TODAY";
                    const label = isOverdue
                      ? `Lewat ${Math.abs(alert.daysUntilDue || 0)} hari`
                      : isToday
                      ? "Jatuh Tempo Hari Ini!"
                      : `H-${alert.daysUntilDue} hari`;
                    const href = pathname?.startsWith("/b/")
                      ? `/b/${activeBusiness.slug}/inventory/pbf`
                      : "/inventory/pbf";
                    return (
                      <Link
                        key={alert.id}
                        href={href}
                        onClick={() => setShowNotifications(false)}
                        className={`block p-2.5 rounded-lg border transition-colors ${
                          isOverdue || isToday
                            ? "bg-rose-50 hover:bg-rose-100/80 border-rose-200"
                            : "bg-amber-50 hover:bg-amber-100/80 border-amber-200"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            className={`h-4 w-4 shrink-0 mt-0.5 ${
                              isOverdue || isToday ? "text-rose-600" : "text-amber-600"
                            }`}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-bold text-slate-900 truncate text-[11px]">
                                {alert.supplierName}
                              </p>
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                  isOverdue || isToday
                                    ? "bg-rose-600 text-white"
                                    : "bg-amber-500 text-white"
                                }`}
                              >
                                {label}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-600 mt-0.5">
                              Inv: <span className="font-mono">{alert.invoiceNumber}</span> &bull;{" "}
                              <strong className="text-slate-900">
                                {formatRupiah(alert.remainingAmount)}
                              </strong>
                            </p>
                          </div>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile & Role Switcher */}
        <div className="relative">
          <button
            onClick={() => setShowRoleMenu(!showRoleMenu)}
            className="flex items-center space-x-2 p-1.5 rounded-lg hover:bg-slate-100 transition-colors border border-transparent hover:border-slate-200"
          >
            <div
              className={`w-8 h-8 rounded-full text-white flex items-center justify-center font-bold text-xs shadow-xs ${
                isPharmacy ? "bg-emerald-600" : "bg-amber-600"
              }`}
            >
              {getInitials(user?.name)}
            </div>
            <div className="hidden md:block text-left">
              <span className="text-xs font-semibold text-slate-800 block leading-tight truncate max-w-[120px]">
                {user?.name || "Pegawai"}
              </span>
              <span className="text-[10px] text-slate-500 font-medium">
                {user?.role || activeBusiness.role}
              </span>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {showRoleMenu && (
            <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1rem)] bg-white rounded-xl shadow-xl border p-2 z-50 animate-in fade-in-50">
              <div className="px-3 py-2 border-b mb-1">
                <p className="text-xs font-bold text-slate-800 leading-tight">
                  {user?.name || "Pengguna Aktif"}
                </p>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {user?.email || "user@gigin.com"}
                </p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Badge variant="success" className="text-[9px] px-1.5 py-0 font-bold">
                    {user?.role || activeBusiness.role}
                  </Badge>
                  <span className="text-[10px] text-slate-400">Akun Aktif</span>
                </div>
              </div>

              {/* Portal Owner / Dev Console Link if OWNER or DEVELOPER */}
              {(user?.role === "OWNER" || user?.role === "DEVELOPER") && (
                <div className="py-1 border-b mb-1 space-y-0.5">
                  {user?.role === "DEVELOPER" && (
                    <Link
                      href="/dev"
                      onClick={() => setShowRoleMenu(false)}
                      className="w-full text-left px-3 py-1.5 text-xs rounded-lg flex items-center gap-2 text-cyan-700 hover:bg-cyan-50 font-bold transition-colors"
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      <span>Buka Developer Console</span>
                    </Link>
                  )}
                  <Link
                    href="/hub"
                    onClick={() => setShowRoleMenu(false)}
                    className="w-full text-left px-3 py-1.5 text-xs rounded-lg flex items-center gap-2 text-indigo-700 hover:bg-indigo-50 font-medium transition-colors"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span>Buka Portal Utama Owner</span>
                  </Link>
                </div>
              )}

              {/* Logout Button */}
              <button
                type="button"
                onClick={() => {
                  setShowRoleMenu(false);
                  logout();
                }}
                className="w-full text-left px-3 py-2 text-xs rounded-lg flex items-center gap-2 text-rose-600 hover:bg-rose-50 font-bold transition-colors"
              >
                <LogOut className="h-4 w-4" />
                <span>Keluar (Logout Sesi)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
    </>
  );
}
