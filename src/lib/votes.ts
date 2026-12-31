// The after-game vote. Each question is saved as its own kind of game event,
// naming only who got the vote — who cast it is never stored.
export const VOTE_QUESTIONS = [
  { key: "hated", eventType: "voteHated", emoji: "😡", ask: "Who did you hate most this game?", title: "Most Hated" },
  { key: "best", eventType: "voteBest", emoji: "🌟", ask: "Who played the best?", title: "Played the Best" },
] as const;

export type VoteQuestion = (typeof VOTE_QUESTIONS)[number]["key"];

// Who one player voted for. Null is a skipped question.
export type Ballot = Record<VoteQuestion, string | null>;

// Votes per player for each question, most first.
export type VoteResults = Record<VoteQuestion, { playerId: string; count: number }[]>;

// What everyone's screens are told. Results stay out until they're revealed.
export type Voting = { voted: string[]; results: VoteResults | null };

export function tallyVotes(ballots: Ballot[]): VoteResults {
  const tally = (question: VoteQuestion) => {
    const counts = new Map<string, number>();
    for (const ballot of ballots) {
      const id = ballot[question];
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return Array.from(counts, ([playerId, count]) => ({ playerId, count })).sort((a, b) => b.count - a.count);
  };
  return { hated: tally("hated"), best: tally("best") };
}
