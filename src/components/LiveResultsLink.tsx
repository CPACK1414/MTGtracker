"use client";

import { useState, type MouseEvent } from "react";
import { getTournamentLiveState, type TournamentLivePodView } from "@/app/tournamentActions";
import LiveResultsScreen from "@/components/LiveResultsScreen";

type LiveState = { round: number; pods: TournamentLivePodView[] };

// Opens the round's live results on top of the current screen instead of
// navigating to them: the home screen app has no browser back button, and
// leaving this page would lose the organizer's place in the tournament.
// Still a real link, so it can be copied or opened in a tab for a TV.
export default function LiveResultsLink({ tournamentId }: { tournamentId: string }) {
  const [status, setStatus] = useState<"closed" | "loading" | "failed">("closed");
  const [state, setState] = useState<LiveState | null>(null);

  async function open(e: MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (status === "loading") return;
    setStatus("loading");
    try {
      const live = await getTournamentLiveState(tournamentId);
      setState(live);
      setStatus(live ? "closed" : "failed");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <>
      <a
        href={`/tournament/${tournamentId}/live`}
        onClick={open}
        className="px-4 py-1 text-xs text-indigo-400 underline"
      >
        {status === "loading"
          ? "Loading…"
          : status === "failed"
          ? "Couldn't load live results. Tap to retry"
          : "Live Results"}
      </a>
      {state && (
        <div className="fixed inset-0 z-50 flex flex-col text-left">
          <LiveResultsScreen tournamentId={tournamentId} initial={state} onBack={() => setState(null)} />
        </div>
      )}
    </>
  );
}
