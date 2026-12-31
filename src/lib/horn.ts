import { useEffect } from "react";

// A sound file rather than generated tones like the +/- clicks, because
// iPhones mute generated tones when the silent switch is on.
let horn: HTMLAudioElement | null = null;
// Whether this page is allowed to sound the horn by itself.
let unlocked = false;

function getHorn(): HTMLAudioElement {
  if (!horn) {
    horn = new Audio("/horn.mp3");
    horn.preload = "auto";
  }
  return horn;
}

export function playHorn() {
  const el = getHorn();
  el.muted = false;
  el.currentTime = 0;
  // Refused if nobody has tapped this page yet. The next tap tries again.
  el.play().catch(() => {
    unlocked = false;
  });
  navigator.vibrate?.([150, 60, 500]);
}

// Browsers only let a page make noise by itself after a tap has played
// that same sound once, so play it silently on the first tap.
export function useHornReady() {
  useEffect(() => {
    function unlock() {
      const el = getHorn();
      if (unlocked || !el.paused) return;
      el.muted = true;
      el.play().then(
        () => {
          unlocked = true;
          // Unless a real honk started in the meantime.
          if (!el.muted) return;
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        },
        () => {}
      );
    }
    // Only clicks. A touch that scrolls also ends in "touchend", and iPhones
    // let the silent play through then without unlocking anything.
    window.addEventListener("click", unlock, { capture: true });
    return () => window.removeEventListener("click", unlock, { capture: true });
  }, []);
}
