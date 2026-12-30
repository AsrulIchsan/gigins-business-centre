/**
 * lib/version-sync.ts
 * Lightweight cross-component signal letting VersionWatcher know when POS
 * is actively handling a transaction (so auto-reload waits until completion).
 */

export const POS_BUSY_EVENT = "gbc:pos-busy";

let currentPosBusy = false;

export function setPosBusyState(busy: boolean) {
  currentPosBusy = busy;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(POS_BUSY_EVENT, { detail: { busy } }));
  }
}

export function getPosBusyState(): boolean {
  return currentPosBusy;
}
