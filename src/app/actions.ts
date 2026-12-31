"use server";

import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { commanderDamage, decks, gameEvents, gameParticipants, games, players } from "@/db/schema";
import { STARTING_LIFE, type EliminationReason } from "@/lib/types";
import { VOTE_QUESTIONS, type VoteQuestion } from "@/lib/votes";
import type { Deck, PlayerProfile } from "@/lib/library";
import { sendPlayerWelcomeEmail } from "@/lib/welcomeEmail";

function pgErrorCode(e: unknown): string | undefined {
  if (!e || typeof e !== "object") return undefined;
  const code = (e as { code?: string }).code;
  if (code) return code;
  const cause = (e as { cause?: unknown }).cause;
  return pgErrorCode(cause);
}

function friendlyDbError(e: unknown, context: string): never {
  if (pgErrorCode(e) === "23503") {
    throw new Error(`Can't delete — this ${context} has game history attached.`);
  }
  throw e;
}

async function ensureUniqueNames(
  name: string,
  screenName: string | null,
  excludePlayerId?: string
): Promise<void> {
  const nameLower = name.trim().toLowerCase();
  const screenLower = screenName?.trim().toLowerCase();

  const allPlayers = await db.select().from(players);
  for (const p of allPlayers) {
    if (p.id === excludePlayerId) continue;
    if (p.name.trim().toLowerCase() === nameLower) {
      throw new Error(`A player named "${name.trim()}" already exists.`);
    }
    if (screenLower && p.screenName && p.screenName.trim().toLowerCase() === screenLower) {
      throw new Error(`A player with the screen name "${screenName!.trim()}" already exists.`);
    }
  }
}

export async function getPlayersWithDecks(): Promise<PlayerProfile[]> {
  const [allPlayers, allDecks, allParticipants, allGames] = await Promise.all([
    db.select().from(players).orderBy(players.createdAt),
    db.select().from(decks).orderBy(decks.createdAt),
    db.select().from(gameParticipants),
    db.select().from(games),
  ]);

  const deckGamesPlayed = new Map<string, number>();
  const deckWins = new Map<string, number>();
  for (const gp of allParticipants) {
    if (!gp.deckId) continue;
    deckGamesPlayed.set(gp.deckId, (deckGamesPlayed.get(gp.deckId) ?? 0) + 1);
  }
  for (const g of allGames) {
    if (!g.winnerDeckId) continue;
    deckWins.set(g.winnerDeckId, (deckWins.get(g.winnerDeckId) ?? 0) + 1);
  }

  const decksByPlayer = new Map<string, PlayerProfile["decks"]>();
  for (const d of allDecks) {
    const list = decksByPlayer.get(d.playerId) ?? [];
    list.push({
      ...d,
      gamesPlayed: deckGamesPlayed.get(d.id) ?? 0,
      wins: deckWins.get(d.id) ?? 0,
    });
    decksByPlayer.set(d.playerId, list);
  }

  const gamesPlayedByPlayer = new Map<string, number>();
  for (const gp of allParticipants) {
    gamesPlayedByPlayer.set(gp.playerId, (gamesPlayedByPlayer.get(gp.playerId) ?? 0) + 1);
  }

  return allPlayers.map((p) => ({
    ...p,
    decks: decksByPlayer.get(p.id) ?? [],
    gamesPlayed: gamesPlayedByPlayer.get(p.id) ?? 0,
  }));
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function createPlayer(
  name: string,
  screenName: string | null,
  email: string
): Promise<PlayerProfile & { welcomeEmailSent: boolean }> {
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !isValidEmail(trimmedEmail)) {
    throw new Error("Enter a valid email address.");
  }
  await ensureUniqueNames(name, screenName ?? null);
  const [player] = await db
    .insert(players)
    .values({ name, screenName: screenName?.trim() || null, email: trimmedEmail })
    .returning();
  const welcomeEmailSent = await sendPlayerWelcomeEmail(name, trimmedEmail);
  return { ...player, decks: [], gamesPlayed: 0, welcomeEmailSent };
}

export async function renamePlayer(
  id: string,
  name: string,
  screenName: string | null,
  email: string | null
): Promise<{ welcomeEmailSent: boolean }> {
  const trimmedEmail = email?.trim() || null;
  if (trimmedEmail && !isValidEmail(trimmedEmail)) {
    throw new Error("Enter a valid email address.");
  }
  const [existing] = await db.select().from(players).where(eq(players.id, id));
  await ensureUniqueNames(name, screenName, id);
  await db
    .update(players)
    .set({ name, screenName, email: trimmedEmail })
    .where(eq(players.id, id));

  const emailChanged = Boolean(trimmedEmail) && trimmedEmail !== existing?.email;
  const welcomeEmailSent = emailChanged ? await sendPlayerWelcomeEmail(name, trimmedEmail!) : false;
  return { welcomeEmailSent };
}

export async function deletePlayer(id: string): Promise<void> {
  try {
    await db.delete(players).where(eq(players.id, id));
  } catch (e) {
    friendlyDbError(e, "player");
  }
}

export async function createDeck(
  playerId: string,
  name: string,
  commander: string,
  colors: string,
  artCropUrl?: string | null,
  flavorText?: string | null
): Promise<Deck> {
  const [deck] = await db
    .insert(decks)
    .values({
      playerId,
      name,
      commander: commander || null,
      colors: colors || null,
      artCropUrl: artCropUrl || null,
      flavorText: flavorText || null,
    })
    .returning();
  return deck;
}

export async function updateDeck(
  deckId: string,
  name: string,
  commander: string,
  colors: string,
  artCropUrl?: string | null,
  flavorText?: string | null
): Promise<void> {
  await db
    .update(decks)
    .set({
      name,
      commander: commander || null,
      colors: colors || null,
      artCropUrl: artCropUrl || null,
      flavorText: flavorText || null,
    })
    .where(eq(decks.id, deckId));
}

export async function deleteDeck(deckId: string): Promise<void> {
  try {
    await db.delete(decks).where(eq(decks.id, deckId));
  } catch (e) {
    friendlyDbError(e, "deck");
  }
}

export type DeckPodMatchup = {
  // This deck's record specifically in games where the seated player group
  // (the exact set of players at the table right now) played together
  // before — null if that exact group has never played a recorded game.
  podRecord: { wins: number; losses: number } | null;
  // This deck's record against each other deck currently seated, counting
  // any past game where both decks were present (regardless of pod size or
  // who else was at that table).
  vsDecks: { deckId: string; deckName: string; commander: string | null; wins: number; losses: number }[];
};

