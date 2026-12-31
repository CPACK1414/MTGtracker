"use client";

import QrCode from "@/components/QrCode";
import { formatTvCode, type TvRoom } from "@/lib/tv";
import type { PhoneSeats } from "@/lib/useTableHost";

export default function PhonesModal({
  room,
  error,
  players,
  seats,
  starting,
  onRetry,
  onTurnOff,
  onClose,
}: {
  room: TvRoom | null;
  error: boolean;
  players: { id: string; name: string }[];
  seats: PhoneSeats;
  // Shown before the first-player roll rather than mid-game.
  starting: boolean;
  onRetry: () => void;
  onTurnOff: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div
        role="dialog"
        aria-label="Everyone's phones"
        className="flex max-h-full w-full max-w-sm flex-col gap-4 overflow-y-auto rounded-3xl bg-neutral-900 p-5 landscape:max-w-2xl"
      >
        <h2 className="text-lg font-bold text-white">📱 Everyone&apos;s phones</h2>

        {room ? (
          <div className="flex flex-col items-center gap-4 landscape:flex-row landscape:items-start">
            <QrCode value={`${window.location.origin}/join/${room.id}`} className="w-52 shrink-0 rounded-2xl" />
            <div className="flex w-full min-w-0 flex-col gap-3 text-sm text-neutral-300">
              <p>
                Scan with your phone&apos;s camera and tap your name. Or go to{" "}
                <span className="break-all font-semibold text-emerald-400">{window.location.host}/join</span> and
                enter <span className="font-black tabular-nums text-white">{formatTvCode(room.code)}</span>
              </p>
              <ul className="flex flex-col gap-1.5">
                {players.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3 rounded-xl bg-neutral-800/60 px-4 py-2.5">
                    <span className="truncate font-semibold text-white">{p.name}</span>
                    <span className={`shrink-0 font-semibold ${seats[p.id] ? "text-emerald-400" : "text-neutral-500"}`}>
                      {seats[p.id] ? "✓ Joined" : p.id in seats ? "Phone asleep" : "No phone yet"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-neutral-500">
                Anyone without a phone keeps their buttons here on the board, and can still join later.
              </p>
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-neutral-300">
              Couldn&apos;t connect. Check your internet and try again, or score on this device.
            </p>
            <button
              onClick={onRetry}
              className="rounded-2xl bg-neutral-800 py-3 font-semibold text-emerald-400 active:scale-95"
            >
              Try again
            </button>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-neutral-400">Setting up…</p>
        )}

        <button onClick={onClose} className="rounded-2xl bg-emerald-500 py-4 font-bold text-white active:scale-95">
          {starting ? "Roll for First Player" : "Back to the Game"}
        </button>
        <button onClick={onTurnOff} className="text-sm font-semibold text-red-400/80 active:scale-95">
          Turn off phones and score here
        </button>
      </div>
    </div>
  );
}
