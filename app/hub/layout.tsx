/**
 * /hub/layout.tsx
 * Layout Portal Utama Owner Gigin's Business Centre.
 * Memastikan proteksi ganda sisi server: hanya akun dengan role OWNER yang dapat mengakses /hub.
 */

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { IdleAutoRefresh } from "@/components/layout/idle-auto-refresh";
import { VersionWatcher } from "@/components/layout/version-watcher";

export const dynamic = "force-dynamic";

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();

  if (!session) {
    redirect("/api/auth/logout");
  }

  if (session.user.platformRole !== "OWNER" && session.user.platformRole !== "DEVELOPER") {
    const first = session.businessAccesses[0];
    if (first) {
      redirect(first.role === "KASIR" ? `/b/${first.businessSlug}/pos` : `/b/${first.businessSlug}/dashboard`);
    }
    redirect("/api/auth/logout");
  }

  return (
    <>
      <IdleAutoRefresh timeoutMinutes={30} />
      <VersionWatcher />
      {children}
    </>
  );
}

export const metadata = {
  title: "Owner Portal — Gigin's Business Centre",
  description: "Platform Manajemen Multi-Bisnis Terpadu: Apotik Tamansari & Toko Mainan Pasar Lelea",
};