export async function getDeckPodMatchup(
  deckId: string,
  podPlayerIds: string[],
  opponentDeckIds: string[]
): Promise<DeckPodMatchup> {
  const [allGames, allParticipants, opponentDecks] = await Promise.all([
    db.select().from(games),
    db.select().from(gameParticipants),
    opponentDeckIds.length > 0 ? db.select().from(decks).where(inArray(decks.id, opponentDeckIds)) : [],
  ]);

  const participantsByGame = new Map<string, typeof allParticipants>();
  for (const gp of allParticipants) {
    const list = participantsByGame.get(gp.gameId) ?? [];
    list.push(gp);
    participantsByGame.set(gp.gameId, list);
  }

  const sortedPodKey = [...podPlayerIds].sort().join("|");
  let podWins = 0;
  let podLosses = 0;
  let podGamesFound = false;

  for (const game of allGames) {
    const participants = participantsByGame.get(game.id) ?? [];
    const thisDeckParticipant = participants.find((p) => p.deckId === deckId);
    if (!thisDeckParticipant) continue;

    const gamePlayerKey = participants
      .map((p) => p.playerId)
      .sort()
      .join("|");
    if (gamePlayerKey !== sortedPodKey) continue;

    podGamesFound = true;
    if (game.winnerDeckId === deckId) podWins++;
    else podLosses++;
  }

  const vsDecks = opponentDecks.map((od) => {
    let wins = 0;
    let losses = 0;
    for (const game of allGames) {
      const participants = participantsByGame.get(game.id) ?? [];
      const hasThis = participants.some((p) => p.deckId === deckId);
      const hasOpp = participants.some((p) => p.deckId === od.id);
      if (!hasThis || !hasOpp) continue;
      if (game.winnerDeckId === deckId) wins++;
      else losses++;
    }
    return { deckId: od.id, deckName: od.name, commander: od.commander, wins, losses };
  });

  return {
    podRecord: podGamesFound ? { wins: podWins, losses: podLosses } : null,
    vsDecks,
  };
}

export type GameEventInput = {
  elapsedSeconds: number;
  // "honk" is that player pressing the horn.
  type: "change" | "eliminated" | "revived" | "turnEnded" | "honk";
  playerId: string;
  lifeDelta?: number;
  commanderDamageDelta?: number;
  poisonDelta?: number;
  radiationDelta?: number;
  eliminationReason?: EliminationReason | null;
  turnDurationSeconds?: number;
};

export type SaveGamePayload = {
  podSize: number;
  durationSeconds: number;
  winnerPlayerId: string | null;
  winnerDeckId: string | null;
  firstPlayerId: string | null;
  participants: {
    playerId: string;
    deckId: string | null;
    seatOrder: number;
    finalLife: number;
    placement: number;
    eliminationReason: EliminationReason | null;
  }[];
  damage: { fromPlayerId: string; toPlayerId: string; amount: number }[];
  events: GameEventInput[];
};

export async function saveGame(payload: SaveGamePayload): Promise<{ id: string }> {
  const game = await db.transaction(async (tx) => {
    const [game] = await tx
      .insert(games)
      .values({
        podSize: payload.podSize,
        durationSeconds: payload.durationSeconds,
        winnerPlayerId: payload.winnerPlayerId,
        winnerDeckId: payload.winnerDeckId,
        firstPlayerId: payload.firstPlayerId,
      })
      .returning();

    if (payload.participants.length > 0) {
      await tx.insert(gameParticipants).values(
        payload.participants.map((p) => ({
          gameId: game.id,
          playerId: p.playerId,
          deckId: p.deckId,
          seatOrder: p.seatOrder,
          startingLife: STARTING_LIFE,
          finalLife: p.finalLife,
          placement: p.placement,
          eliminationReason: p.eliminationReason,
        }))
      );
    }

    const damageRows = payload.damage.filter((d) => d.amount > 0);
    if (damageRows.length > 0) {
      await tx.insert(commanderDamage).values(
        damageRows.map((d) => ({
          gameId: game.id,
          dealtByPlayerId: d.fromPlayerId,
          dealtToPlayerId: d.toPlayerId,
          amount: d.amount,
        }))
      );
    }

    if (payload.events.length > 0) {
      await tx.insert(gameEvents).values(
        payload.events.map((e) => ({
          gameId: game.id,
          elapsedSeconds: e.elapsedSeconds,
          type: e.type,
          playerId: e.playerId,
          lifeDelta: e.lifeDelta ?? null,
          commanderDamageDelta: e.commanderDamageDelta ?? null,
          poisonDelta: e.poisonDelta ?? null,
          radiationDelta: e.radiationDelta ?? null,
          eliminationReason: e.eliminationReason ?? null,
          turnDurationSeconds: e.turnDurationSeconds ?? null,
        }))
      );
    }

    return game;
  });

  return { id: game.id };
}

export type PlayerStats = {
  id: string;
  name: string;
  screenName: string | null;
  gamesPlayed: number;
  wins: number;
  winRate: number;
};

export type DeckStats = {
  id: string;
  name: string;
  playerName: string;
  commander: string | null;
  gamesPlayed: number;
  wins: number;
  winRate: number;
};

export type DeckGroupMatchup = {
  key: string;
  decks: { id: string; name: string; playerName: string; wins: number }[];
  gamesPlayed: number;
};

export type PlayerGroupMatchup = {
  key: string;
  players: { id: string; name: string; screenName: string | null; wins: number }[];
  gamesPlayed: number;
};

export type FunStatEntry = { name: string; screenName: string | null };
export type FunStatRank = { rank: number; count: number; entries: FunStatEntry[] };
export type CommanderStatRank = { rank: number; count: number; commanders: string[] };
export type EliminationReasonRank = { rank: number; count: number; reasons: string[] };
export type PlacementStat = { count: number; entries: FunStatEntry[] };
export type FunStats = {
  mostScoops: FunStatRank[];
  mostLosses: FunStatRank[];
  mostPlayedCommander: CommanderStatRank[];
  mostGamesPlayed: FunStatRank[];
  eliminationReasons: EliminationReasonRank[];
  runnerUp: { secondPlace: PlacementStat; thirdPlace: PlacementStat; fourthPlace: PlacementStat };
  longestAvgGame: { name: string; screenName: string | null; avgDurationSeconds: number }[];
  firstPlayerWinRate: { wins: number; total: number; winRate: number } | null;
  biggestHit: {
    amount: number;
    hits: { type: "commanderDamage" | "combatDamage"; receiver: FunStatEntry }[];
  } | null;
  biggestTarget: FunStatRank[];
  mostHonks: FunStatRank[];
  votes: Record<VoteQuestion, FunStatRank[]>;
  totalDamage: { commanderDamage: number; combatDamage: number; poisonDamage: number };
  longestTurnEver: { durationSeconds: number; entries: FunStatEntry[] } | null;
  longestTurnAvg: FunStatRank[];
  longestTurnAvgByDeck: FunStatRank[];
  avgTurnsPerGame: number | null;
  speedDemon: FunStatRank[];
  reapersTurn: FunStatRank[];
  biggestComeback: { minLife: number; entries: FunStatEntry[] } | null;
};

