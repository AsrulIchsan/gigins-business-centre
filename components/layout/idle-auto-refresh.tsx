"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit
const CHECK_INTERVAL_MS = 30 * 1000; // cek tiap 30 detik
const STORAGE_WRITE_THROTTLE_MS = 5 * 1000; // hemat write localStorage
const LAST_ACTIVITY_KEY = "gbc_last_activity_ts";

interface IdleAutoRefreshProps {
  /** Durasi idle/standby sebelum halaman di-refresh otomatis (default: 30 menit). */
  timeoutMinutes?: number;
}

function isPublicPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith("/login") ||
    pathname.startsWith("/store") ||
    pathname.startsWith("/webstore") ||
    pathname.endsWith("/tanya-asisten-ai")
  );
}

function readStoredActivity(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVITY_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeStoredActivity(ts: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAST_ACTIVITY_KEY, String(ts));
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

/**
 * Memantau pergerakan pengguna (mouse, klik, ketik, sentuh, scroll).
 * Jika sesi tidak ada aktivitas (standby/idle) selama `timeoutMinutes` (default 30 menit),
 * halaman akan otomatis di-refresh (`window.location.reload()`).
 * Juga langsung mengecek saat tab kembali aktif setelah laptop/HP sleep.
 */
export function IdleAutoRefresh({ timeoutMinutes = 30 }: IdleAutoRefreshProps) {
  const pathname = usePathname();
  const timeoutMs =
    timeoutMinutes > 0 ? timeoutMinutes * 60 * 1000 : DEFAULT_IDLE_TIMEOUT_MS;
  const lastActivityRef = useRef<number>(Date.now());
  const lastStorageWriteRef = useRef<number>(0);
  const hasReloadedRef = useRef<boolean>(false);

  useEffect(() => {
    if (isPublicPath(pathname)) return;

    const now = Date.now();
    lastActivityRef.current = now;
    lastStorageWriteRef.current = now;
    writeStoredActivity(now);

    const markActive = () => {
      const ts = Date.now();
      lastActivityRef.current = ts;
      if (ts - lastStorageWriteRef.current >= STORAGE_WRITE_THROTTLE_MS) {
        lastStorageWriteRef.current = ts;
        writeStoredActivity(ts);
      }
    };

    const checkIdle = () => {
      if (hasReloadedRef.current) return;
      const latestActivity = Math.max(
        lastActivityRef.current,
        readStoredActivity()
      );
      if (Date.now() - latestActivity >= timeoutMs) {
        hasReloadedRef.current = true;
        // Reset timestamp sebelum reload agar tidak pernah loop
        writeStoredActivity(Date.now());
        window.location.reload();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkIdle();
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY && e.newValue) {
        const synced = Number(e.newValue);
        if (Number.isFinite(synced) && synced > lastActivityRef.current) {
          lastActivityRef.current = synced;
        }
      }
    };

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "touchstart",
      "scroll",
      "click",
    ];

    events.forEach((evt) =>
      window.addEventListener(evt, markActive, { passive: true })
    );
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("storage", handleStorage);
    const intervalId = window.setInterval(checkIdle, CHECK_INTERVAL_MS);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActive));
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("storage", handleStorage);
      window.clearInterval(intervalId);
    };
  }, [pathname, timeoutMs]);

  return null;
}
