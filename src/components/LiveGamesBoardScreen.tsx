"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getLiveGames, type LiveGameView } from "@/app/liveGameActions";
import LiveSnapshotCard from "@/components/LiveSnapshotCard";
import { useWakeLock } from "@/lib/useWakeLock";

const POLL_MS = 5000;

// A standalone, self-refreshing board meant to be left open on a TV or
// tablet near the table. Point a browser at this URL once and forget about
// it. The one link out is for people who open it from the home screen app,
// which has no browser back button.
export default function LiveGamesBoardScreen({ initial }: { initial: LiveGameView[] }) {
  const [games, setGames] = useState(initial);
  useWakeLock(true);

  useEffect(() => {
    const interval = setInterval(() => {
      getLiveGames()
        .then(setGames)
        .catch(() => {});
    }, POLL_MS);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-950 px-8 py-6">
      <Link
        href="/"
        className="mb-2 inline-flex min-h-12 items-center rounded-full bg-neutral-800 px-6 text-base font-semibold text-neutral-300 active:scale-95"
      >
        ← Main Menu
      </Link>
      <h1 className="mb-8 text-center text-4xl font-bold text-white">🔴 Live Games</h1>

      {games.length === 0 ? (
        <p className="mt-16 text-center text-2xl text-neutral-500">No games in progress right now.</p>
      ) : (
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2">
          {games.map((g) => (
            <LiveSnapshotCard
              key={g.id}
              title={g.snapshot.players.map((p) => p.name).join(", ")}
              snapshot={g.snapshot}
              size="large"
            />
          ))}
        </div>
      )}

      <p className="mt-10 text-center text-sm text-neutral-600">Updates every 5 seconds</p>
    </div>
  );
}