// One player's after-game votes. Each comes with its own id, so sending it
// again after a dropped connection can't count it twice.
export async function saveVotes(
  gameId: string,
  votes: { id: string; question: VoteQuestion; playerId: string }[]
): Promise<void> {
  const [[game], participants] = await Promise.all([
    db.select({ durationSeconds: games.durationSeconds }).from(games).where(eq(games.id, gameId)),
    db
      .select({ playerId: gameParticipants.playerId })
      .from(gameParticipants)
      .where(eq(gameParticipants.gameId, gameId)),
  ]);
  if (!game) return;

  const rows = votes.flatMap((v) => {
    const question = VOTE_QUESTIONS.find((q) => q.key === v.question);
    if (!question || !participants.some((p) => p.playerId === v.playerId)) return [];
    return {
      id: v.id,
      gameId,
      elapsedSeconds: game.durationSeconds ?? 0,
      type: question.eventType,
      playerId: v.playerId,
    };
  });
  if (rows.length > 0) await db.insert(gameEvents).values(rows).onConflictDoNothing();
}

export type ReportingData = {
  players: PlayerStats[];
  decks: DeckStats[];
  deckMatchups: DeckGroupMatchup[];
  playerMatchups: PlayerGroupMatchup[];
  funStats: FunStats;
};

export type DateRange = { from: string; to: string };

// Counts trips around the table (rounds), not individual player turns —
// mirrors the live "Turn N" round counter: it starts at 1 and increments
// each time the turn order wraps back around to whoever went first.
// Elimination state is tracked live, in chronological order, since a player
// eliminated partway through the game was still in the rotation for earlier
// turns.
function computeRoundCounts(
  gamesList: { id: string; firstPlayerId: string | null }[],
  eventsByGame: Map<string, { type: string; playerId: string; elapsedSeconds: number }[]>,
  participantsByGame: Map<string, { playerId: string; seatOrder: number }[]>
): Map<string, number> {
  const roundCountByGame = new Map<string, number>();
  for (const game of gamesList) {
    if (!game.firstPlayerId) continue;
    const gEvents = eventsByGame.get(game.id);
    if (!gEvents) continue;
    const sorted = [...gEvents].sort((a, b) => a.elapsedSeconds - b.elapsedSeconds);
    if (!sorted.some((e) => e.type === "turnEnded")) continue;
    const seatOrder = (participantsByGame.get(game.id) ?? [])
      .slice()
      .sort((a, b) => a.seatOrder - b.seatOrder)
      .map((p) => p.playerId);

    const eliminatedLive = new Set<string>();
    let rounds = 1;
    for (const e of sorted) {
      if (e.type === "eliminated") {
        eliminatedLive.add(e.playerId);
      } else if (e.type === "revived") {
        eliminatedLive.delete(e.playerId);
      } else if (e.type === "turnEnded") {
        const idx = seatOrder.indexOf(e.playerId);
        if (idx === -1) continue;
        for (let step = 1; step <= seatOrder.length; step++) {
          const candidateId = seatOrder[(idx + step) % seatOrder.length];
          if (!eliminatedLive.has(candidateId)) {
            if (candidateId === game.firstPlayerId) rounds++;
            break;
          }
        }
      }
    }
    roundCountByGame.set(game.id, rounds);
  }
  return roundCountByGame;
}

