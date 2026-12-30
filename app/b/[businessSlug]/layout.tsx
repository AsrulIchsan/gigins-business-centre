/**
 * /b/[businessSlug]/layout.tsx
 * Shared layout untuk semua halaman operasional per bisnis.
 * Validasi akses real session dan inject sinkronisasi active business store.
 */

import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getSession, canAccessBusiness, isOwnerOrDevRole, isDeveloperRole } from "@/lib/auth";
import { getSubscriptionAccessStatus } from "@/lib/subscription";
import { BusinessStoreSync } from "@/components/layout/business-store-sync";

export const dynamic = "force-dynamic";

interface BusinessLayoutProps {
  children: React.ReactNode;
  params: { businessSlug: string };
}

export default async function BusinessLayout({ children, params }: BusinessLayoutProps) {
  const { businessSlug } = params;
  const session = await getSession();

  if (!session) {
    redirect("/api/auth/logout");
  }

  // Cek apakah user punya akses ke bisnis ini
  if (!canAccessBusiness(session, businessSlug)) {
    if (isOwnerOrDevRole(session.user.platformRole)) {
      redirect(isDeveloperRole(session.user.platformRole) ? "/dev" : "/hub");
    }
    const first = session.businessAccesses[0];
    if (first) {
      redirect(first.role === "KASIR" ? `/b/${first.businessSlug}/pos` : `/b/${first.businessSlug}/dashboard`);
    }
    redirect("/api/auth/logout");
  }

  // Subscription token gate (DEVELOPER is always exempt; 1-day grace period keeps access open with reminder)
  if (!isDeveloperRole(session.user.platformRole)) {
    const sub = await getSubscriptionAccessStatus();
    if (sub.isLocked) {
      if (session.user.platformRole === "OWNER") {
        redirect("/hub/subscription?expired=1");
      }
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-amber-200 shadow-lg p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-lg font-black text-slate-900">
                Akses Bisnis Sementara Ditangguhkan
              </h1>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                Masa aktif token akses sistem telah berakhir. Silakan hubungi <strong>Owner</strong> untuk melakukan perpanjangan langganan agar operasional dapat berjalan kembali.
              </p>
            </div>
            <Link
              href="/api/auth/logout"
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
            >
              Keluar / Ganti Akun
            </Link>
          </div>
        </div>
      );
    }
  }

  return (
    <>
      <BusinessStoreSync businessSlug={businessSlug} />
      {children}
    </>
  );
}

export async function generateMetadata({ params }: { params: { businessSlug: string } }) {
  const slugToName: Record<string, string> = {
    "apotik-tamansari": "Apotik Tamansari",
    "toko-mainan-pasar-lelea": "Toko Mainan Pasar Lelea",
    "toko-plastik": "Toko Plastik",
  };
  const name = slugToName[params.businessSlug] ?? "Gigin's Business Centre";
  return { title: `${name} — Gigin's Business Centre` };
}
