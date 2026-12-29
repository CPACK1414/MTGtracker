import { useEffect, useState } from "react";

// Safari's Wake Lock API has a real, documented limitation: once the lock
// is released (backgrounding, a notification banner, Control Center —
// anything, even briefly), Safari refuses to silently reacquire it from a
// non-gesture context like a visibilitychange handler. It needs a fresh,
// genuine user gesture. A Commander game already produces a steady stream
// of those (life taps, phase passes), so instead of fighting that
// restriction we lean on it: any tap while the lock should be held is an
// opportunity to notice it's missing and re-request it right there.
// Returns whether the lock is currently held.
export function useWakeLock(active: boolean): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    let pending = false;

    async function acquire() {
      if (sentinel || pending) return;
      pending = true;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (cancelled) {
          lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        setHeld(true);
        lock.addEventListener("release", () => {
          if (sentinel !== lock) return;
          sentinel = null;
          if (!cancelled) setHeld(false);
        });
      } catch {
        // Can fail for reasons outside our control (low battery, tab not
        // visible yet) — the next tap or visibility change tries again.
      } finally {
        pending = false;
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
    // A touch only counts as a user gesture once the finger lifts, so
    // pointerdown alone isn't enough for a page's very first tap.
    const TAP_EVENTS = ["pointerdown", "pointerup", "click"] as const;
    for (const type of TAP_EVENTS) {
      document.addEventListener(type, acquire, { capture: true, passive: true });
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      for (const type of TAP_EVENTS) {
        document.removeEventListener(type, acquire, { capture: true });
      }
      sentinel?.release().catch(() => {});
    };
  }, [active]);

  return active && held;
}
