import { useEffect } from "react";

// A sound file rather than generated tones like the +/- clicks, because
// iPhones mute generated tones when the silent switch is on.
let horn: HTMLAudioElement | null = null;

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
  // Refused if nobody has touched this page yet.
  el.play().catch(() => {});
  navigator.vibrate?.([150, 60, 500]);
}

// Browsers only let a page make noise by itself after a touch has played
// that same sound once, so play it silently on the first tap.
export function useHornReady() {
  useEffect(() => {
    function unlock() {
      const el = getHorn();
      if (!el.paused) return stop();
      el.muted = true;
      el.play().then(
        () => {
          stop();
          // Unless a real honk started in the meantime.
          if (!el.muted) return;
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        },
        () => {}
      );
    }
    function stop() {
      window.removeEventListener("touchend", unlock);
      window.removeEventListener("click", unlock);
    }
    window.addEventListener("touchend", unlock);
    window.addEventListener("click", unlock);
    return stop;
  }, []);
}
