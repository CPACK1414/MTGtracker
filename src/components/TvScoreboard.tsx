"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Confetti from "@/components/Confetti";
import { formatDuration } from "@/lib/format";
import { getLayoutTemplate, gridTemplateAreas } from "@/lib/layout";
import { LIFE_TICK_DURATION_MS, useAnimatedNumber, useLifeDelta } from "@/lib/lifeAnimation";
import type { TvGame, TvPlayer } from "@/lib/tv";
import { COMMANDER_DAMAGE_LETHAL, POISON_LETHAL } from "@/lib/types";
import {
  FAILURES_BEFORE_WARNING,
  STALE_AFTER_MS,
  useNow,
  useRoomFeed,
  type RoomFeed,
} from "@/lib/useRoomFeed";
import { useWakeLock } from "@/lib/useWakeLock";

export default function TvScoreboard({ roomId }: { roomId: string }) {
  const { feed } = useRoomFeed(roomId);
  const now = useNow();
  const awake = useWakeLock(true);
  const [tapped, setTapped] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // A tap does two jobs: browsers only allow full screen, and Safari only
  // keeps the screen awake, in response to one.
  function handleTap() {
    setTapped(true);
    if (!document.fullscreenElement) rootRef.current?.requestFullscreen?.().catch(() => {});
  }

  // A TV remote sends key presses rather than taps.
  useEffect(() => {
    const dismiss = () => setTapped(true);
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, []);

  const { state } = feed;
  let content;
  if (feed.missing || state?.phase === "ended") {
    content = (
      <Message
        title="This scoreboard is off"
        detail="On the scoring phone, tap 📺 to get a new code."
      />
    );
  } else if (!state) {
    content = <Message title="Connecting…" />;
  } else if (state.phase === "waiting" || state.phase === "setup") {
    content = <Message title="Waiting for the next game" detail="It'll show up here on its own." />;
  } else {
    content = <Board key={state.gameId} game={state} feed={feed} now={now} />;
  }

  return (
    <div
      ref={rootRef}
      onClick={handleTap}
      className="fixed inset-0 flex flex-col overflow-hidden bg-neutral-950 text-white"
    >
      {content}
      {!tapped && !awake && (
        <p className="relative z-30 shrink-0 bg-neutral-950 pb-[1vmin] text-center text-[max(12px,2.2vmin)] font-semibold text-neutral-300">
          Tap once to go full screen and keep this screen awake
        </p>
      )}
    </div>
  );
}

function Message({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[2vmin] p-6 text-center">
      <p className="text-[7vmin] font-black">{title}</p>
      {detail && <p className="text-[3.2vmin] text-neutral-400">{detail}</p>}
    </div>
  );
}

function Board({ game, feed, now }: { game: TvGame; feed: RoomFeed; now: number }) {
  const sinceUpdate = now ? Math.max(0, now - feed.receivedAt) : 0;
  const running = game.phase === "playing";
  const elapsed = game.elapsedSeconds + (running ? sinceUpdate / 1000 : 0);
  const current = game.players.find((p) => p.id === game.currentTurnPlayerId);
  const winner =
    game.phase === "finished" ? game.players.find((p) => p.id === game.winnerId) : undefined;

  let warning: string | null = null;
  if (feed.failures >= FAILURES_BEFORE_WARNING) warning = "Reconnecting…";
  else if (running && sinceUpdate > STALE_AFTER_MS) warning = "Scoring phone is offline";
  else if (game.phase === "paused") warning = "Game paused";

  const template = getLayoutTemplate(game.players.length);
  const matchTable = game.players.length === 4;

  return (
    <>
      <header className="flex shrink-0 items-center justify-between gap-4 px-[2vmin] py-[1.2vmin] text-[max(13px,3vmin)] font-bold tabular-nums">
        <span className="text-neutral-400">Turn {game.roundNumber}</span>
        <span className="min-w-0 truncate text-center">
          {warning ? (
            <span className="text-amber-400">{warning}</span>
          ) : current ? (
            <>
              <span className="text-emerald-400">{current.name}&apos;s turn</span>
              {game.turnStartedAtElapsed !== null && (
                <span className="ml-[1.5vmin] text-neutral-300">
                  {formatDuration((elapsed - game.turnStartedAtElapsed) * 1000)}
                </span>
              )}
            </>
          ) : (
            <span className="text-neutral-300">Rolling for first player</span>
          )}
        </span>
        <span className="text-neutral-400">{formatDuration(elapsed * 1000)}</span>
      </header>

      {/* Four players sit where they do on the scoring phone, so the TV
          matches the table. Two or three read better side by side. */}
      <main
        className={`grid min-h-0 flex-1 gap-[1vmin] p-[1vmin] pt-0 ${
          matchTable ? "" : "portrait:auto-rows-fr landscape:auto-cols-fr landscape:grid-flow-col"
        }`}
        style={
          matchTable
            ? {
                gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
                gridTemplateRows: "minmax(0, 1fr) minmax(0, 1fr)",
                gridTemplateAreas: gridTemplateAreas(template),
              }
            : undefined
        }
      >
        {game.players.map((p, i) => (
          <PlayerPanel
            key={p.id}
            player={p}
            game={game}
            isTurn={!winner && p.id === game.currentTurnPlayerId}
            style={matchTable ? { gridArea: template.placements[i].area } : undefined}
          />
        ))}
      </main>

      {winner && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden bg-black/75">
          <Confetti scale={2} />
          <div className="victory-pop relative z-10 flex flex-col items-center gap-[2vmin] text-center">
            <div className="relative flex h-[44vmin] w-[44vmin] items-center justify-center">
              <div className="trophy-glow absolute inset-0 rounded-full" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/Gold_trophy.png" alt="" className="relative h-[36vmin] w-auto" />
            </div>
            <p className="text-[11vmin] font-black leading-none">{winner.name} wins!</p>
            {winner.commander && (
              <p className="text-[4vmin] font-semibold text-neutral-300">{winner.commander}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function PlayerPanel({
  player,
  game,
  isTurn,
  style,
}: {
  player: TvPlayer;
  game: TvGame;
  isTurn: boolean;
  style?: CSSProperties;
}) {
  const life = useAnimatedNumber(player.life, LIFE_TICK_DURATION_MS);
  const delta = useLifeDelta(player.life);
  const lifeColor =
    player.life <= 0 ? "text-red-500" : player.life <= 10 ? "text-amber-400" : "text-white";
  const opponents = game.players.filter((o) => o.id !== player.id);

  return (
    <section
      aria-label={player.name}
      className={`relative flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-[2vmin] bg-neutral-900 p-[2vmin] ${
        player.eliminated ? "opacity-45 grayscale" : ""
      }`}
      style={style}
    >
      {player.artCropUrl && (
        <div
          className="absolute inset-0 bg-cover bg-[center_25%]"
          style={{ backgroundImage: `url(${JSON.stringify(player.artCropUrl)})` }}
        />
      )}
      <div className="absolute inset-0 bg-linear-to-b from-black/75 via-black/45 to-black/85" />
      {isTurn && (
        <div className="tv-turn pointer-events-none absolute inset-0 rounded-[2vmin] border-[max(3px,0.9vmin)] border-emerald-400" />
      )}

      <div className="relative min-w-0">
        <p className="truncate text-[max(16px,5vmin)] font-black leading-tight">{player.name}</p>
        {player.commander && (
          <p className="truncate text-[max(11px,2.4vmin)] font-semibold text-neutral-300">
            {player.commander}
          </p>
        )}
      </div>

      <div className="relative flex min-h-0 items-center justify-center">
        {player.eliminated ? (
          <p className="text-[14vmin] font-black leading-none text-neutral-300">OUT</p>
        ) : (
          <p className={`relative text-[22vmin] font-black leading-none tabular-nums ${lifeColor}`}>
            {life}
            {delta !== 0 && (
              <span
                className={`absolute left-full top-[10%] ml-[1.5vmin] text-[6vmin] ${
                  delta > 0 ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {delta > 0 ? `+${delta}` : `−${-delta}`}
              </span>
            )}
          </p>
        )}
      </div>

      <div className="relative flex flex-wrap gap-[1vmin] text-[max(11px,2.6vmin)] font-bold leading-none">
        {opponents.map((o) => (
          <Badge
            key={o.id}
            label={`⚔️ ${o.name}`}
            amount={game.damage[o.id]?.[player.id] ?? 0}
            lethal={COMMANDER_DAMAGE_LETHAL}
          />
        ))}
        {player.poison > 0 && <Badge label="☠️ Poison" amount={player.poison} lethal={POISON_LETHAL} />}
        {player.radiation > 0 && <Badge label="☢️ Rad" amount={player.radiation} />}
      </div>
    </section>
  );
}

// Commander damage, poison or radiation. Turns amber at two thirds of
// lethal and red once it kills.
function Badge({ label, amount, lethal }: { label: string; amount: number; lethal?: number }) {
  const tone =
    lethal && amount >= lethal
      ? "bg-red-600 text-white"
      : lethal && amount * 3 >= lethal * 2
      ? "bg-amber-400 text-black"
      : amount > 0
      ? "bg-black/70 text-white"
      : "bg-black/50 text-neutral-400";
  return (
    <span className={`flex max-w-full items-center gap-[1vmin] rounded-full px-[1.6vmin] py-[1vmin] ${tone}`}>
      <span className="truncate">{label}</span>
      <span className="tabular-nums">{amount}</span>
    </span>
  );
}
