"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import DamageGrid from "@/components/DamageGrid";
import type { OpponentDamage } from "@/components/PlayerCard";
import { useCardSize } from "@/lib/cardSize";
import { LIFE_TICK_DURATION_MS, useAnimatedNumber, useLifeDelta } from "@/lib/lifeAnimation";
import type { Player } from "@/lib/types";

const CONTROLS_OPEN_MS = 8000;

// A seat whose player is using their phone: just the score, as big as it
// fits. Tapping it brings up the usual buttons for a few seconds.
export default function BoardCard({
  player,
  connected,
  isCurrentTurn,
  opponents,
  poison,
  radiation,
  controls,
}: {
  player: Player;
  connected: boolean;
  isCurrentTurn: boolean;
  opponents: OpponentDamage[];
  poison: number;
  radiation: number;
  controls: ReactNode;
}) {
  const [showControls, setShowControls] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(timerRef.current ?? undefined), []);

  function keepOpen() {
    setShowControls(true);
    clearTimeout(timerRef.current ?? undefined);
    timerRef.current = setTimeout(() => setShowControls(false), CONTROLS_OPEN_MS);
  }

  if (showControls) {
    return (
      <div className="h-full w-full" onPointerDownCapture={keepOpen}>
        {controls}
      </div>
    );
  }
  return (
    <Score
      player={player}
      connected={connected}
      isCurrentTurn={isCurrentTurn}
      opponents={opponents}
      poison={poison}
      radiation={radiation}
      onOpen={keepOpen}
    />
  );
}

function Score({
  player,
  connected,
  isCurrentTurn,
  opponents,
  poison,
  radiation,
  onOpen,
}: {
  player: Player;
  connected: boolean;
  isCurrentTurn: boolean;
  opponents: OpponentDamage[];
  poison: number;
  radiation: number;
  onOpen: () => void;
}) {
  const { width, height } = useCardSize();
  const life = useAnimatedNumber(player.life, LIFE_TICK_DURATION_MS);
  const delta = useLifeDelta(player.life);
  // Three digits still fit the width.
  const lifePx = Math.max(56, Math.min(height * 0.52, width * 0.42));
  const lifeColor = life <= 0 ? "text-red-500" : life <= 10 ? "text-amber-400" : "text-neutral-50";
  const hasCounters = poison > 0 || radiation > 0 || opponents.some((o) => o.amount > 0);

  return (
    <div
      role="button"
      aria-label={`${player.name}, ${player.eliminated ? "out" : `${player.life} life`}. Show buttons`}
      onClick={onOpen}
      className={`relative flex h-full w-full flex-col items-center justify-between overflow-hidden rounded-2xl border bg-neutral-900 bg-cover bg-center p-2.5 ${
        player.eliminated
          ? "border-neutral-800 opacity-50 grayscale"
          : isCurrentTurn
          ? "turn-indicator"
          : "border-neutral-800"
      }`}
      style={player.artCropUrl ? { backgroundImage: `url("${player.artCropUrl}")` } : undefined}
    >
      <div className="absolute inset-0 bg-linear-to-b from-black/60 via-black/25 to-black/60" />

      <p
        className="relative max-w-full truncate font-black leading-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
        style={{ fontSize: Math.max(16, lifePx * 0.2) }}
      >
        {player.name}
        {!connected && <span className="ml-2 text-[0.6em] font-semibold text-neutral-300">📱 asleep</span>}
      </p>

      <div className="absolute inset-0 flex items-center justify-center">
        {player.eliminated ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="/toppng.com-classic-pirate-skull-illustration-1000x936.png"
            alt=""
            className="skull-outline h-[70%] w-[70%] object-contain"
          />
        ) : (
          <p
            className={`relative font-black leading-none tabular-nums drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)] ${lifeColor}`}
            style={{ fontSize: lifePx }}
          >
            {life}
            {delta !== 0 && (
              <span
                className={`absolute left-full top-0 ml-2 ${delta > 0 ? "text-emerald-400" : "text-red-400"}`}
                style={{ fontSize: lifePx * 0.32 }}
              >
                {delta > 0 ? `+${delta}` : `−${-delta}`}
              </span>
            )}
          </p>
        )}
      </div>

      <div className="relative">
        {hasCounters && !player.eliminated && (
          <DamageGrid opponents={opponents} poison={poison} radiation={radiation} onOpen={onOpen} />
        )}
      </div>
    </div>
  );
}
