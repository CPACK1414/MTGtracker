"use client";

import { useState } from "react";
import { VOTE_QUESTIONS, type Ballot, type VoteResults, type Voting } from "@/lib/votes";

type Voter = { id: string; name: string };

export function BallotForm({
  players,
  voterId,
  onCast,
}: {
  players: Voter[];
  voterId: string;
  onCast: (ballot: Ballot) => void;
}) {
  const [ballot, setBallot] = useState<Ballot>({ hated: null, best: null });
  const others = players.filter((p) => p.id !== voterId);
  const blank = VOTE_QUESTIONS.every((q) => !ballot[q.key]);

  return (
    <div className="flex w-full flex-col gap-5">
      {VOTE_QUESTIONS.map((q) => (
        <div key={q.key} role="group" aria-label={q.ask} className="flex flex-col gap-2">
          <p className="text-center text-lg font-black text-white">
            {q.emoji} {q.ask}
          </p>
          {others.map((p) => {
            const picked = ballot[q.key] === p.id;
            return (
              <button
                key={p.id}
                aria-pressed={picked}
                onClick={() => setBallot({ ...ballot, [q.key]: picked ? null : p.id })}
                className={`truncate rounded-2xl px-4 py-3 text-lg font-bold text-white active:scale-95 ${
                  picked ? "bg-indigo-500" : "bg-neutral-800"
                }`}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      ))}
      <button
        onClick={() => onCast(ballot)}
        className={`rounded-2xl px-4 py-4 text-lg font-bold text-white active:scale-95 ${
          blank ? "bg-neutral-700" : "bg-emerald-500"
        }`}
      >
        {blank ? "Skip" : "Send Votes"}
      </button>
      <p className="text-center text-xs font-semibold text-neutral-400">Nobody sees who you voted for.</p>
    </div>
  );
}

export function VoteResultsView({ players, results }: { players: Voter[]; results: VoteResults }) {
  return (
    <div className="victory-pop flex w-full flex-col gap-3">
      {VOTE_QUESTIONS.map((q) => {
        const top = results[q.key].filter((r) => r.count === results[q.key][0].count);
        const names = top.map((r) => players.find((p) => p.id === r.playerId)?.name ?? "Unknown");
        return (
          <div key={q.key} className="rounded-2xl bg-neutral-800 px-4 py-3 text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">
              {q.emoji} {q.title}
            </p>
            {top.length === 0 ? (
              <p className="text-lg font-bold text-neutral-400">No votes</p>
            ) : (
              <>
                <p className="text-2xl font-black text-white">{names.join(" & ")}</p>
                <p className="text-sm font-bold text-emerald-400">
                  {top[0].count} {top[0].count === 1 ? "vote" : "votes"}
                  {top.length > 1 ? " each" : ""}
                </p>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

// The board's side: who's still to vote, and a ballot for anyone without a
// phone (or whose phone died).
export function BoardVoting({
  players,
  phones,
  voting,
  voterId,
  onPickVoter,
  onCast,
  onReveal,
}: {
  players: Voter[];
  // Players voting on their own phone.
  phones: string[];
  voting: Voting;
  // Whose ballot is open on the board.
  voterId: string | null;
  onPickVoter: (id: string | null) => void;
  onCast: (voterId: string, ballot: Ballot) => void;
  onReveal: () => void;
}) {
  if (voting.results) return <VoteResultsView players={players} results={voting.results} />;

  const voter = players.find((p) => p.id === voterId && !voting.voted.includes(p.id));
  if (voter) {
    return (
      <div className="flex w-full flex-col gap-4">
        <p className="text-center text-sm font-semibold text-neutral-300">{voter.name}, no peeking from the rest of you</p>
        <BallotForm
          key={voter.id}
          players={players}
          voterId={voter.id}
          onCast={(ballot) => {
            onCast(voter.id, ballot);
            onPickVoter(null);
          }}
        />
        <button onClick={() => onPickVoter(null)} className="py-2 text-sm font-semibold text-neutral-400">
          ← Back
        </button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <p className="text-center text-sm font-semibold text-neutral-300">
        🗳️ {phones.length > 0 ? "Vote on your phone, or tap your name" : "Tap your name to vote in secret"}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {players.map((p) => {
          const voted = voting.voted.includes(p.id);
          return (
            <button
              key={p.id}
              disabled={voted}
              onClick={() => onPickVoter(p.id)}
              className={`truncate rounded-2xl px-3 py-3 text-base font-bold active:scale-95 ${
                voted ? "bg-emerald-500/20 text-emerald-400" : "bg-neutral-800 text-white"
              }`}
            >
              {voted ? "✓ " : phones.includes(p.id) ? "📱 " : ""}
              {p.name}
            </button>
          );
        })}
      </div>
      {voting.voted.length > 0 && (
        <button onClick={onReveal} className="py-2 text-sm font-semibold text-neutral-400">
          Show results now
        </button>
      )}
    </div>
  );
}

// A phone's side, over the controls once the game is won.
export function PhoneVoting({
  players,
  playerId,
  winnerName,
  voting,
  offline,
  onCast,
}: {
  players: Voter[];
  playerId: string;
  winnerName: string | null;
  voting: Voting;
  offline: string | null;
  onCast: (ballot: Ballot) => void;
}) {
  const waitingOn = players.filter((p) => !voting.voted.includes(p.id)).map((p) => p.name);
  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-neutral-950 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto flex min-h-full max-w-sm flex-col justify-center gap-6">
        {winnerName && <p className="text-center text-2xl font-black text-white">{winnerName} 🏆</p>}
        {voting.results ? (
          <VoteResultsView players={players} results={voting.results} />
        ) : voting.voted.includes(playerId) ? (
          <div className="text-center">
            <p className="text-3xl font-black text-white">You&apos;re done ✓</p>
            <p className="mt-2 text-base text-neutral-400">Waiting on {waitingOn.join(", ") || "the board"}</p>
          </div>
        ) : (
          <BallotForm players={players} voterId={playerId} onCast={onCast} />
        )}
        {offline && <p className="text-center text-sm font-semibold text-amber-400">{offline}</p>}
      </div>
    </div>
  );
}
