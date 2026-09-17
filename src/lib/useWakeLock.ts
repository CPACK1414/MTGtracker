import { useEffect } from "react";

// Safari's Wake Lock API has a real, documented limitation: once the lock
// is released (backgrounding, a notification banner, Control Center —
// anything, even briefly), Safari refuses to silently reacquire it from a
// non-gesture context like a visibilitychange handler. It needs a fresh,
// genuine user gesture. A Commander game already produces a steady stream
// of those (life taps, phase passes), so instead of fighting that
// restriction we lean on it: any tap while the lock should be held is an
// opportunity to notice it's missing and re-request it right there.
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    async function acquire() {
      if (sentinel) return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (cancelled) {
          lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        lock.addEventListener("release", () => {
          if (sentinel === lock) sentinel = null;
        });
      } catch {
        // Can fail for reasons outside our control (low battery, tab not
        // visible yet) — the next tap or visibility change tries again.
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") acquire();
    }

    acquire();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    // Passive, capture-phase so this never interferes with the actual tap
    // handling underneath it — it only ever reads whether we still hold
    // the lock and re-requests if not.
    document.addEventListener("pointerdown", acquire, { capture: true, passive: true });

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("pointerdown", acquire, { capture: true });
      sentinel?.release().catch(() => {});
    };
  }, [active]);
}
