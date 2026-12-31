import type { TvGame, TvSetup } from "@/lib/tv";
import { MAX_POD_SIZE, type EliminationReason } from "@/lib/types";
import type { Ballot } from "@/lib/votes";

// Everything a phone can do, always to its own player only.
export type TableAction =
  | { type: "life"; delta: number }
  | { type: "commanderDamage"; fromId: string; delta: number }
  | { type: "poison"; delta: number }
  | { type: "radiation"; delta: number }
  // From whoever won the roll to go first.
  | { type: "start" }
  // `turn` pins a pass to the turn it was meant for, so one that arrives
  // late can't end a later turn.
  | { type: "pass"; turn: string }
  | { type: "undoPass" }
  | { type: "out"; reason: EliminationReason }
  | { type: "revive" }
  // `to` is whose turn it was, so a honk that arrives late can't go to
  // whoever is next.
  | { type: "horn"; to: string }
  // Everyone's after-game vote, all questions at once.
  | ({ type: "vote" } & Ballot)
  | SetupAction;

// Before the game starts, while the board is on table setup.
export type SetupAction =
  // `seat` is a spot on the board; null gets back up.
  | { type: "sit"; seat: number | null }
  | { type: "deck"; deckId: string | null }
  | {
      type: "addDeck";
      commander: string;
      colors: string;
      artCropUrl: string | null;
      flavorText: string | null;
    }
  | { type: "ready"; ready: boolean };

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
const CARD_ART = /^https:\/\/[a-z]+\.scryfall\.(io|com)\/[\w./?=&%-]{1,300}$/;

const voteFor = (id: unknown) => (typeof id === "string" ? id.slice(0, 64) : null);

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
    case "horn":
      return typeof a.to === "string" ? { type: a.type, to: a.to.slice(0, 64) } : null;
    case "vote":
      return { type: a.type, hated: voteFor(a.hated), best: voteFor(a.best) };
    case "start":
    case "undoPass":
    case "revive":
      return { type: a.type };
    case "sit":
      return a.seat === null || (Number.isInteger(a.seat) && a.seat >= 0 && a.seat < MAX_POD_SIZE)
        ? { type: a.type, seat: a.seat }
        : null;
    case "deck":
      return a.deckId === null || typeof a.deckId === "string"
        ? { type: a.type, deckId: a.deckId && a.deckId.slice(0, 64) }
        : null;
    case "addDeck": {
      const commander = typeof a.commander === "string" ? a.commander.trim().slice(0, 200) : "";
      if (!commander) return null;
      return {
        type: a.type,
        commander,
        colors: typeof a.colors === "string" ? a.colors.trim().slice(0, 20) : "",
        // Ends up in the board's styles, so only ever a card image address.
        artCropUrl: typeof a.artCropUrl === "string" && CARD_ART.test(a.artCropUrl) ? a.artCropUrl : null,
        flavorText: typeof a.flavorText === "string" ? a.flavorText.slice(0, 1000) : null,
      };
    }
    case "ready":
      return { type: a.type, ready: a.ready === true };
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
  if (me.eliminated && !["revive", "undoPass", "vote"].includes(action.type)) return game;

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
    case "start":
      return game.starterId === playerId
        ? { ...game, starterId: null, currentTurnPlayerId: playerId, turnStartedAtElapsed: null }
        : game;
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
    case "vote":
      return game.voting && !game.voting.voted.includes(playerId)
        ? { ...game, voting: { ...game.voting, voted: [...game.voting.voted, playerId] } }
        : game;
    default:
      return game;
  }
}

// The same for table setup. Mirrors TableSetupScreen's handlers.
export function predictSetup(setup: TvSetup, playerId: string, action: TableAction): TvSetup {
  const me = setup.players.find((p) => p.id === playerId);
  if (!me) return setup;
  const withMe = (change: Partial<typeof me>): TvSetup => ({
    ...setup,
    players: setup.players.map((p) => (p.id === playerId ? { ...p, ...change } : p)),
  });
  const noDeck = { deck: null, commander: null, artCropUrl: null, ready: false };

  switch (action.type) {
    case "sit":
      if (action.seat === null) return withMe({ ...noDeck, seat: null });
      return setup.players.some((p) => p.seat === action.seat) ? setup : withMe({ seat: action.seat, ready: false });
    case "deck": {
      const deck = me.decks.find((d) => d.id === action.deckId);
      return withMe(deck ? { ...noDeck, deck } : noDeck);
    }
    case "addDeck":
      return withMe({
        deck: { id: "", name: action.commander, colors: action.colors },
        commander: action.commander,
        artCropUrl: action.artCropUrl,
        ready: false,
      });
    case "ready":
      return me.deck ? withMe({ ready: action.ready }) : setup;
    default:
      return setup;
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