export async function getReportingData(
  podSize?: number | null,
  dateRange?: DateRange | null
): Promise<ReportingData> {
  const [allPlayers, allDecks, allGamesRaw, allParticipantsRaw, allEventsRaw, allCommanderDamageRaw] =
    await Promise.all([
      db.select().from(players),
      db.select().from(decks),
      db.select().from(games),
      db.select().from(gameParticipants),
      db.select().from(gameEvents),
      db.select().from(commanderDamage),
    ]);

  let allGames = podSize ? allGamesRaw.filter((g) => g.podSize === podSize) : allGamesRaw;
  if (dateRange) {
    const from = new Date(dateRange.from).getTime();
    const to = new Date(dateRange.to).getTime();
    allGames = allGames.filter((g) => {
      const playedAt = g.playedAt.getTime();
      return playedAt >= from && playedAt <= to;
    });
  }
  const gameIds = new Set(allGames.map((g) => g.id));
  const allParticipants = allParticipantsRaw.filter((p) => gameIds.has(p.gameId));
  const allEvents = allEventsRaw.filter((e) => gameIds.has(e.gameId));
  const allCommanderDamage = allCommanderDamageRaw.filter((d) => gameIds.has(d.gameId));

  const decksById = new Map(allDecks.map((d) => [d.id, d]));
  const playersById = new Map(allPlayers.map((p) => [p.id, p]));

  const playerStats: PlayerStats[] = allPlayers
    .map((p) => {
      const played = allParticipants.filter((gp) => gp.playerId === p.id);
      const wins = allGames.filter((g) => g.winnerPlayerId === p.id).length;
      return {
        id: p.id,
        name: p.name,
        screenName: p.screenName,
        gamesPlayed: played.length,
        wins,
        winRate: played.length ? wins / played.length : 0,
      };
    })
    .filter((p) => p.gamesPlayed > 0)
    .sort((a, b) => b.winRate - a.winRate || b.gamesPlayed - a.gamesPlayed);

  const deckStats: DeckStats[] = allDecks
    .map((d) => {
      const played = allParticipants.filter((gp) => gp.deckId === d.id);
      const wins = allGames.filter((g) => g.winnerDeckId === d.id).length;
      return {
        id: d.id,
        name: d.name,
        playerName: playersById.get(d.playerId)?.name ?? "Unknown",
        commander: d.commander,
        gamesPlayed: played.length,
        wins,
        winRate: played.length ? wins / played.length : 0,
      };
    })
    .filter((d) => d.gamesPlayed > 0)
    .sort((a, b) => b.winRate - a.winRate || b.gamesPlayed - a.gamesPlayed);

  const deckGroupMap = new Map<string, DeckGroupMatchup>();
  for (const game of allGames) {
    const gp = allParticipants.filter((p) => p.gameId === game.id);
    const distinctDeckIds = Array.from(
      new Set(gp.map((p) => p.deckId).filter((x): x is string => Boolean(x)))
    ).sort();
    if (distinctDeckIds.length < 2) continue;
    const key = distinctDeckIds.join("|");
    let group = deckGroupMap.get(key);
    if (!group) {
      group = {
        key,
        decks: distinctDeckIds.map((id) => ({
          id,
          name: decksById.get(id)?.name ?? "Unknown deck",
          playerName: playersById.get(decksById.get(id)?.playerId ?? "")?.name ?? "",
          wins: 0,
        })),
        gamesPlayed: 0,
      };
      deckGroupMap.set(key, group);
    }
    group.gamesPlayed += 1;
    if (game.winnerDeckId) {
      const winner = group.decks.find((d) => d.id === game.winnerDeckId);
      if (winner) winner.wins += 1;
    }
  }

  const deckMatchups = Array.from(deckGroupMap.values()).sort(
    (a, b) => b.gamesPlayed - a.gamesPlayed
  );

  const groupMap = new Map<string, PlayerGroupMatchup>();
  for (const game of allGames) {
    const gp = allParticipants.filter((p) => p.gameId === game.id);
    const distinctPlayerIds = Array.from(
      new Set(gp.map((p) => p.playerId))
    ).sort();
    if (distinctPlayerIds.length < 2) continue;
    const key = distinctPlayerIds.join("|");
    let group = groupMap.get(key);
    if (!group) {
      group = {
        key,
        players: distinctPlayerIds.map((id) => ({
          id,
          name: playersById.get(id)?.name ?? "Unknown",
          screenName: playersById.get(id)?.screenName ?? null,
          wins: 0,
        })),
        gamesPlayed: 0,
      };
      groupMap.set(key, group);
    }
    group.gamesPlayed += 1;
    if (game.winnerPlayerId) {
      const winner = group.players.find((p) => p.id === game.winnerPlayerId);
      if (winner) winner.wins += 1;
    }
  }

  const playerMatchups = Array.from(groupMap.values()).sort(
    (a, b) => b.gamesPlayed - a.gamesPlayed
  );

  function topRanks(counts: Map<string, number>, topN: number): { rank: number; count: number; ids: string[] }[] {
    const distinctCounts = Array.from(new Set(counts.values()))
      .filter((c) => c > 0)
      .sort((a, b) => b - a)
      .slice(0, topN);
    return distinctCounts.map((count, i) => ({
      rank: i + 1,
      count,
      ids: Array.from(counts.entries())
        .filter(([, c]) => c === count)
        .map(([id]) => id),
    }));
  }

  function topPlayerRanks(counts: Map<string, number>, topN = 3): FunStatRank[] {
    return topRanks(counts, topN).map(({ rank, count, ids }) => ({
      rank,
      count,
      entries: ids.map((id) => {
        const p = playersById.get(id);
        return { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null };
      }),
    }));
  }

  function topDeckRanks(counts: Map<string, number>, topN = 3): FunStatRank[] {
    return topRanks(counts, topN).map(({ rank, count, ids }) => ({
      rank,
      count,
      entries: ids.map((id) => {
        const d = decksById.get(id);
        const playerName = d ? playersById.get(d.playerId)?.name ?? "Unknown" : "Unknown";
        return { name: `${d?.name ?? "Unknown deck"} (${playerName})`, screenName: null };
      }),
    }));
  }

  function bottomPlayerRanks(counts: Map<string, number>, topN = 3): FunStatRank[] {
    const distinctCounts = Array.from(new Set(counts.values()))
      .filter((c) => c > 0)
      .sort((a, b) => a - b)
      .slice(0, topN);
    return distinctCounts.map((count, i) => ({
      rank: i + 1,
      count,
      entries: Array.from(counts.entries())
        .filter(([, c]) => c === count)
        .map(([id]) => {
          const p = playersById.get(id);
          return { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null };
        }),
    }));
  }

  const scoopCounts = new Map<string, number>();
  const gamesPlayedCounts = new Map<string, number>();
  for (const gp of allParticipants) {
    gamesPlayedCounts.set(gp.playerId, (gamesPlayedCounts.get(gp.playerId) ?? 0) + 1);
    if (gp.eliminationReason === "scoop") {
      scoopCounts.set(gp.playerId, (scoopCounts.get(gp.playerId) ?? 0) + 1);
    }
  }

  const lossCounts = new Map<string, number>();
  for (const p of playerStats) {
    const losses = p.gamesPlayed - p.wins;
    if (losses > 0) lossCounts.set(p.id, losses);
  }

  const commanderCounts = new Map<string, number>();
  for (const gp of allParticipants) {
    const commander = gp.deckId ? decksById.get(gp.deckId)?.commander : null;
    if (!commander) continue;
    commanderCounts.set(commander, (commanderCounts.get(commander) ?? 0) + 1);
  }
  const mostPlayedCommander: CommanderStatRank[] = topRanks(commanderCounts, 3).map(
    ({ rank, count, ids }) => ({ rank, count, commanders: ids })
  );

  const durationByGame = new Map(
    allGames.filter((g) => g.durationSeconds != null).map((g) => [g.id, g.durationSeconds!])
  );
  const durationSumByPlayer = new Map<string, number>();
  const durationCountByPlayer = new Map<string, number>();
  for (const gp of allParticipants) {
    const duration = durationByGame.get(gp.gameId);
    if (duration == null) continue;
    durationSumByPlayer.set(gp.playerId, (durationSumByPlayer.get(gp.playerId) ?? 0) + duration);
    durationCountByPlayer.set(gp.playerId, (durationCountByPlayer.get(gp.playerId) ?? 0) + 1);
  }
  const avgByPlayer = new Map<string, number>();
  for (const [playerId, sum] of durationSumByPlayer) {
    const count = durationCountByPlayer.get(playerId) ?? 0;
    if (count === 0) continue;
    avgByPlayer.set(playerId, sum / count);
  }
  let maxAvg = -Infinity;
  for (const avg of avgByPlayer.values()) {
    if (avg > maxAvg) maxAvg = avg;
  }
  const longestAvgGame: { name: string; screenName: string | null; avgDurationSeconds: number }[] =
    avgByPlayer.size === 0
      ? []
      : Array.from(avgByPlayer.entries())
          .filter(([, avg]) => Math.abs(avg - maxAvg) < 0.001)
          .map(([playerId, avg]) => {
            const p = playersById.get(playerId);
            return {
              name: p?.name ?? "Unknown",
              screenName: p?.screenName ?? null,
              avgDurationSeconds: avg,
            };
          });

  const eliminationReasonLabels: Record<string, string> = {
    commanderDamage: "Commander Damage",
    combatDamage: "Combat Damage",
    poison: "Poison",
    scoop: "Scoop",
  };
  const eliminationReasonCounts = new Map<string, number>();
  for (const gp of allParticipants) {
    if (!gp.eliminationReason || !(gp.eliminationReason in eliminationReasonLabels)) continue;
    eliminationReasonCounts.set(
      gp.eliminationReason,
      (eliminationReasonCounts.get(gp.eliminationReason) ?? 0) + 1
    );
  }
  const eliminationReasons: EliminationReasonRank[] = topRanks(eliminationReasonCounts, 3).map(
    ({ rank, count, ids }) => ({
      rank,
      count,
      reasons: ids.map((id) => eliminationReasonLabels[id] ?? id),
    })
  );

  // "Podium, But Sad" and "Biggest Target" only make sense with 3+ players at
  // the table (in a 2-player game, 2nd place / eliminated-first is just "the
  // loser"), so both are scoped to 3+ player games regardless of the pod-size
  // filter selected above.
  const gameIds3Plus = new Set(allGames.filter((g) => g.podSize >= 3).map((g) => g.id));
  const participants3Plus = allParticipants.filter((p) => gameIds3Plus.has(p.gameId));

  function placementStat(placement: number): PlacementStat {
    const counts = new Map<string, number>();
    for (const gp of participants3Plus) {
      if (gp.placement !== placement) continue;
      counts.set(gp.playerId, (counts.get(gp.playerId) ?? 0) + 1);
    }
    const top = topRanks(counts, 1)[0];
    if (!top) return { count: 0, entries: [] };
    return {
      count: top.count,
      entries: top.ids.map((id) => {
        const p = playersById.get(id);
        return { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null };
      }),
    };
  }

  const runnerUp = {
    secondPlace: placementStat(2),
    thirdPlace: placementStat(3),
    fourthPlace: placementStat(4),
  };

  const gamesWithFirstPlayer = allGames.filter((g) => g.firstPlayerId);
  const firstPlayerWins = gamesWithFirstPlayer.filter(
    (g) => g.winnerPlayerId && g.winnerPlayerId === g.firstPlayerId
  ).length;
  const firstPlayerWinRate =
    gamesWithFirstPlayer.length > 0
      ? {
          wins: firstPlayerWins,
          total: gamesWithFirstPlayer.length,
          winRate: firstPlayerWins / gamesWithFirstPlayer.length,
        }
      : null;

  const hitCandidates: { type: "commanderDamage" | "combatDamage"; amount: number; playerId: string }[] =
    [];
  for (const e of allEvents) {
    if (e.type !== "change") continue;
    if (e.commanderDamageDelta && e.commanderDamageDelta < 0) {
      hitCandidates.push({
        type: "commanderDamage",
        amount: -e.commanderDamageDelta,
        playerId: e.playerId,
      });
    }
    if (e.lifeDelta && e.lifeDelta < 0) {
      hitCandidates.push({ type: "combatDamage", amount: -e.lifeDelta, playerId: e.playerId });
    }
  }
  let maxHitAmount = 0;
  for (const c of hitCandidates) {
    if (c.amount > maxHitAmount) maxHitAmount = c.amount;
  }
  const biggestHit =
    maxHitAmount > 0
      ? {
          amount: maxHitAmount,
          hits: hitCandidates
            .filter((c) => c.amount === maxHitAmount)
            .map((c) => {
              const p = playersById.get(c.playerId);
              return {
                type: c.type,
                receiver: { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null },
              };
            }),
        }
      : null;

  const eliminationEventsByGame = new Map<string, typeof allEvents>();
  for (const e of allEvents) {
    if (e.type !== "eliminated" || !gameIds3Plus.has(e.gameId)) continue;
    const list = eliminationEventsByGame.get(e.gameId) ?? [];
    list.push(e);
    eliminationEventsByGame.set(e.gameId, list);
  }
  const firstEliminatedCounts = new Map<string, number>();
  for (const events of eliminationEventsByGame.values()) {
    let earliest: (typeof events)[number] | null = null;
    for (const e of events) {
      if (!earliest || e.elapsedSeconds < earliest.elapsedSeconds) earliest = e;
    }
    if (earliest) {
      firstEliminatedCounts.set(earliest.playerId, (firstEliminatedCounts.get(earliest.playerId) ?? 0) + 1);
    }
  }
  const biggestTarget = topPlayerRanks(firstEliminatedCounts, 1);

  function eventCounts(type: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const e of allEvents) {
      if (e.type === type) counts.set(e.playerId, (counts.get(e.playerId) ?? 0) + 1);
    }
    return counts;
  }

  const totalCommanderDamage = allCommanderDamage.reduce((sum, d) => sum + d.amount, 0);
  const totalCombatDamage = allEvents.reduce(
    (sum, e) => sum + (e.type === "change" && e.lifeDelta && e.lifeDelta < 0 ? -e.lifeDelta : 0),
    0
  );
  const totalPoisonDamage = allEvents.reduce(
    (sum, e) => sum + (e.type === "change" && e.poisonDelta && e.poisonDelta > 0 ? e.poisonDelta : 0),
    0
  );
  const totalDamage = {
    commanderDamage: totalCommanderDamage,
    combatDamage: totalCombatDamage,
    poisonDamage: totalPoisonDamage,
  };

  const turnEndedEvents = allEvents.filter(
    (e) => e.type === "turnEnded" && e.turnDurationSeconds != null
  );

  let maxTurnDuration = 0;
  for (const e of turnEndedEvents) {
    if ((e.turnDurationSeconds ?? 0) > maxTurnDuration) maxTurnDuration = e.turnDurationSeconds ?? 0;
  }
  const longestTurnEver =
    maxTurnDuration > 0
      ? {
          durationSeconds: maxTurnDuration,
          entries: Array.from(
            new Set(
              turnEndedEvents
                .filter((e) => e.turnDurationSeconds === maxTurnDuration)
                .map((e) => e.playerId)
            )
          ).map((playerId) => {
            const p = playersById.get(playerId);
            return { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null };
          }),
        }
      : null;

  const turnTotalsByPlayer = new Map<string, { total: number; count: number }>();
  for (const e of turnEndedEvents) {
    const stat = turnTotalsByPlayer.get(e.playerId) ?? { total: 0, count: 0 };
    stat.total += e.turnDurationSeconds ?? 0;
    stat.count += 1;
    turnTotalsByPlayer.set(e.playerId, stat);
  }
  const turnAvgByPlayer = new Map<string, number>();
  for (const [playerId, stat] of turnTotalsByPlayer) {
    turnAvgByPlayer.set(playerId, stat.total / stat.count);
  }
  const longestTurnAvg = topPlayerRanks(turnAvgByPlayer, 3);

  const speedDemon = bottomPlayerRanks(turnAvgByPlayer, 3);

  // Turns are logged against a player, not a deck, so route each turnEnded
  // event through that player's participant row for the SAME game to find
  // which deck they were actually piloting at the time.
  const deckIdByGameAndPlayer = new Map<string, string>();
  for (const gp of allParticipants) {
    if (!gp.deckId) continue;
    deckIdByGameAndPlayer.set(`${gp.gameId}|${gp.playerId}`, gp.deckId);
  }
  const turnTotalsByDeck = new Map<string, { total: number; count: number }>();
  for (const e of turnEndedEvents) {
    const deckId = deckIdByGameAndPlayer.get(`${e.gameId}|${e.playerId}`);
    if (!deckId) continue;
    const stat = turnTotalsByDeck.get(deckId) ?? { total: 0, count: 0 };
    stat.total += e.turnDurationSeconds ?? 0;
    stat.count += 1;
    turnTotalsByDeck.set(deckId, stat);
  }
  const turnAvgByDeck = new Map<string, number>();
  for (const [deckId, stat] of turnTotalsByDeck) {
    turnAvgByDeck.set(deckId, stat.total / stat.count);
  }
  const longestTurnAvgByDeck = topDeckRanks(turnAvgByDeck, 3);

  const eventsByGameAll = new Map<string, typeof allEvents>();
  for (const e of allEvents) {
    const list = eventsByGameAll.get(e.gameId) ?? [];
    list.push(e);
    eventsByGameAll.set(e.gameId, list);
  }
  const participantsByGameSeated = new Map<string, typeof allParticipants>();
  for (const p of allParticipants) {
    const list = participantsByGameSeated.get(p.gameId) ?? [];
    list.push(p);
    participantsByGameSeated.set(p.gameId, list);
  }
  for (const list of participantsByGameSeated.values()) {
    list.sort((a, b) => a.seatOrder - b.seatOrder);
  }

  const roundCountByGame = computeRoundCounts(allGames, eventsByGameAll, participantsByGameSeated);
  const gamesWithRoundData = Array.from(roundCountByGame.values());
  const avgTurnsPerGame =
    gamesWithRoundData.length > 0
      ? gamesWithRoundData.reduce((sum, c) => sum + c, 0) / gamesWithRoundData.length
      : null;

  const reaperCounts = new Map<string, number>();
  for (const [gameId, gEvents] of eventsByGameAll) {
    const sorted = [...gEvents].sort((a, b) => a.elapsedSeconds - b.elapsedSeconds);
    const turnEnds = sorted.filter((e) => e.type === "turnEnded");
    if (turnEnds.length === 0) continue;
    const eliminations = sorted.filter((e) => e.type === "eliminated");
    if (eliminations.length === 0) continue;
    const seated = participantsByGameSeated.get(gameId) ?? [];

    for (const elim of eliminations) {
      const owner = turnEnds.find((te) => te.elapsedSeconds >= elim.elapsedSeconds);
      let holderId: string | null = null;
      if (owner) {
        holderId = owner.playerId;
      } else {
        const last = turnEnds[turnEnds.length - 1];
        const idx = seated.findIndex((p) => p.playerId === last.playerId);
        if (idx !== -1) {
          for (let step = 1; step <= seated.length; step++) {
            const candidate = seated[(idx + step) % seated.length];
            if (!candidate.eliminationReason) {
              holderId = candidate.playerId;
              break;
            }
          }
        }
        if (!holderId) holderId = last.playerId;
      }
      if (holderId) {
        reaperCounts.set(holderId, (reaperCounts.get(holderId) ?? 0) + 1);
      }
    }
  }
  const reapersTurn = topPlayerRanks(reaperCounts, 3);

  let biggestComeback: { minLife: number; entries: FunStatEntry[] } | null = null;
  {
    const minLifeByGame = new Map<string, number>();
    for (const game of allGames) {
      if (!game.winnerPlayerId) continue;
      const winnerEvents = (eventsByGameAll.get(game.id) ?? [])
        .filter((e) => e.playerId === game.winnerPlayerId && e.type === "change")
        .sort((a, b) => a.elapsedSeconds - b.elapsedSeconds);
      let life = STARTING_LIFE;
      let minLife = STARTING_LIFE;
      for (const e of winnerEvents) {
        life += (e.lifeDelta ?? 0) + (e.commanderDamageDelta ?? 0);
        if (life < minLife) minLife = life;
      }
      if (minLife < STARTING_LIFE) {
        minLifeByGame.set(game.id, minLife);
      }
    }
    if (minLifeByGame.size > 0) {
      const lowest = Math.min(...minLifeByGame.values());
      const gamesById = new Map(allGames.map((g) => [g.id, g]));
      const winnerIds = Array.from(
        new Set(
          Array.from(minLifeByGame.entries())
            .filter(([, ml]) => ml === lowest)
            .map(([gameId]) => gamesById.get(gameId)?.winnerPlayerId)
            .filter((x): x is string => Boolean(x))
        )
      );
      biggestComeback = {
        minLife: lowest,
        entries: winnerIds.map((playerId) => {
          const p = playersById.get(playerId);
          return { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null };
        }),
      };
    }
  }

  const funStats: FunStats = {
    mostScoops: topPlayerRanks(scoopCounts),
    mostLosses: topPlayerRanks(lossCounts),
    mostPlayedCommander,
    mostGamesPlayed: topPlayerRanks(gamesPlayedCounts),
    eliminationReasons,
    runnerUp,
    longestAvgGame,
    firstPlayerWinRate,
    biggestHit,
    biggestTarget,
    mostHonks: topPlayerRanks(eventCounts("honk")),
    votes: { hated: topPlayerRanks(eventCounts("voteHated")), best: topPlayerRanks(eventCounts("voteBest")) },
    totalDamage,
    longestTurnEver,
    longestTurnAvg,
    longestTurnAvgByDeck,
    avgTurnsPerGame,
    speedDemon,
    reapersTurn,
    biggestComeback,
  };

  return { players: playerStats, decks: deckStats, deckMatchups, playerMatchups, funStats };
}

