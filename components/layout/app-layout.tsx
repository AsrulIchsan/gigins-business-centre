"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { BottomNav } from "./bottom-nav";
import { IdleAutoRefresh } from "./idle-auto-refresh";
import { VersionWatcher } from "./version-watcher";
import AiPharmacistWidget from "@/components/ai-pharmacist/ai-pharmacist-widget";

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  const pathname = usePathname();
  const isPosPage = pathname === "/pos" || pathname.endsWith("/pos");

  // Pada halaman login, login-dev, dev console, portal hub, webstore publik, atau chat asisten obat publik, tampilkan tanpa Sidebar dan Header bawaan ERP staf
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/dev") ||
    pathname.startsWith("/hub") ||
    pathname.startsWith("/store") ||
    pathname.startsWith("/webstore") ||
    pathname.endsWith("/tanya-asisten-ai")
  ) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-[100dvh] flex bg-slate-50 text-slate-800">
      {/* Desktop Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-[100dvh] pb-20 lg:pb-0 lg:h-[100dvh] lg:overflow-hidden">
        <Header />
        <main
          className={cn(
            "flex-1 min-w-0",
            isPosPage
              ? "p-2 sm:p-2.5 lg:p-3 flex flex-col lg:overflow-hidden lg:h-full"
              : "p-3 sm:p-4 lg:p-6 overflow-y-auto"
          )}
        >
          {children}
        </main>
        {/* Mobile Bottom Navigation Bar */}
        <BottomNav />
      </div>
      {/* Panel Chat Asisten Apoteker AI (dibuka dari menu header samping notifikasi) */}
      <AiPharmacistWidget />
      {/* Auto-refresh otomatis jika sesi standby/idle selama 30 menit */}
      <IdleAutoRefresh timeoutMinutes={30} />
      {/* Deteksi deploy baru otomatis (tunggu transaksi POS selesai bila keranjang terisi) */}
      <VersionWatcher />
    </div>
  );
}
