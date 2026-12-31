"use client";

import { useState, type ReactNode } from "react";
import Confetti from "@/components/Confetti";

export default function VictoryFlourish({
  winnerName,
  onMainMenu,
  onPlayAgain,
  voting,
}: {
  winnerName: string;
  onMainMenu: () => void;
  // Omitted for tournament games, where the bracket decides the next game.
  onPlayAgain?: (sameDecks: boolean) => void;
  voting?: ReactNode;
}) {
  const [choosingDecks, setChoosingDecks] = useState(false);

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-black/80">
      <Confetti />
      <div className="absolute inset-0 overflow-y-auto">
        <div className="flex min-h-full flex-col items-center justify-center py-6">
          <div className="victory-pop relative z-10 flex flex-col items-center gap-2 px-6 text-center">
            <div className="relative flex h-40 w-40 items-center justify-center">
              <div className="trophy-glow pointer-events-none absolute inset-0 rounded-full" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/Gold_trophy.png"
                alt=""
                className="relative h-32 w-auto drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)]"
              />
            </div>
            <p className="text-2xl font-black text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
              {winnerName} wins!
            </p>
          </div>
          {voting && !choosingDecks && <div className="relative z-10 mt-6 w-full max-w-sm px-6">{voting}</div>}
          {choosingDecks && onPlayAgain ? (
            <div className="relative z-10 mt-8 flex w-full max-w-xs flex-col items-stretch gap-3 px-6">
              <p className="text-center text-sm font-semibold text-neutral-300">
                Same seats, same players. What about decks?
              </p>
              <button
                onClick={() => onPlayAgain(true)}
                className="rounded-2xl bg-emerald-500 px-8 py-4 text-lg font-bold text-white shadow-lg shadow-emerald-500/20 active:scale-95"
              >
                Same Decks
              </button>
              <button
                onClick={() => onPlayAgain(false)}
                className="rounded-2xl bg-neutral-800 px-8 py-4 text-lg font-bold text-white active:scale-95"
              >
                New Decks
              </button>
              <button
                onClick={() => setChoosingDecks(false)}
                className="mt-1 text-sm font-semibold text-neutral-400"
              >
                ← Back
              </button>
            </div>
          ) : (
            <div className="relative z-10 mt-8 flex w-full max-w-xs flex-col items-stretch gap-3 px-6">
              {onPlayAgain && (
                <button
                  onClick={() => setChoosingDecks(true)}
                  className="rounded-2xl bg-emerald-500 px-8 py-4 text-lg font-bold text-white shadow-lg shadow-emerald-500/20 active:scale-95"
                >
                  🔁 Play Again
                </button>
              )}
              <button
                onClick={onMainMenu}
                className={`rounded-2xl px-8 py-4 text-lg font-bold text-white active:scale-95 ${
                  onPlayAgain ? "bg-neutral-800" : "bg-emerald-500 shadow-lg shadow-emerald-500/20"
                }`}
              >
                Main Menu
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
