"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Boxes, ClipboardList, ShoppingBag, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBusinessStore } from "@/lib/business-store";
import { useAuth } from "@/lib/use-auth";

export function InventoryNavTabs() {
  const pathname = usePathname();
  const { activeBusiness } = useBusinessStore();
  const { user } = useAuth();
  const isOwner = user?.role === "OWNER" || user?.role === "DEVELOPER";
  const isPharmacy = activeBusiness.type === "PHARMACY";
  const isPharmacyKasir = isPharmacy && user?.role === "KASIR";
  const isDynamic = pathname?.startsWith("/b/");
  const currentSlug = activeBusiness.slug;

  if (!isOwner && !isPharmacyKasir) {
    return null;
  }

  const tabs = [
    {
      title: "Master Data (Harga, HPP & Stok)",
      href: "/master/obat",
      icon: Boxes,
    },
    ...(isOwner
      ? [
          {
            title: isPharmacy ? "PBF & Tagihan" : "PBF / Supplier & Tagihan",
            href: "/inventory/pbf",
            icon: Truck,
          },
        ]
      : []),
    {
      title: isPharmacy ? "Pesanan (SP PBF)" : "Pesanan (SP Supplier)",
      href: "/inventory/pesanan",
      icon: ClipboardList,
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2 p-1.5 bg-slate-100/90 rounded-xl border border-slate-200">
      {tabs.map((tab) => {
        const targetHref = isDynamic
          ? `/b/${currentSlug}${tab.href}`
          : tab.href;
        const isActive = pathname === targetHref || pathname?.endsWith(tab.href);
        const Icon = tab.icon;

        return (
          <Link
            key={tab.href}
            href={targetHref}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all shadow-2xs",
              isActive
                ? isPharmacy
                  ? "bg-white text-emerald-800 shadow-xs border border-emerald-200 font-bold"
                  : "bg-white text-amber-800 shadow-xs border border-amber-200 font-bold"
                : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
            )}
          >
            <Icon
              className={cn(
                "h-4 w-4",
                isActive
                  ? isPharmacy
                    ? "text-emerald-600"
                    : "text-amber-600"
                  : "text-slate-400"
              )}
            />
            <span>{tab.title}</span>
          </Link>
        );
      })}
    </div>
  );
}
