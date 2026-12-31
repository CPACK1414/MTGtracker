"use client";

import { useEffect, useState } from "react";
import ColorPips from "@/components/ColorPips";
import DeckForm from "@/components/DeckForm";
import { predictSetup } from "@/lib/table";
import type { TvSetup } from "@/lib/tv";
import { useController, type Seat } from "@/lib/useController";
import { restoreSpot, takeSpot } from "@/lib/spot";

// The phone's side of table setup: pick or add a deck, then ready up.
export default function PhoneSetup({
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
  confirmed: TvSetup;
  offline: string | null;
  refresh: () => void;
  onSeatLost: () => void;
  onLeave: () => void;
}) {
  const { game: setup, send } = useController({
    roomId,
    seat,
    game: confirmed,
    predict: predictSetup,
    refresh,
    onSeatLost,
  });
  const [adding, setAdding] = useState(false);
  const me = setup.players.find((p) => p.id === seat.playerId)!;

  // Sit where the scanned code was.
  const mySpot = me.seat;
  useEffect(() => {
    const spot = takeSpot();
    if (spot !== null && spot !== mySpot) send({ type: "sit", seat: spot });
  }, [mySpot, send]);

  function leave() {
    if (me.seat !== null) {
      // Free the spot for whoever is really sitting there.
      restoreSpot(me.seat);
      send({ type: "sit", seat: null });
    }
    onLeave();
  }

  const waitingFor = setup.players.filter((p) => !p.ready).map((p) => p.name);
  const saving = me.deck?.id === "";

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-cover bg-center"
      style={
        me.artCropUrl
          ? {
              backgroundImage: `linear-gradient(rgba(10,10,10,0.55), rgba(10,10,10,0.9)), url(${JSON.stringify(me.artCropUrl)})`,
            }
          : undefined
      }
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <h1 className="min-w-0 truncate text-2xl font-black text-white">{me.name}</h1>
        <button onClick={leave} className="-mr-3 shrink-0 px-3 py-3 text-sm font-semibold text-neutral-300">
          Not you? Switch
        </button>
      </header>
      {offline && (
        <p role="status" className="px-5 pb-2 text-sm font-semibold text-amber-400">
          {offline}
        </p>
      )}

      {me.seat === null ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-3xl font-black text-white">Where are you sitting?</p>
          <p className="text-base text-neutral-400">
            Scan the code in front of you on the board, or tap your name there.
          </p>
        </div>
      ) : !me.deck ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {adding ? (
            // Bigger text, or iPhones zoom in when you tap a box.
            <div className="[&_button]:py-3 [&_input]:py-3 [&_input]:text-base">
              <p className="mb-3 text-lg font-bold text-white">Add a deck</p>
              <DeckForm
                onCancel={() => setAdding(false)}
                onSave={(_name, commander, colors, artCropUrl, flavorText) => {
                  send({ type: "addDeck", commander, colors, artCropUrl, flavorText });
                  setAdding(false);
                }}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <p className="text-lg font-bold text-white">
                {me.decks.length > 0 ? "Pick your deck" : "Add your first deck"}
              </p>
              {me.decks.map((d) => (
                <button
                  key={d.id}
                  onClick={() => send({ type: "deck", deckId: d.id })}
                  className="flex items-center gap-3 rounded-2xl bg-neutral-800 px-5 py-4 text-left active:scale-[0.98]"
                >
                  <span className="min-w-0 flex-1 truncate text-lg font-bold text-white">{d.name}</span>
                  <ColorPips colors={d.colors} />
                </button>
              ))}
              <button
                onClick={() => setAdding(true)}
                className="rounded-2xl border border-dashed border-neutral-600 py-4 text-lg font-semibold text-neutral-300 active:scale-[0.98]"
              >
                + Add Deck
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-center">
            <p className="text-3xl font-black text-white">{me.deck.name}</p>
            <ColorPips colors={me.deck.colors} />
            <button
              disabled={saving}
              onClick={() => send({ type: "deck", deckId: null })}
              className="rounded-full bg-neutral-800/80 px-5 py-2.5 text-sm font-semibold text-neutral-200 active:scale-95 disabled:opacity-40"
            >
              Change deck
            </button>
          </div>
          <p role="status" className="text-center text-base font-semibold text-neutral-200">
            {me.ready
              ? waitingFor.length > 0
                ? `Waiting for ${waitingFor.join(", ")}`
                : "Everyone's ready!"
              : "Shuffle up, draw your hand, then tap Ready"}
          </p>
          <button
            disabled={saving}
            onClick={() => send({ type: "ready", ready: !me.ready })}
            className={`rounded-3xl py-7 text-2xl font-black active:scale-[0.98] disabled:opacity-60 ${
              me.ready ? "ready-glow border-2 border-emerald-500 bg-neutral-900 text-emerald-400" : "bg-emerald-500 text-white"
            }`}
          >
            {saving ? "Saving deck…" : me.ready ? "✓ Ready (tap to undo)" : "Ready Up"}
          </button>
        </div>
      )}
    </div>
  );
}