export type PlayerGameHistoryEntry = {
  gameId: string;
  playedAt: string;
  durationSeconds: number | null;
  podSize: number;
  placement: number | null;
  won: boolean;
  eliminationReason: EliminationReason | null;
  deckName: string | null;
  commander: string | null;
};

export async function getPlayerGameHistory(playerId: string): Promise<PlayerGameHistoryEntry[]> {
  const rows = await db
    .select({
      gameId: gameParticipants.gameId,
      placement: gameParticipants.placement,
      deckId: gameParticipants.deckId,
      eliminationReason: gameParticipants.eliminationReason,
      playedAt: games.playedAt,
      durationSeconds: games.durationSeconds,
      podSize: games.podSize,
      winnerPlayerId: games.winnerPlayerId,
    })
    .from(gameParticipants)
    .innerJoin(games, eq(gameParticipants.gameId, games.id))
    .where(eq(gameParticipants.playerId, playerId))
    .orderBy(desc(games.playedAt));

  const deckIds = rows.map((r) => r.deckId).filter((x): x is string => Boolean(x));
  const deckRows = deckIds.length
    ? await db.select().from(decks).where(inArray(decks.id, deckIds))
    : [];
  const decksById = new Map(deckRows.map((d) => [d.id, d]));

  return rows.map((r) => {
    const deck = r.deckId ? decksById.get(r.deckId) : undefined;
    return {
      gameId: r.gameId,
      playedAt: r.playedAt.toISOString(),
      durationSeconds: r.durationSeconds,
      podSize: r.podSize,
      placement: r.placement,
      won: r.winnerPlayerId === playerId,
      eliminationReason: r.eliminationReason as EliminationReason | null,
      deckName: deck?.name ?? null,
      commander: deck?.commander ?? null,
    };
  });
}

