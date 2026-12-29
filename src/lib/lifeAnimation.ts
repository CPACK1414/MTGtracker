import { useEffect, useRef, useState } from "react";

const LIFE_DELTA_DISPLAY_MS = 5000;

// Running total of recent life changes, cleared once things settle.
export function useLifeDelta(life: number) {
  const [delta, setDelta] = useState(0);
  const prevLifeRef = useRef(life);
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const diff = life - prevLifeRef.current;
    prevLifeRef.current = life;
    if (diff === 0) return;

    setDelta((prev) => prev + diff);
    if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    hideTimeoutRef.current = setTimeout(() => {
      setDelta(0);
      hideTimeoutRef.current = null;
    }, LIFE_DELTA_DISPLAY_MS);
  }, [life]);

  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    };
  }, []);

  return delta;
}

export const LIFE_TICK_DURATION_MS = 260;

// Animates the displayed life total through the intermediate values on a
// change instead of snapping straight to the new number — an odometer-style
// roll, eased so it settles quickly even on a big swing.
export function useAnimatedNumber(target: number, durationMs: number) {
  const [display, setDisplay] = useState(target);
  const displayRef = useRef(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (displayRef.current === target) return;
    const from = displayRef.current;
    const start = performance.now();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    function tick(now: number) {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + (target - from) * eased);
      displayRef.current = value;
      setDisplay(value);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      }
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [target, durationMs]);

  return display;
}
