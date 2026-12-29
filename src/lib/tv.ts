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

export type TvGame = {
  phase: "playing" | "paused" | "finished";
  // Changes with every new game, so the TV starts fresh on a rematch
  // instead of animating from the last game's totals.
  gameId: string;
  players: TvPlayer[];
  damage: Record<string, Record<string, number>>;
  currentTurnPlayerId: string | null;
  roundNumber: number;
  elapsedSeconds: number;
  turnStartedAtElapsed: number | null;
  winnerId: string | null;
};

// What the scoring device tells the TV. "waiting" is any time between
// games; "ended" is the host switching the scoreboard off.
export type TvState = TvGame | { phase: "waiting" } | { phase: "ended" };

export type TvRoom = { id: string; code: string; hostKey: string; createdAt: number };

// `ageMs` is how long ago the server got this state, measured on the
// server so the TV's clock being wrong can't skew the timers.
export type TvPoll =
  | { version: number; ageMs: number; state: TvState }
  | { version: number; ageMs: number; unchanged: true };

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