export type GameDetailParticipant = {
  playerId: string;
  playerName: string;
  playerScreenName: string | null;
  deckName: string | null;
  commander: string | null;
  placement: number | null;
  finalLife: number | null;
  eliminationReason: EliminationReason | null;
  won: boolean;
  totalTurnSeconds: number;
  turnsPlayed: number;
};

export type GameDetail = {
  gameId: string;
  playedAt: string;
  podSize: number;
  durationSeconds: number | null;
  firstPlayerName: string | null;
  firstPlayerScreenName: string | null;
  participants: GameDetailParticipant[];
};

export async function getGameDetail(gameId: string): Promise<GameDetail | null> {
  const [game] = await db.select().from(games).where(eq(games.id, gameId));
  if (!game) return null;

  const participantRows = await db
    .select()
    .from(gameParticipants)
    .where(eq(gameParticipants.gameId, gameId));

  const playerIds = participantRows.map((p) => p.playerId);
  const deckIds = participantRows.map((p) => p.deckId).filter((x): x is string => Boolean(x));

  const [playerRows, deckRows] = await Promise.all([
    playerIds.length ? db.select().from(players).where(inArray(players.id, playerIds)) : [],
    deckIds.length ? db.select().from(decks).where(inArray(decks.id, deckIds)) : [],
  ]);

  const playersById = new Map(playerRows.map((p) => [p.id, p]));
  const decksById = new Map(deckRows.map((d) => [d.id, d]));

  const turnEventRows = await db
    .select()
    .from(gameEvents)
    .where(and(eq(gameEvents.gameId, gameId), eq(gameEvents.type, "turnEnded")));
  const turnStatsByPlayer = new Map<string, { totalTurnSeconds: number; turnsPlayed: number }>();
  for (const e of turnEventRows) {
    const stat = turnStatsByPlayer.get(e.playerId) ?? { totalTurnSeconds: 0, turnsPlayed: 0 };
    stat.totalTurnSeconds += e.turnDurationSeconds ?? 0;
    stat.turnsPlayed += 1;
    turnStatsByPlayer.set(e.playerId, stat);
  }

  const participants: GameDetailParticipant[] = participantRows
    .map((p) => {
      const deck = p.deckId ? decksById.get(p.deckId) : undefined;
      const turnStat = turnStatsByPlayer.get(p.playerId);
      return {
        playerId: p.playerId,
        playerName: playersById.get(p.playerId)?.name ?? "Unknown",
        playerScreenName: playersById.get(p.playerId)?.screenName ?? null,
        deckName: deck?.name ?? null,
        commander: deck?.commander ?? null,
        placement: p.placement,
        finalLife: p.finalLife,
        eliminationReason: p.eliminationReason as EliminationReason | null,
        won: game.winnerPlayerId === p.playerId,
        totalTurnSeconds: turnStat?.totalTurnSeconds ?? 0,
        turnsPlayed: turnStat?.turnsPlayed ?? 0,
      };
    })
    .sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));

  const firstPlayer = game.firstPlayerId ? playersById.get(game.firstPlayerId) : undefined;

  return {
    gameId: game.id,
    playedAt: game.playedAt.toISOString(),
    podSize: game.podSize,
    durationSeconds: game.durationSeconds,
    firstPlayerName: firstPlayer?.name ?? null,
    firstPlayerScreenName: firstPlayer?.screenName ?? null,
    participants,
  };
}

