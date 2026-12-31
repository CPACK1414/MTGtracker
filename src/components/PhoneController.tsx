"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import { StepperRow } from "@/components/CounterModal";
import EliminationModal from "@/components/EliminationModal";
import PhoneSetup from "@/components/PhoneSetup";
import { PhoneVoting } from "@/components/Voting";
import { playHorn, useHornReady } from "@/lib/horn";
import { LIFE_TICK_DURATION_MS, useAnimatedNumber, useLifeDelta } from "@/lib/lifeAnimation";
import { playDecrementSound, playIncrementSound, playTurnSound, useSoundReady } from "@/lib/sound";
import { takeSpot } from "@/lib/spot";
import { predictAction, turnKey } from "@/lib/table";
import type { TvGame, TvSetup } from "@/lib/tv";
import { COMMANDER_DAMAGE_LETHAL, POISON_LETHAL } from "@/lib/types";
import { useController, type Seat } from "@/lib/useController";
import { useHoldRepeat } from "@/lib/useHoldRepeat";
import { FAILURES_BEFORE_WARNING, STALE_AFTER_MS, useNow, useRoomFeed } from "@/lib/useRoomFeed";
import { useWakeLock } from "@/lib/useWakeLock";

const HONK_REST_MS = 3000;

const seatStorageKey = (roomId: string) => `mtg-tracker:seat:v1:${roomId}`;

function loadSeat(roomId: string): Seat | null {
  try {
    const seat = JSON.parse(window.localStorage.getItem(seatStorageKey(roomId)) ?? "null");
    return seat?.playerId && seat.seatKey ? seat : null;
  } catch {
    return null;
  }
}

function storeSeat(roomId: string, seat: Seat | null) {
  try {
    if (seat) window.localStorage.setItem(seatStorageKey(roomId), JSON.stringify(seat));
    else window.localStorage.removeItem(seatStorageKey(roomId));
  } catch {
    // Without storage, a refresh just means picking your name again.
  }
}

const subscribeNever = () => () => {};

export default function PhoneController({ roomId }: { roomId: string }) {
  // The saved seat only exists in the browser, so hold off until we're there.
  const inBrowser = useSyncExternalStore(subscribeNever, () => true, () => false);
  return inBrowser ? <Controller roomId={roomId} /> : <Message title="Connecting…" />;
}

function Controller({ roomId }: { roomId: string }) {
  const [seat, setSeat] = useState<Seat | null>(() => loadSeat(roomId));
  const [lostSeat, setLostSeat] = useState(false);
  const { feed, refresh } = useRoomFeed(roomId, seat?.seatKey ?? null);
  const now = useNow();
  useWakeLock(true);
  useHornReady();
  useSoundReady();

  function changeSeat(next: Seat | null) {
    storeSeat(roomId, next);
    setSeat(next);
    setLostSeat(false);
  }

  function loseSeat() {
    storeSeat(roomId, null);
    setSeat(null);
    setLostSeat(true);
  }

  const { state } = feed;
  if (feed.missing || state?.phase === "ended") {
    return <Message title="This game is over" detail="Scan the new code on the board to join another." />;
  }
  if (!state) {
    return <Message title={feed.failures >= FAILURES_BEFORE_WARNING ? "Can't connect" : "Connecting…"} />;
  }
  if (state.phase === "waiting") {
    return <Message title="Waiting for the next game" detail="Keep this open. It'll start on its own." />;
  }
  if (!state.controllers) {
    return <Message title="Phones are off" detail="On the board, tap 📱 to turn them on." />;
  }

  const me = seat && !feed.seatLost ? state.players.find((p) => p.id === seat.playerId) : undefined;
  if (!seat || !me) {
    return (
      <SeatPicker
        roomId={roomId}
        game={state}
        notice={lostSeat || feed.seatLost ? "Another phone took over your seat." : null}
        onSeat={changeSeat}
      />
    );
  }

  let offline: string | null = null;
  if (feed.failures >= FAILURES_BEFORE_WARNING) offline = "Reconnecting…";
  else if (state.phase === "paused") offline = "Game paused";
  else if (now && now - feed.receivedAt > STALE_AFTER_MS && state.phase !== "finished") offline = "Board is offline";

  const key = `${seat.seatKey}:${state.gameId}`;
  const common = { roomId, seat, offline, refresh, onSeatLost: loseSeat, onLeave: () => changeSeat(null) };
  return state.phase === "setup" ? (
    <PhoneSetup key={key} confirmed={state} {...common} />
  ) : (
    <Pad key={key} confirmed={state} {...common} />
  );
}

