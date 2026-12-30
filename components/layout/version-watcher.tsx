"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { RefreshCw } from "lucide-react";
import { POS_BUSY_EVENT, getPosBusyState } from "@/lib/version-sync";

const CHECK_INTERVAL_MS = 60 * 1000; // cek versi deploy tiap 60 detik
const AUTO_RELOAD_DELAY_MS = 2500; // beri jeda singkat 2.5 detik saat halaman bebas
const POST_TX_RELOAD_DELAY_MS = 800; // jeda setelah transaksi POS selesai
const CHUNK_RELOAD_KEY = "gbc_chunk_reloaded_at";
const CHUNK_RELOAD_COOLDOWN_MS = 30 * 1000;

function isChunkLoadErrorMessage(msg: string): boolean {
  const m = (msg || "").toLowerCase();
  return (
    m.includes("chunkloaderror") ||
    m.includes("loading chunk") ||
    m.includes("failed to fetch dynamically imported module") ||
    m.includes("importing a module script failed")
  );
}

/**
 * Memantau versi deployment Vercel melalui GET /api/version.
 * - Jika terdeteksi versi baru:
 *   - Bila POS sedang TIDAK melayani transaksi -> tampilkan notifikasi singkat & auto-refresh.
 *   - Bila POS sedang melayani transaksi (keranjang terisi / proses bayar / struk terbuka / edit invoice)
 *     -> tampilkan banner "Update tersedia" dan tunggu sampai transaksi selesai, baru auto-refresh.
 * - Menangkap ChunkLoadError akibat file JS lama pasca deploy dan melakukan reload 1x otomatis.
 */
export function VersionWatcher() {
  const initialVersionRef = useRef<string | null>(null);
  const initialForceNonceRef = useRef<string | null>(null);
  const hasReloadedRef = useRef(false);
  const reloadTimerRef = useRef<number | null>(null);

  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isForcedReload, setIsForcedReload] = useState(false);
  const [posBusy, setPosBusy] = useState(false);

  const triggerReload = useCallback(() => {
    if (hasReloadedRef.current) return;
    hasReloadedRef.current = true;
    if (reloadTimerRef.current) {
      window.clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = null;
    }
    window.location.reload();
  }, []);

  // Track POS busy signal
  useEffect(() => {
    setPosBusy(getPosBusyState());
    const handler = (e: Event) => {
      const busy = Boolean((e as CustomEvent<{ busy?: boolean }>).detail?.busy);
      setPosBusy(busy);
    };
    window.addEventListener(POS_BUSY_EVENT, handler);
    return () => window.removeEventListener(POS_BUSY_EVENT, handler);
  }, []);

  // Poll /api/version
  useEffect(() => {
    let active = true;

    const checkVersion = async () => {
      try {
        const res = await fetch(`/api/version?_t=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const serverVersion = typeof data?.version === "string" ? data.version.trim() : "";
        const serverForceNonce =
          typeof data?.forceReloadNonce === "string" ? data.forceReloadNonce : "0";
        if (!active || !serverVersion) return;

        if (!initialVersionRef.current) {
          initialVersionRef.current = serverVersion;
          initialForceNonceRef.current = serverForceNonce;
          return;
        }

        // Manual OWNER force-refresh command: reload immediately even if POS has items
        if (
          initialForceNonceRef.current !== null &&
          serverForceNonce !== initialForceNonceRef.current
        ) {
          setIsForcedReload(true);
          setUpdateAvailable(true);
          triggerReload();
          return;
        }

        if (serverVersion !== initialVersionRef.current) {
          setUpdateAvailable(true);
        }
      } catch {
        // Abaikan gangguan jaringan sementara
      }
    };

    checkVersion();
    const intervalId = window.setInterval(checkVersion, CHECK_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") checkVersion();
    };
    const onOnline = () => checkVersion();

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [triggerReload]);

  // Auto-reload when updateAvailable && NOT busy in POS
  useEffect(() => {
    if (!updateAvailable) return;
    if (posBusy) {
      // Cancel any pending reload timer while cashier is still handling a transaction
      if (reloadTimerRef.current) {
        window.clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
      return;
    }

    // If cashier just finished transaction (or non-POS page), reload smoothly
    const delay =
      typeof window !== "undefined" && window.location.pathname.endsWith("/pos")
        ? POST_TX_RELOAD_DELAY_MS
        : AUTO_RELOAD_DELAY_MS;

    reloadTimerRef.current = window.setTimeout(() => {
      triggerReload();
    }, delay);

    return () => {
      if (reloadTimerRef.current) {
        window.clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
    };
  }, [updateAvailable, posBusy, triggerReload]);

  // Safety net: recover once from ChunkLoadError after a new deployment
  useEffect(() => {
    const recoverChunkError = (msg: string) => {
      if (!isChunkLoadErrorMessage(msg)) return;
      try {
        const lastRaw = window.sessionStorage.getItem(CHUNK_RELOAD_KEY);
        const lastTs = lastRaw ? Number(lastRaw) : 0;
        if (lastTs && Date.now() - lastTs < CHUNK_RELOAD_COOLDOWN_MS) return;
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
      } catch {
        // Proceed with reload even if sessionStorage is unavailable
      }
      triggerReload();
    };

    const onError = (e: ErrorEvent) => {
      recoverChunkError(e.message || e.error?.message || "");
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const reason = e.reason;
      const msg =
        typeof reason === "string"
          ? reason
          : reason?.message || reason?.name || "";
      recoverChunkError(msg);
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [triggerReload]);

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] max-w-md w-[calc(100%-1.5rem)] bg-slate-900 text-white border border-emerald-400/50 rounded-xl shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs animate-in fade-in slide-in-from-top-2"
    >
      <div className="flex items-center gap-2 min-w-0">
        <RefreshCw className="h-4 w-4 text-emerald-400 animate-spin shrink-0" />
        <span className="leading-snug">
          {isForcedReload ? (
            <>
              <strong className="text-emerald-300">Perintah refresh server.</strong>{" "}
              Memuat ulang sesi...
            </>
          ) : posBusy ? (
            <>
              <strong className="text-emerald-300">Versi baru tersedia.</strong>{" "}
              Otomatis refresh setelah transaksi selesai.
            </>
          ) : (
            <>
              <strong className="text-emerald-300">Versi baru terdeteksi.</strong>{" "}
              Memperbarui halaman otomatis...
            </>
          )}
        </span>
      </div>
      <button
        type="button"
        onClick={triggerReload}
        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shrink-0 transition-colors"
      >
        Refresh
      </button>
    </div>
  );
}