export type GamePlayByPlayEntry = {
  id: string;
  elapsedSeconds: number;
  type: "change" | "eliminated" | "revived" | "turnEnded";
  playerId: string;
  playerName: string;
  playerScreenName: string | null;
  lifeDelta: number | null;
  commanderDamageDelta: number | null;
  poisonDelta: number | null;
  radiationDelta: number | null;
  eliminationReason: EliminationReason | null;
  turnDurationSeconds: number | null;
};

export type PlayByPlayTurnBracket = {
  turnPlayerId: string;
  turnPlayerName: string;
  turnPlayerScreenName: string | null;
  durationSeconds: number | null;
  entries: GamePlayByPlayEntry[];
};

export type GamePlayByPlay = {
  hasTurnData: boolean;
  brackets: PlayByPlayTurnBracket[];
  flatEntries: GamePlayByPlayEntry[];
};

const PLAY_TYPES = ["change", "eliminated", "revived", "turnEnded"];

export async function getGamePlayByPlay(gameId: string): Promise<GamePlayByPlay> {
  const [allRows, participantRows] = await Promise.all([
    db.select().from(gameEvents).where(eq(gameEvents.gameId, gameId)).orderBy(gameEvents.elapsedSeconds),
    db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.gameId, gameId))
      .orderBy(gameParticipants.seatOrder),
  ]);

  // Honks and votes aren't plays; they only count toward Fun Stats.
  const rows = allRows.filter((r) => PLAY_TYPES.includes(r.type));
  const playerIds = Array.from(
    new Set([...rows.map((r) => r.playerId), ...participantRows.map((p) => p.playerId)])
  );
  const playerRows = playerIds.length
    ? await db.select().from(players).where(inArray(players.id, playerIds))
    : [];
  const playersById = new Map(playerRows.map((p) => [p.id, p]));

  const flatEntries: GamePlayByPlayEntry[] = rows.map((r) => ({
    id: r.id,
    elapsedSeconds: r.elapsedSeconds,
    type: r.type as "change" | "eliminated" | "revived" | "turnEnded",
    playerId: r.playerId,
    playerName: playersById.get(r.playerId)?.name ?? "Unknown",
    playerScreenName: playersById.get(r.playerId)?.screenName ?? null,
    lifeDelta: r.lifeDelta,
    commanderDamageDelta: r.commanderDamageDelta,
    poisonDelta: r.poisonDelta,
    radiationDelta: r.radiationDelta,
    eliminationReason: r.eliminationReason as EliminationReason | null,
    turnDurationSeconds: r.turnDurationSeconds,
  }));

  const turnEndedEntries = flatEntries.filter((e) => e.type === "turnEnded");
  const hasTurnData = turnEndedEntries.length > 0;

  const brackets: PlayByPlayTurnBracket[] = [];
  if (hasTurnData) {
    let buffer: GamePlayByPlayEntry[] = [];
    for (const entry of flatEntries) {
      if (entry.type === "turnEnded") {
        brackets.push({
          turnPlayerId: entry.playerId,
          turnPlayerName: entry.playerName,
          turnPlayerScreenName: entry.playerScreenName,
          durationSeconds: entry.turnDurationSeconds,
          entries: buffer,
        });
        buffer = [];
      } else {
        buffer.push(entry);
      }
    }
    if (buffer.length > 0) {
      const lastTurnPlayerId = turnEndedEntries[turnEndedEntries.length - 1].playerId;
      const idx = participantRows.findIndex((p) => p.playerId === lastTurnPlayerId);
      let nextPlayerId: string | null = null;
      if (idx === -1) {
        nextPlayerId = participantRows.find((p) => !p.eliminationReason)?.playerId ?? null;
      } else {
        for (let step = 1; step <= participantRows.length; step++) {
          const candidate = participantRows[(idx + step) % participantRows.length];
          if (!candidate.eliminationReason) {
            nextPlayerId = candidate.playerId;
            break;
          }
        }
      }
      const turnPlayerId = nextPlayerId ?? lastTurnPlayerId;
      brackets.push({
        turnPlayerId,
        turnPlayerName: playersById.get(turnPlayerId)?.name ?? "Unknown",
        turnPlayerScreenName: playersById.get(turnPlayerId)?.screenName ?? null,
        durationSeconds: null,
        entries: buffer,
      });
    }
  }

  return { hasTurnData, brackets, flatEntries };
}

