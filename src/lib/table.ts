import type { TvGame } from "@/lib/tv";
import type { EliminationReason } from "@/lib/types";

// Everything a phone can do, always to its own player only.
export type TableAction =
  | { type: "life"; delta: number }
  | { type: "commanderDamage"; fromId: string; delta: number }
  | { type: "poison"; delta: number }
  | { type: "radiation"; delta: number }
  // `turn` pins a pass to the turn it was meant for, so one that arrives
  // late can't end a later turn.
  | { type: "pass"; turn: string }
  | { type: "undoPass" }
  | { type: "out"; reason: EliminationReason }
  | { type: "revive" };

export type SentAction = { id: string; gameId: string; action: TableAction };
export type TableActionMessage = SentAction & { playerId: string };

export type TableHostPoll = {
  actions: (TableActionMessage & { seq: number })[];
  seats: { playerId: string; ageMs: number }[];
  // The page was full, so there may be more waiting.
  more: boolean;
};

// A phone checks in at least every 5s while its screen is on.
export const SEAT_CONNECTED_MS = 20_000;
// After this long without a phone, the board gives the seat its buttons back.
export const SEAT_CLAIMED_MS = 15 * 60 * 1000;
// How many handled actions the board remembers, and how many of those it
// tells phones about.
export const ACKS_KEPT = 500;
export const ACKS_SENT = 100;

const REASONS: EliminationReason[] = ["commanderDamage", "combatDamage", "poison", "scoop"];
const MAX_DELTA = 1000;

const isDelta = (n: unknown) =>
  typeof n === "number" && Number.isInteger(n) && n !== 0 && Math.abs(n) <= MAX_DELTA;

export function parseTableAction(value: unknown): TableAction | null {
  const a = value as TableAction | null;
  switch (a?.type) {
    case "life":
    case "poison":
    case "radiation":
      return isDelta(a.delta) ? { type: a.type, delta: a.delta } : null;
    case "commanderDamage":
      return isDelta(a.delta) && typeof a.fromId === "string"
        ? { type: a.type, fromId: a.fromId.slice(0, 64), delta: a.delta }
        : null;
    case "pass":
      return typeof a.turn === "string" ? { type: a.type, turn: a.turn.slice(0, 80) } : null;
    case "out":
      return REASONS.includes(a.reason) ? { type: a.type, reason: a.reason } : null;
    case "undoPass":
    case "revive":
      return { type: a.type };
    default:
      return null;
  }
}

export function turnKey(
  turn: Pick<TvGame, "roundNumber" | "currentTurnPlayerId" | "turnStartedAtElapsed">
): string {
  return `${turn.roundNumber}:${turn.currentTurnPlayerId}:${turn.turnStartedAtElapsed}`;
}

// The phone's own prediction of what the board will do, so a tap shows up
// at once instead of after a round trip. Mirrors GameApp's handlers.
export function predictAction(game: TvGame, playerId: string, action: TableAction): TvGame {
  const me = game.players.find((p) => p.id === playerId);
  if (!me) return game;
  const withMe = (change: Partial<typeof me>): TvGame => ({
    ...game,
    players: game.players.map((p) => (p.id === playerId ? { ...p, ...change } : p)),
  });
  if (me.eliminated && !["revive", "undoPass"].includes(action.type)) return game;

  switch (action.type) {
    case "life":
      return withMe({ life: me.life + action.delta });
    case "commanderDamage": {
      const before = game.damage[action.fromId]?.[playerId] ?? 0;
      const after = Math.max(0, before + action.delta);
      return {
        ...withMe({ life: me.life - (after - before) }),
        damage: {
          ...game.damage,
          [action.fromId]: { ...game.damage[action.fromId], [playerId]: after },
        },
      };
    }
    case "poison":
      return withMe({ poison: Math.max(0, me.poison + action.delta) });
    case "radiation":
      return withMe({ radiation: Math.max(0, me.radiation + action.delta) });
    case "pass":
      return game.currentTurnPlayerId === playerId ? endTurn(game, playerId, true) : game;
    case "undoPass":
      return game.undoPassPlayerId === playerId
        ? { ...game, currentTurnPlayerId: playerId, turnStartedAtElapsed: null, undoPassPlayerId: null }
        : game;
    case "out": {
      const out = withMe({ eliminated: true });
      return game.currentTurnPlayerId === playerId ? endTurn(out, playerId, false) : out;
    }
    case "revive":
      return withMe({ eliminated: false });
  }
}

function endTurn(game: TvGame, playerId: string, undoable: boolean): TvGame {
  const seat = game.players.findIndex((p) => p.id === playerId);
  const following = [...game.players.slice(seat + 1), ...game.players.slice(0, seat + 1)];
  return {
    ...game,
    currentTurnPlayerId: following.find((p) => !p.eliminated)?.id ?? null,
    turnStartedAtElapsed: null,
    undoPassPlayerId: undoable ? playerId : null,
  };
}
