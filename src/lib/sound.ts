import { useEffect } from "react";

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) audioCtx = new AudioContextClass();
  // iPhones also have an "interrupted" state, after a call or a locked screen.
  if (audioCtx.state !== "running") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function playTone(frequency: number, durationMs: number) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;

  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0.15, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);

  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(now);
  oscillator.stop(now + durationMs / 1000);
}

export function playIncrementSound() {
  playTone(880, 80);
}

export function playDecrementSound() {
  playTone(440, 80);
}

// Your turn. Sounds without a tap behind it, so it needs useSoundReady.
export function playTurnSound() {
  const ctx = getAudioContext();
  // Still blocked: a beep queued now would go off at some later tap.
  if (ctx?.state !== "running") return;
  playTone(1175, 120);
}

// Browsers keep a page silent until it's touched, and can silence it again
// later, so every tap makes sure sound is on.
export function useSoundReady() {
  useEffect(() => {
    const wake = () => void getAudioContext();
    window.addEventListener("touchend", wake);
    window.addEventListener("click", wake);
    return () => {
      window.removeEventListener("touchend", wake);
      window.removeEventListener("click", wake);
    };
  }, []);
}