export type LifeChartPoint = { elapsedSeconds: number; life: number };
export type LifeChartSeries = {
  playerId: string;
  playerName: string;
  playerScreenName: string | null;
  points: LifeChartPoint[];
  eliminatedAt: { elapsedSeconds: number; life: number; reason: EliminationReason | null } | null;
};
export type GameLifeChart = {
  durationSeconds: number;
  hasData: boolean;
  winnerPlayerId: string | null;
  series: LifeChartSeries[];
};

export async function getGameLifeChart(gameId: string): Promise<GameLifeChart | null> {
  const [game] = await db.select().from(games).where(eq(games.id, gameId));
  if (!game) return null;

  const [participantRows, eventRows] = await Promise.all([
    db
      .select()
      .from(gameParticipants)
      .where(eq(gameParticipants.gameId, gameId))
      .orderBy(gameParticipants.seatOrder),
    db.select().from(gameEvents).where(eq(gameEvents.gameId, gameId)).orderBy(gameEvents.elapsedSeconds),
  ]);

  const playerIds = participantRows.map((p) => p.playerId);
  const playerRows = playerIds.length
    ? await db.select().from(players).where(inArray(players.id, playerIds))
    : [];
  const playersById = new Map(playerRows.map((p) => [p.id, p]));

  const durationSeconds = game.durationSeconds ?? 0;
  const hasData = eventRows.some((e) => e.type === "change" || e.type === "eliminated");

  const series: LifeChartSeries[] = participantRows.map((p) => {
    const player = playersById.get(p.playerId);
    return {
      playerId: p.playerId,
      playerName: player?.name ?? "Unknown",
      playerScreenName: player?.screenName ?? null,
      points: [{ elapsedSeconds: 0, life: STARTING_LIFE }],
      eliminatedAt: null,
    };
  });
  const seriesByPlayer = new Map(series.map((s) => [s.playerId, s]));
  const lifeByPlayer = new Map(participantRows.map((p) => [p.playerId, STARTING_LIFE]));
  const eliminatedSet = new Set<string>();

  for (const e of eventRows) {
    const s = seriesByPlayer.get(e.playerId);
    if (!s) continue;

    if (e.type === "change") {
      if (eliminatedSet.has(e.playerId)) continue;
      const delta = (e.lifeDelta ?? 0) + (e.commanderDamageDelta ?? 0);
      if (delta === 0) continue;
      const life = (lifeByPlayer.get(e.playerId) ?? STARTING_LIFE) + delta;
      lifeByPlayer.set(e.playerId, life);
      s.points.push({ elapsedSeconds: e.elapsedSeconds, life });
    } else if (e.type === "eliminated") {
      const life = lifeByPlayer.get(e.playerId) ?? STARTING_LIFE;
      s.points.push({ elapsedSeconds: e.elapsedSeconds, life });
      s.eliminatedAt = {
        elapsedSeconds: e.elapsedSeconds,
        life,
        reason: e.eliminationReason as EliminationReason | null,
      };
      eliminatedSet.add(e.playerId);
    } else if (e.type === "revived") {
      eliminatedSet.delete(e.playerId);
      s.eliminatedAt = null;
      const life = lifeByPlayer.get(e.playerId) ?? STARTING_LIFE;
      s.points.push({ elapsedSeconds: e.elapsedSeconds, life });
    }
  }

  for (const s of series) {
    if (!eliminatedSet.has(s.playerId)) {
      const life = lifeByPlayer.get(s.playerId) ?? STARTING_LIFE;
      const last = s.points[s.points.length - 1];
      if (last.elapsedSeconds < durationSeconds) {
        s.points.push({ elapsedSeconds: durationSeconds, life });
      }
    }
  }

  return { durationSeconds, hasData, winnerPlayerId: game.winnerPlayerId, series };
}

export type GameHistoryEntry = {
  gameId: string;
  playedAt: string;
  podSize: number;
  durationSeconds: number | null;
  winnerName: string | null;
  winnerScreenName: string | null;
  turnCount: number | null;
};

export async function getGameHistory(
  podSize?: number | null,
  dateRange?: DateRange | null
): Promise<GameHistoryEntry[]> {
  const allGames = await db.select().from(games).orderBy(desc(games.playedAt));

  let filtered = podSize ? allGames.filter((g) => g.podSize === podSize) : allGames;
  if (dateRange) {
    const from = new Date(dateRange.from).getTime();
    const to = new Date(dateRange.to).getTime();
    filtered = filtered.filter((g) => {
      const playedAt = g.playedAt.getTime();
      return playedAt >= from && playedAt <= to;
    });
  }

  const winnerIds = filtered.map((g) => g.winnerPlayerId).filter((x): x is string => Boolean(x));
  const gameIds = filtered.map((g) => g.id);
  const [winnerRows, roundEvents, roundParticipants] = await Promise.all([
    winnerIds.length ? db.select().from(players).where(inArray(players.id, winnerIds)) : [],
    gameIds.length
      ? db
          .select()
          .from(gameEvents)
          .where(
            and(
              inArray(gameEvents.gameId, gameIds),
              inArray(gameEvents.type, ["turnEnded", "eliminated", "revived"])
            )
          )
      : [],
    gameIds.length
      ? db.select().from(gameParticipants).where(inArray(gameParticipants.gameId, gameIds))
      : [],
  ]);
  const winnersById = new Map(winnerRows.map((p) => [p.id, p]));

  const eventsByGame = new Map<string, typeof roundEvents>();
  for (const e of roundEvents) {
    const list = eventsByGame.get(e.gameId) ?? [];
    list.push(e);
    eventsByGame.set(e.gameId, list);
  }
  const participantsByGame = new Map<string, typeof roundParticipants>();
  for (const p of roundParticipants) {
    const list = participantsByGame.get(p.gameId) ?? [];
    list.push(p);
    participantsByGame.set(p.gameId, list);
  }
  const roundCountByGame = computeRoundCounts(filtered, eventsByGame, participantsByGame);

  return filtered.map((g) => ({
    gameId: g.id,
    playedAt: g.playedAt.toISOString(),
    podSize: g.podSize,
    durationSeconds: g.durationSeconds,
    winnerName: g.winnerPlayerId ? winnersById.get(g.winnerPlayerId)?.name ?? null : null,
    winnerScreenName: g.winnerPlayerId ? winnersById.get(g.winnerPlayerId)?.screenName ?? null : null,
    turnCount: roundCountByGame.get(g.id) ?? null,
  }));
}
