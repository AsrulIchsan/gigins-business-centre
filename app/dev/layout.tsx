/**
 * /dev/layout.tsx
 * Server-side guard: strictly DEVELOPER role ONLY.
 * OWNER, MANAGER, KASIR, and unauthenticated visitors cannot access /dev.
 */

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { IdleAutoRefresh } from "@/components/layout/idle-auto-refresh";
import { VersionWatcher } from "@/components/layout/version-watcher";

export const dynamic = "force-dynamic";

export default async function DevLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();

  if (!session) {
    redirect("/login-dev");
  }

  if (session.user.platformRole !== "DEVELOPER") {
    if (session.user.platformRole === "OWNER") {
      redirect("/hub");
    }
    redirect("/login-dev");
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
  title: "Developer Console — Gigin's Business Centre",
  description: "Kontrol token akses langganan, QRIS pembayaran, dan akses sistem lintas bisnis",
};
