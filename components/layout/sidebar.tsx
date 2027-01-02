"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Pill,
  ShoppingBag,
  ShoppingCart,
  Users,
  BarChart3,
  BookOpenCheck,
  Smartphone,
  RotateCcw,
  Boxes,
  Truck,
  ClipboardList,
  MessageSquare,
  Globe,
  Settings,
  Store,
  Tag,
  PackageCheck,
  ScanBarcode,
  Building2,
  ShieldCheck,
  History,
  Clock,
  LogOut,
  User,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { useBusinessStore } from "@/lib/business-store";
import { APOTEK_TAMANSARI_LOGO } from "@/lib/brand-logo";
import { useAuth } from "@/lib/use-auth";
import { useSidebarStore } from "@/lib/sidebar-store";

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  isMobileSpecial?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

export function Sidebar() {
  const pathname = usePathname();
  const { activeBusiness, platformName } = useBusinessStore();
  const { user, logout } = useAuth();
  const { isOpen, close } = useSidebarStore();
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const isPlastic = activeBusiness.type === "RETAIL_PLASTIC";
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";

  // Dynamic Navigation Sections based on Business Type
  const navigationSections: NavSection[] = isPharmacy
    ? [
        {
          title: "OPERASIONAL UTAMA",
          items: [
            { title: "Dashboard Overview", href: "/", icon: LayoutDashboard },
            { title: "Kasir POS", href: "/pos", icon: ShoppingCart },
            { title: "Riwayat Pesanan & Transaksi", href: "/online-orders", icon: Clock },
          ],
        },
        {
          title: isOwner ? "MASTER DATA DAN PBF" : "MASTER DATA",
          items: [
            { title: "Master Data", href: "/master/obat", icon: Pill },
            ...(isOwner
              ? [{ title: "PBF & Tagihan", href: "/inventory/pbf", icon: Truck }]
              : []),
            ...(isOwner || user?.role === "KASIR"
              ? [{ title: "Pesanan (SP PBF)", href: "/inventory/pesanan", icon: ClipboardList }]
              : []),
          ],
        },
        {
          title: "CRM & INTEGRASI ONLINE",
          items: [
            { title: "Member & Promo", href: "/crm/member", icon: Users },
            { title: "WhatsApp Marketing", href: "/crm/whatsapp", icon: MessageSquare, badge: "WA" },
            { title: "Webstore Publik (store.)", href: "/store", icon: Store, badge: "Online" },
          ],
        },
        {
          title: "LAPORAN & AKUNTANSI",
          items: [
            { title: "Laporan & Akuntansi", href: "/laporan", icon: BarChart3 },
          ],
        },
        {
          title: "PORTAL & KEAMANAN (OWNER)",
          items: [
            { title: "Pengaturan Webstore", href: "/settings/webstore", icon: Settings, badge: "Owner" },
            { title: "Portal Utama Gigin's Hub", href: "/hub", icon: Building2, badge: "Hub" },
            { title: "Role & Access Control", href: "/hub/access-control", icon: ShieldCheck, badge: "RBAC" },
            { title: "Login & Audit Logs", href: isOwner ? "/hub/audit-logs" : `/b/${activeBusiness.slug}/admin/audit-log`, icon: History, badge: "Log" },
          ],
        },
      ]
    : [
        {
          title: isPlastic ? "OPERASIONAL TOKO PLASTIK" : "OPERASIONAL HAPPY KIDS",
          items: [
            { title: "Dashboard Overview", href: "/", icon: LayoutDashboard },
            { title: isPlastic ? "Kasir POS Plastik" : "Kasir POS Happy Kids", href: "/pos", icon: ShoppingCart },
            { title: "Riwayat Pesanan & Transaksi", href: "/online-orders", icon: Clock },
          ],
        },
        {
          title: isOwner ? "MASTER DATA DAN PBF" : "MASTER DATA",
          items: [
            { title: "Master Data", href: "/master/obat", icon: Tag },
            ...(isOwner
              ? [
                  { title: "PBF / Supplier & Tagihan", href: "/inventory/pbf", icon: Truck },
                  { title: "Pesanan (SP Supplier)", href: "/inventory/pesanan", icon: ClipboardList },
                ]
              : []),
          ],
        },
        {
          title: "CRM & PELANGGAN TOKO",
          items: [
            { title: "Member & Diskon Pelanggan", href: "/crm/member", icon: Users },
            { title: isPlastic ? "WhatsApp Promo Plastik" : "WhatsApp Promo Happy Kids", href: "/crm/whatsapp", icon: MessageSquare, badge: "WA" },
          ],
        },
        {
          title: "LAPORAN & AKUNTANSI",
          items: [
            { title: "Laporan & Akuntansi", href: "/laporan", icon: BarChart3 },
          ],
        },
        {
          title: "PORTAL & KEAMANAN (OWNER)",
          items: [
            { title: "Pengaturan Webstore", href: "/settings/webstore", icon: Settings, badge: "Owner" },
            { title: "Portal Utama Gigin's Hub", href: "/hub", icon: Building2, badge: "Hub" },
            { title: "Role & Access Control", href: "/hub/access-control", icon: ShieldCheck, badge: "RBAC" },
            { title: "Login & Audit Logs", href: isOwner ? "/hub/audit-logs" : `/b/${activeBusiness.slug}/admin/audit-log`, icon: History, badge: "Log" },
          ],
        },
      ];

  return (
    <>
      {/* Backdrop overlay saat sidebar terbuka */}
      {isOpen && (
        <div
          onClick={close}
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-2xs z-40 transition-opacity duration-300 animate-in fade-in"
          aria-hidden="true"
        />
      )}

      {/* Drawer Sidebar (Default Tertutup, Slide-in saat Strip Tiga Diklik) */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] flex-col border-r bg-white text-slate-700 shadow-2xl transition-transform duration-300 ease-in-out flex",
          isOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Dynamic Brand Header dengan Tombol Tutup (Strip Tiga / X) */}
        <div
          className={`h-16 flex items-center justify-between px-4 border-b text-white transition-colors duration-300 ${
            isPharmacy ? "bg-emerald-700" : "bg-gradient-to-r from-amber-600 to-orange-600"
          }`}
        >
          <div className="flex items-center space-x-3 truncate">
            <div
              className={
                isPharmacy
                  ? "w-10 h-10 rounded-full bg-white p-0.5 shrink-0 shadow-sm ring-2 ring-white/30"
                  : "bg-white/15 p-2 rounded-xl border border-white/20 shrink-0 shadow-xs"
              }
            >
              {isPharmacy ? (
                <img
                  src={APOTEK_TAMANSARI_LOGO}
                  alt={activeBusiness.name}
                  className="w-full h-full object-contain rounded-full"
                />
              ) : (
                <Store className="h-5 w-5 text-amber-100" />
              )}
            </div>
            <div className="truncate">
              <h1 className="font-extrabold text-sm tracking-tight leading-tight text-white truncate">
                {activeBusiness.name}
              </h1>
              <p className="text-[10px] text-white/80 mt-0.5 truncate flex items-center gap-1 font-medium">
                <span>{platformName}</span>
              </p>
            </div>
          </div>

          {/* Tombol Tutup Sidebar */}
          <button
            type="button"
            onClick={close}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors shrink-0 ml-2"
            title="Tutup Menu Sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Nav List */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
          {navigationSections
            .filter((section) => {
              // Sembunyikan bagian portal owner dan laporan & akuntansi jika bukan akun OWNER
              if (
                (section.title.includes("PORTAL & KEAMANAN") ||
                  section.title.includes("LAPORAN & AKUNTANSI")) &&
                user?.role !== "OWNER" && user?.role !== "DEVELOPER"
              ) {
                return false;
              }
              return true;
            })
            .map((section, idx) => (
            <div key={idx} className="space-y-1">
              <h4 className="px-3 text-[10px] font-bold text-slate-400 tracking-wider uppercase mb-1">
                {section.title}
              </h4>
              {section.items.map((item) => {
                const isDynamicRoute = pathname?.startsWith("/b/");
                const currentSlug = activeBusiness.slug;
                const targetHref =
                  item.href.startsWith("/hub") ||
                  item.href.startsWith("/login") ||
                  item.href.startsWith("/store")
                    ? item.href
                    : isDynamicRoute
                      ? item.href === "/"
                        ? `/b/${currentSlug}/dashboard`
                        : `/b/${currentSlug}${item.href}`
                      : item.href;
                const targetPathOnly = targetHref.split("?")[0];
                const cleanPath = pathname?.replace(new RegExp(`^/b/${currentSlug}`), "") || pathname;
                const isExact = !item.href.includes("?") && (
                  isDynamicRoute ? pathname === targetPathOnly : pathname === item.href
                );
                const isSectionActive =
                  (item.href === "/laporan" && (cleanPath?.startsWith("/laporan") || cleanPath?.startsWith("/akuntansi"))) ||
                  (item.href === "/inventory/pbf" && cleanPath?.startsWith("/inventory/pbf")) ||
                  (item.href === "/inventory/pesanan" && cleanPath?.startsWith("/inventory/pesanan")) ||
                  (item.href === "/master/obat" &&
                    (cleanPath?.startsWith("/master/") ||
                      (cleanPath?.startsWith("/inventory/") &&
                        !cleanPath?.startsWith("/inventory/pbf") &&
                        !cleanPath?.startsWith("/inventory/pesanan"))));
                const isActive = isExact || isSectionActive;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={targetHref}
                    onClick={() => close()}
                    className={cn(
                      "flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-all group",
                      isActive
                        ? isPharmacy
                          ? "bg-emerald-50 text-emerald-900 font-bold shadow-xs border border-emerald-100"
                          : "bg-amber-50 text-amber-900 font-bold shadow-xs border border-amber-100"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    )}
                  >
                  <div className="flex items-center space-x-3 truncate">
                    <Icon
                      className={cn(
                        "h-4 w-4 transition-colors shrink-0",
                        isActive
                          ? isPharmacy
                            ? "text-emerald-700"
                            : "text-amber-700"
                          : "text-slate-400 group-hover:text-slate-600"
                      )}
                    />
                    <span className="truncate">{item.title}</span>
                  </div>
                  {item.badge && (
                    <Badge
                      variant={item.isMobileSpecial ? "cyan" : "secondary"}
                      className="text-[9px] px-1.5 py-0 h-4 font-normal shrink-0"
                    >
                      {item.badge}
                    </Badge>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>

      {/* Logged-in User Profile & Working Logout Footer */}
      <div className="p-3 border-t bg-slate-50 text-[11px] text-slate-600 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 truncate">
            <div className="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
              {user?.name ? user.name.slice(0, 2).toUpperCase() : "U"}
            </div>
            <div className="truncate text-left">
              <p className="font-bold text-slate-800 text-xs truncate leading-tight">
                {user?.name || "Staff Aktif"}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span
                  className={`text-[9px] px-1.5 py-0 rounded font-bold uppercase ${
                    user?.role === "OWNER" || user?.role === "DEVELOPER"
                      ? "bg-purple-100 text-purple-800"
                      : isPharmacy
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {user?.role || activeBusiness.role}
                </span>
                <span className="text-[10px] text-slate-400 truncate">
                  {user?.email || "Online"}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
            title="Keluar / Logout Sesi"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
    </>
  );
}