function Message({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="text-3xl font-black text-white">{title}</p>
      {detail && <p className="text-base text-neutral-400">{detail}</p>}
    </div>
  );
}

function SeatPicker({
  roomId,
  game,
  notice,
  onSeat,
}: {
  roomId: string;
  game: TvGame | TvSetup;
  notice: string | null;
  onSeat: (seat: Seat) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [takeOver, setTakeOver] = useState<{ id: string; name: string } | null>(null);

  async function claim(player: { id: string; name: string }, force: boolean) {
    setBusy(true);
    setError(null);
    setTakeOver(null);
    try {
      const res = await fetch(`/api/table/${roomId}/seat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: player.id, takeOver: force }),
      });
      if (res.status === 409) {
        setTakeOver(player);
        return;
      }
      if (!res.ok) throw new Error("claim failed");
      const { seatKey } = await res.json();
      onSeat({ playerId: player.id, seatKey });
    } catch {
      setError("Couldn't join. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <h1 className="mt-4 text-center text-3xl font-black text-white">Who are you?</h1>
      {(error ?? notice) && (
        <p role="status" className="text-center text-sm text-amber-400">
          {error ?? notice}
        </p>
      )}
      <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
        {game.players.map((p) => (
          <button
            key={p.id}
            disabled={busy}
            onClick={() => claim(p, false)}
            className="relative overflow-hidden rounded-2xl bg-neutral-800 bg-cover bg-[center_25%] text-left active:scale-95 disabled:opacity-60"
            style={p.artCropUrl ? { backgroundImage: `url(${JSON.stringify(p.artCropUrl)})` } : undefined}
          >
            <span className="flex items-center justify-between gap-3 bg-black/60 px-5 py-5">
              <span className="min-w-0">
                <span className="block truncate text-xl font-black text-white">{p.name}</span>
                {p.commander && (
                  <span className="block truncate text-sm font-semibold text-neutral-300">{p.commander}</span>
                )}
              </span>
              {game.connected?.includes(p.id) && (
                <span className="shrink-0 text-xs font-bold text-neutral-300">📱 Joined</span>
              )}
            </span>
          </button>
        ))}
      </div>
      {takeOver && (
        <ConfirmModal
          title={`Take over ${takeOver.name}?`}
          message="Another phone is already playing this seat. It will be disconnected."
          confirmLabel="Take Over"
          onCancel={() => setTakeOver(null)}
          onConfirm={() => claim(takeOver, true)}
        />
      )}
    </div>
  );
}

function Pad({
  roomId,
  seat,
  confirmed,
  offline,
  refresh,
  onSeatLost,
  onLeave,
}: {
  roomId: string;
  seat: Seat;
  confirmed: TvGame;
  offline: string | null;
  refresh: () => void;
  onSeatLost: () => void;
  onLeave: () => void;
}) {
  const { game, send } = useController({
    roomId,
    seat,
    game: confirmed,
    predict: predictAction,
    refresh,
    onSeatLost,
  });
  // The game is already going, so which code was scanned doesn't matter.
  useEffect(() => void takeSpot(), []);

  const [pickingReason, setPickingReason] = useState(false);
  const minusHold = useHoldRepeat();
  const plusHold = useHoldRepeat();

  const [hornResting, setHornResting] = useState(false);
  useEffect(() => {
    if (!hornResting) return;
    const timer = setTimeout(() => setHornResting(false), HONK_REST_MS);
    return () => clearTimeout(timer);
  }, [hornResting]);

  // Someone honked at this phone. One from before this screen opened is old news.
  const honk = game.horn?.to === seat.playerId ? game.horn : null;
  const honkId = honk?.id ?? null;
  const heardRef = useRef(honkId);
  useEffect(() => {
    if (!honkId || honkId === heardRef.current) return;
    heardRef.current = honkId;
    playHorn();
  }, [honkId]);

  const me = game.players.find((p) => p.id === seat.playerId)!;
  const life = useAnimatedNumber(me.life, LIFE_TICK_DURATION_MS);
  const delta = useLifeDelta(me.life);

  const opponents = game.players.filter((p) => p.id !== me.id);
  const taken = (fromId: string) => game.damage[fromId]?.[me.id] ?? 0;
  const finished = game.phase === "finished";
  const locked = finished || offline !== null;
  const disabled = locked || me.eliminated;
  const myTurn = !finished && game.currentTurnPlayerId === me.id;
  const goingFirst = !finished && game.starterId === me.id;
  const starter = game.players.find((p) => p.id === game.starterId);
  // Winning the roll gets the beep, so starting the game doesn't need one.
  const myMove = myTurn || goingFirst;
  const hadTurnRef = useRef(myMove);
  const undoingRef = useRef(false);
  useEffect(() => {
    // Taking your own pass back isn't news to you.
    if (myMove && !hadTurnRef.current && !undoingRef.current) playTurnSound();
    if (myMove) undoingRef.current = false;
    hadTurnRef.current = myMove;
  }, [myMove]);
  const current = game.players.find((p) => p.id === game.currentTurnPlayerId);
  const winner = finished ? game.players.find((p) => p.id === game.winnerId) : undefined;
  const lethal =
    me.life <= 0 || me.poison >= POISON_LETHAL || opponents.some((o) => taken(o.id) >= COMMANDER_DAMAGE_LETHAL);

  // Counters can't go below zero, so don't send a tap that changes nothing.
  const step = (amount: number, change: number) => Math.max(0, amount + change) - amount;
  const tone = (amount: number, limit: number) =>
    amount >= limit ? "text-red-500" : amount * 3 >= limit * 2 ? "text-amber-400" : "text-white";

  const lifeColor = me.life <= 0 ? "text-red-500" : me.life <= 10 ? "text-amber-400" : "text-white";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))]">
      <div className="flex shrink-0 gap-1.5">
        {opponents.map((p) => (
          <div
            key={p.id}
            className={`flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 ${
              p.id === game.currentTurnPlayerId && !finished
                ? "bg-emerald-500/20 ring-1 ring-emerald-400"
                : "bg-neutral-900"
            }`}
          >
            <span className="truncate text-xs font-semibold text-neutral-400">{p.name}</span>
            <span className="text-lg font-black tabular-nums text-white">{p.eliminated ? "☠" : p.life}</span>
          </div>
        ))}
      </div>

      <section
        aria-label="Your life"
        className={`relative flex min-h-40 flex-1 flex-col overflow-hidden rounded-3xl border-2 bg-neutral-900 bg-cover bg-center ${
          myTurn && !me.eliminated ? "turn-indicator" : "border-neutral-800"
        }`}
        style={me.artCropUrl ? { backgroundImage: `url(${JSON.stringify(me.artCropUrl)})` } : undefined}
      >
        <div className="absolute inset-0 bg-black/50" />
        <div className="relative z-10 flex items-center justify-between gap-3 px-4 pt-3">
          <button onClick={onLeave} className="min-w-0 text-left active:opacity-60">
            <span className="block truncate text-lg font-black leading-tight text-white">{me.name}</span>
            <span className="block text-xs font-semibold text-neutral-300">Not you? Switch</span>
          </button>
          <button
            disabled={locked}
            onClick={() => (me.eliminated ? send({ type: "revive" }) : setPickingReason(true))}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold active:scale-95 disabled:opacity-40 ${
              lethal && !me.eliminated ? "animate-pulse bg-red-600 text-white" : "bg-neutral-800/80 text-neutral-300"
            }`}
          >
            {me.eliminated ? "I'm back in" : "I'm out"}
          </button>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 top-12 flex items-center justify-center">
          {me.eliminated ? (
            <p className="text-6xl font-black text-neutral-300">OUT</p>
          ) : (
            <p
              className={`relative text-[clamp(4.5rem,min(34vmin,17vh),11rem)] font-black leading-none tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] ${lifeColor}`}
            >
              {life}
              {delta !== 0 && (
                <span
                  className={`absolute bottom-[88%] left-1/2 -translate-x-1/2 text-3xl ${
                    delta > 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {delta > 0 ? `+${delta}` : `−${-delta}`}
                </span>
              )}
            </p>
          )}
        </div>

        {/* Each half of the panel is a button: easy to hit without looking. */}
        <div className="relative grid flex-1 grid-cols-2">
          <button
            disabled={disabled}
            aria-label="Lose life"
            onPointerDown={() => {
              playDecrementSound();
              minusHold.start(() => send({ type: "life", delta: -10 }));
            }}
            onPointerUp={() => minusHold.release(() => send({ type: "life", delta: -1 }))}
            onPointerLeave={minusHold.cancel}
            onPointerCancel={minusHold.cancel}
            className="flex items-center justify-start pl-5 text-6xl font-bold text-red-500 active:bg-red-500/15 disabled:opacity-20"
          >
            −
          </button>
          <button
            disabled={disabled}
            aria-label="Gain life"
            onPointerDown={() => {
              playIncrementSound();
              plusHold.start(() => send({ type: "life", delta: 10 }));
            }}
            onPointerUp={() => plusHold.release(() => send({ type: "life", delta: 1 }))}
            onPointerLeave={plusHold.cancel}
            onPointerCancel={plusHold.cancel}
            className="flex items-center justify-end pr-5 text-6xl font-bold text-emerald-400 active:bg-emerald-500/15 disabled:opacity-20"
          >
            +
          </button>
        </div>
      </section>

      <div className="flex min-h-0 shrink flex-col gap-1.5 overflow-y-auto">
        <p className="px-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">Damage you took from</p>
        {opponents.map((o) => (
          <StepperRow
            compact
            key={o.id}
            label={`⚔️ ${o.name}`}
            value={taken(o.id)}
            tone={tone(taken(o.id), COMMANDER_DAMAGE_LETHAL)}
            disabled={disabled}
            onChange={(change) => {
              const actual = step(taken(o.id), change);
              if (actual) send({ type: "commanderDamage", fromId: o.id, delta: actual });
            }}
          />
        ))}
        <StepperRow
          compact
          label="Poison"
          icon="/poison-counter.png"
          value={me.poison}
          tone={tone(me.poison, POISON_LETHAL)}
          disabled={disabled}
          onChange={(change) => {
            const actual = step(me.poison, change);
            if (actual) send({ type: "poison", delta: actual });
          }}
        />
        <StepperRow
          compact
          label="Radiation"
          emoji="☢"
          value={me.radiation}
          disabled={disabled}
          onChange={(change) => {
            const actual = step(me.radiation, change);
            if (actual) send({ type: "radiation", delta: actual });
          }}
        />
      </div>

      <div className="flex shrink-0 gap-2">
        {game.undoPassPlayerId === me.id && !locked && (
          <button
            onClick={() => {
              undoingRef.current = true;
              send({ type: "undoPass" });
            }}
            className="rounded-2xl bg-neutral-800 px-5 text-sm font-bold text-neutral-200 active:scale-95"
          >
            Undo
          </button>
        )}
        <button
          // Until the board confirms the turn there's no turn to name.
          disabled={disabled || !myTurn || game.turnStartedAtElapsed === null}
          onClick={() => send({ type: "pass", turn: turnKey(game) })}
          className="min-w-0 flex-1 truncate rounded-2xl bg-emerald-500 px-3 py-5 text-xl font-black text-white active:scale-[0.98] disabled:bg-neutral-900 disabled:text-neutral-400"
        >
          {winner
            ? `${winner.id === me.id ? "You win!" : `${winner.name} wins`} 🏆`
            : offline
            ? offline
            : myTurn
            ? "Pass Turn"
            : current
            ? `${current.name}'s turn`
            : starter
            ? `${starter.name} goes first`
            : "Rolling for first player"}
        </button>
        {/* Stays put on your own turn, so reaching for it can't hit Pass. */}
        <button
          disabled={locked || myTurn || !current || hornResting}
          aria-label={current && !myTurn ? `Honk at ${current.name}` : "Honk"}
          onClick={() => {
            if (!current) return;
            send({ type: "horn", to: current.id });
            setHornResting(true);
          }}
          className="w-20 shrink-0 rounded-2xl bg-amber-500/20 text-3xl active:scale-95 disabled:opacity-30"
        >
          📯
        </button>
      </div>

      {honk && (
        <div
          role="alert"
          className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-40 animate-bounce rounded-3xl bg-amber-400 px-4 py-4 text-center text-xl font-black text-black"
        >
          📯 {game.players.find((p) => p.id === honk.from)?.name ?? "Someone"} says it&apos;s your turn!
        </div>
      )}

      {goingFirst && (
        <div
          role="alert"
          className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-8 bg-black/90 p-6 text-center"
        >
          <div>
            <p className="text-5xl font-black text-emerald-400">You go first!</p>
            <p className="mt-3 text-base text-neutral-300">Tap when everyone&apos;s ready to play.</p>
          </div>
          <button
            disabled={locked}
            onClick={() => send({ type: "start" })}
            className="w-full max-w-sm rounded-3xl bg-emerald-500 py-7 text-2xl font-black text-white active:scale-[0.98] disabled:opacity-60"
          >
            {offline ?? "Start Game"}
          </button>
        </div>
      )}

      {game.voting && (
        <PhoneVoting
          players={game.players}
          playerId={me.id}
          winnerName={winner ? (winner.id === me.id ? "You win!" : `${winner.name} wins!`) : null}
          voting={game.voting}
          offline={offline}
          onCast={(ballot) => send({ type: "vote", ...ballot })}
        />
      )}

      {pickingReason && !finished && (
        <EliminationModal
          playerName={me.name}
          rotation={0}
          onPick={(reason) => {
            setPickingReason(false);
            send({ type: "out", reason });
          }}
          onCancel={() => setPickingReason(false)}
        />
      )}
    </div>
  );
}
