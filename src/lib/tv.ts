import type { Voting } from "@/lib/votes";

export type TvPlayer = {
  id: string;
  name: string;
  commander: string | null;
  artCropUrl: string | null;
  life: number;
  eliminated: boolean;
  poison: number;
  radiation: number;
};

export type Horn = { id: string; from: string; to: string };

export type TvGame = {
  phase: "playing" | "paused" | "finished";
  // Changes with every new game, so the TV starts fresh on a rematch
  // instead of animating from the last game's totals.
  gameId: string;
  players: TvPlayer[];
  damage: Record<string, Record<string, number>>;
  currentTurnPlayerId: string | null;
  // Won the roll to go first, but hasn't started the game yet.
  starterId?: string | null;
  roundNumber: number;
  elapsedSeconds: number;
  turnStartedAtElapsed: number | null;
  winnerId: string | null;
  // Table Mode: phones may claim seats and control their own player.
  controllers?: boolean;
  // Players whose phone is connected right now.
  connected?: string[];
  // Phone actions the board has dealt with, newest last.
  acks?: string[];
  // Who can still take back the last turn pass, if anyone.
  undoPassPlayerId?: string | null;
  // Someone just honked at the player whose turn it was. Gone after a few
  // seconds, so a phone that wakes up later stays quiet.
  horn?: Horn | null;
  // The after-game vote, once the game is won.
  voting?: Voting | null;
};

export type SetupDeck = { id: string; name: string; colors: string | null };

export type SetupPlayer = {
  id: string;
  name: string;
  // Of the chosen deck.
  commander: string | null;
  artCropUrl: string | null;
  // Which spot on the board they're sitting at, once they've sat down.
  seat: number | null;
  // An empty id means the board is still saving this new deck.
  deck: SetupDeck | null;
  ready: boolean;
  decks: SetupDeck[];
};

// The board is on its table setup screen with phones on: everyone sits
// down, picks a deck and readies up, from their phone or on the board.
export type TvSetup = {
  phase: "setup";
  // Stands in for a game id, so taps meant for another setup are ignored.
  gameId: string;
  controllers: true;
  players: SetupPlayer[];
  connected: string[];
  acks: string[];
};

// What the scoring device tells the TV. "waiting" is any time between
// games; "ended" is the host switching the scoreboard off.
export type TvState = TvGame | TvSetup | { phase: "waiting" } | { phase: "ended" };

export type TvRoom = {
  id: string;
  code: string;
  hostKey: string;
  createdAt: number;
  // False while the room only exists for phone controllers.
  forTv?: boolean;
};

// `ageMs` is how long ago the server got this state, measured on the
// server so the TV's clock being wrong can't skew the timers.
// `seatLost` is only sent to a phone whose seat now belongs to another.
export type TvPoll = { version: number; ageMs: number; seatLost?: true } & (
  | { state: TvState }
  | { unchanged: true }
);

// A room nobody has pushed to for this long is gone, and a scoring device
// won't reuse one older than this for a new game — so a link shared at one
// game night doesn't quietly follow someone to the next.
export const TV_ROOM_TTL_MS = 12 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function formatTvCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}
