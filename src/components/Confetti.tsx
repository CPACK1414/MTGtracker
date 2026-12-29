"use client";

import { useState } from "react";

const CONFETTI_COLORS = ["#34d399", "#fbbf24", "#60a5fa", "#f472b6", "#a78bfa", "#f87171"];
const CONFETTI_COUNT = 60;

// Endless falling confetti, filling its positioned parent. `scale` sizes
// the pieces up for a screen viewed from across the room.
export default function Confetti({ scale = 1 }: { scale?: number }) {
  const [pieces] = useState(() =>
    Array.from({ length: CONFETTI_COUNT }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      delay: Math.random() * 0.4,
      duration: 1.6 + Math.random() * 0.9,
      width: (6 + Math.random() * 6) * scale,
      rotate: Math.random() * 360,
    }))
  );

  return (
    <>
      {pieces.map((p) => (
        <span
          key={p.id}
          className="absolute top-0 rounded-sm"
          style={{
            left: `${p.left}%`,
            width: p.width,
            height: p.width * 1.6,
            backgroundColor: p.color,
            animation: `confetti-fall ${p.duration}s ease-in ${p.delay}s infinite`,
            transform: `rotate(${p.rotate}deg)`,
          }}
        />
      ))}
    </>
  );
}
