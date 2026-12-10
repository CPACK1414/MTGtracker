import { db } from "@/db";
import {
  commanderDamage,
  decks,
  gameEvents,
  gameParticipants,
  games,
  players,
  tournamentPodParticipants,
  tournamentPods,
  tournaments,
} from "@/db/schema";
import { STARTING_LIFE } from "@/lib/types";
import { isInWrappedSeason, WRAPPED_TIME_ZONE, wrappedSeasonEnd } from "@/lib/wrappedSeason";

// Under this many games, the full set of cards is mostly empty, so these
// players get the shorter version.
export const WRAPPED_FULL_MIN_GAMES = 5;

export type WrappedPerson = { name: string; screenName: string | null };

export type WrappedCommander = {
  deckId: string;
  deckName: string;
  commander: string | null;
  artCropUrl: string | null;
  colors: string | null;
  games: number;
  wins: number;
};

export type WrappedRank = { rank: number; of: number };

export type WrappedData = {
  year: number;
  periodLabel: string;
  player: { id: string; name: string; screenName: string | null };
  short: boolean;
  gamesPlayed: number;
  secondsPlayed: number;
  wins: number;
  winRate: number;
  placements: { place: number; count: number }[];
  gamesRank: WrappedRank;
  winsRank: WrappedRank;
  topCommanders: WrappedCommander[];
  colors: { color: string; games: number }[];
  identityLabel: string | null;
  commanderDamageDealt: number;
  favoriteTarget: { player: WrappedPerson; damage: number } | null;
  nemesis: { player: WrappedPerson; damage: number } | null;
  rival: { player: WrappedPerson; games: number; myWins: number; theirWins: number } | null;
  turns: { avgSeconds: number; longestSeconds: number; speedRank: WrappedRank } | null;
  deaths: { reason: string; count: number }[];
  scoops: number;
  closestCall: { minLife: number; dateLabel: string } | null;
  longestGame: { seconds: number; dateLabel: string } | null;
  busiestNight: { dateLabel: string; games: number } | null;
  favoriteMonth: { monthLabel: string; games: number } | null;
  firstPlayer: { gamesFirst: number; winsFirst: number };
  tournaments: { played: number; won: number };
  personality: { title: string; blurb: string };
  table: {
    totalGames: number;
    totalSeconds: number;
    players: number;
    topCommander: { name: string; artCropUrl: string | null; games: number } | null;
    mostWins: { player: WrappedPerson; wins: number } | null;
  };
};

const COLOR_ORDER = ["W", "U", "B", "R", "G"];

const GUILDS: Record<string, string> = {
  WU: "Azorius",
  UB: "Dimir",
  BR: "Rakdos",
  RG: "Gruul",
  WG: "Selesnya",
  WB: "Orzhov",
  UR: "Izzet",
  BG: "Golgari",
  WR: "Boros",
  UG: "Simic",
};

const MONO: Record<string, string> = {
  W: "mono-white",
  U: "mono-blue",
  B: "mono-black",
  R: "mono-red",
  G: "mono-green",
};

const DEATH_LABELS: Record<string, string> = {
  commanderDamage: "Commander damage",
  combatDamage: "Combat damage",
  poison: "Poison",
  scoop: "Scooped",
  // Games from before elimination reasons existed recorded a bare "dead".
  dead: "Eliminated",
};

function denverParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: WRAPPED_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { year: get("year"), month: get("month"), day: get("day") };
}

function dateLabel(d: Date, withYear = false): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: WRAPPED_TIME_ZONE,
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(d);
}

// Competition ranking (ties share a rank): rank = 1 + how many players beat you.
function rankOf(values: Map<string, number>, id: string, higherIsBetter = true): WrappedRank {
  const mine = values.get(id);
  if (mine == null) return { rank: values.size, of: values.size };
  let better = 0;
  for (const v of values.values()) {
    if (higherIsBetter ? v > mine : v < mine) better++;
  }
  return { rank: better + 1, of: values.size };
}

function person(p: { name: string; screenName: string | null } | undefined): WrappedPerson {
  return { name: p?.name ?? "Unknown", screenName: p?.screenName ?? null };
}

function argMax(counts: Map<string, number>): [string, number] | null {
  let best: [string, number] | null = null;
  for (const entry of counts) {
    if (!best || entry[1] > best[1]) best = entry;
  }
  return best;
}

export async function getWrapped(playerId: string, year: number): Promise<WrappedData | null> {
  const [allPlayers, allDecks, allGamesRaw, allParticipantsRaw, allEventsRaw, allDamageRaw, allTournaments, allPods, allPodParticipants] =
    await Promise.all([
      db.select().from(players),
      db.select().from(decks),
      db.select().from(games),
      db.select().from(gameParticipants),
      db.select().from(gameEvents),
      db.select().from(commanderDamage),
      db.select().from(tournaments),
      db.select().from(tournamentPods),
      db.select().from(tournamentPodParticipants),
    ]);

  const me = allPlayers.find((p) => p.id === playerId);
  if (!me) return null;

  const seasonGames = allGamesRaw.filter((g) => isInWrappedSeason(g.playedAt, year));
  const seasonGameIds = new Set(seasonGames.map((g) => g.id));
  const participants = allParticipantsRaw.filter((p) => seasonGameIds.has(p.gameId));
  const events = allEventsRaw.filter((e) => seasonGameIds.has(e.gameId));
  const damage = allDamageRaw.filter((d) => seasonGameIds.has(d.gameId));

  const playersById = new Map(allPlayers.map((p) => [p.id, p]));
  const decksById = new Map(allDecks.map((d) => [d.id, d]));
  const gamesById = new Map(seasonGames.map((g) => [g.id, g]));

  const participantsByGame = new Map<string, typeof participants>();
  for (const p of participants) {
    const list = participantsByGame.get(p.gameId) ?? [];
    list.push(p);
    participantsByGame.set(p.gameId, list);
  }

  const myParticipations = participants.filter((p) => p.playerId === playerId);
  const myGameIds = new Set(myParticipations.map((p) => p.gameId));
  const myGames = seasonGames.filter((g) => myGameIds.has(g.id));

  // Group-wide totals, used for ranks and the "table's year" card.
  const gamesByPlayer = new Map<string, number>();
  for (const p of participants) gamesByPlayer.set(p.playerId, (gamesByPlayer.get(p.playerId) ?? 0) + 1);
  const winsByPlayer = new Map<string, number>();
  for (const id of gamesByPlayer.keys()) winsByPlayer.set(id, 0);
  for (const g of seasonGames) {
    if (g.winnerPlayerId) winsByPlayer.set(g.winnerPlayerId, (winsByPlayer.get(g.winnerPlayerId) ?? 0) + 1);
  }

  const wins = myGames.filter((g) => g.winnerPlayerId === playerId).length;
  const secondsPlayed = myGames.reduce((sum, g) => sum + (g.durationSeconds ?? 0), 0);

  const placementCounts = new Map<number, number>();
  for (const p of myParticipations) {
    if (p.placement) placementCounts.set(p.placement, (placementCounts.get(p.placement) ?? 0) + 1);
  }
  const placements = Array.from(placementCounts.entries())
    .map(([place, count]) => ({ place, count }))
    .sort((a, b) => a.place - b.place);

  // Commanders.
  const deckGames = new Map<string, { games: number; wins: number }>();
  for (const p of myParticipations) {
    if (!p.deckId) continue;
    const stat = deckGames.get(p.deckId) ?? { games: 0, wins: 0 };
    stat.games += 1;
    if (gamesById.get(p.gameId)?.winnerDeckId === p.deckId) stat.wins += 1;
    deckGames.set(p.deckId, stat);
  }
  const topCommanders: WrappedCommander[] = Array.from(deckGames.entries())
    .map(([deckId, stat]) => {
      const d = decksById.get(deckId);
      return {
        deckId,
        deckName: d?.name ?? "Unknown deck",
        commander: d?.commander ?? null,
        artCropUrl: d?.artCropUrl ?? null,
        colors: d?.colors ?? null,
        games: stat.games,
        wins: stat.wins,
      };
    })
    .sort((a, b) => b.games - a.games || b.wins - a.wins)
    .slice(0, 5);

  // Colors, weighted by how many games each deck was played.
  const colorCounts = new Map<string, number>();
  for (const p of myParticipations) {
    const colors = p.deckId ? decksById.get(p.deckId)?.colors : null;
    if (!colors) continue;
    for (const c of new Set(colors.toUpperCase().split(""))) {
      if (COLOR_ORDER.includes(c)) colorCounts.set(c, (colorCounts.get(c) ?? 0) + 1);
    }
  }
  const colors = Array.from(colorCounts.entries())
    .map(([color, n]) => ({ color, games: n }))
    .sort((a, b) => b.games - a.games || COLOR_ORDER.indexOf(a.color) - COLOR_ORDER.indexOf(b.color));
  let identityLabel: string | null = null;
  if (colors.length > 0) {
    const [first, second] = colors;
    if (second && second.games >= first.games * 0.6) {
      const key = [first.color, second.color].sort((a, b) => COLOR_ORDER.indexOf(a) - COLOR_ORDER.indexOf(b)).join("");
      identityLabel = GUILDS[key] ? `${GUILDS[key]} mage` : null;
    }
    identityLabel ??= `${MONO[first.color]} mage`;
  }

  // Commander damage — the only damage the app attributes to a source.
  const dealtByPlayer = new Map<string, number>();
  const dealtToByMe = new Map<string, number>();
  const takenByMeFrom = new Map<string, number>();
  for (const d of damage) {
    dealtByPlayer.set(d.dealtByPlayerId, (dealtByPlayer.get(d.dealtByPlayerId) ?? 0) + d.amount);
    if (d.dealtByPlayerId === playerId) {
      dealtToByMe.set(d.dealtToPlayerId, (dealtToByMe.get(d.dealtToPlayerId) ?? 0) + d.amount);
    }
    if (d.dealtToPlayerId === playerId) {
      takenByMeFrom.set(d.dealtByPlayerId, (takenByMeFrom.get(d.dealtByPlayerId) ?? 0) + d.amount);
    }
  }
  const commanderDamageDealt = dealtByPlayer.get(playerId) ?? 0;
  const topTarget = argMax(dealtToByMe);
  const topNemesis = argMax(takenByMeFrom);

  // Rival: the opponent you shared the most games with.
  const shared = new Map<string, { games: number; myWins: number; theirWins: number }>();
  for (const g of myGames) {
    for (const p of participantsByGame.get(g.id) ?? []) {
      if (p.playerId === playerId) continue;
      const stat = shared.get(p.playerId) ?? { games: 0, myWins: 0, theirWins: 0 };
      stat.games += 1;
      if (g.winnerPlayerId === playerId) stat.myWins += 1;
      if (g.winnerPlayerId === p.playerId) stat.theirWins += 1;
      shared.set(p.playerId, stat);
    }
  }
  let rival: WrappedData["rival"] = null;
  for (const [id, stat] of shared) {
    const closeness = Math.abs(stat.myWins - stat.theirWins);
    if (
      !rival ||
      stat.games > rival.games ||
      (stat.games === rival.games && closeness < Math.abs(rival.myWins - rival.theirWins))
    ) {
      rival = { player: person(playersById.get(id)), ...stat };
    }
  }

  // Turn speed.
  const turnTotals = new Map<string, { total: number; count: number; longest: number }>();
  for (const e of events) {
    if (e.type !== "turnEnded" || e.turnDurationSeconds == null) continue;
    const stat = turnTotals.get(e.playerId) ?? { total: 0, count: 0, longest: 0 };
    stat.total += e.turnDurationSeconds;
    stat.count += 1;
    stat.longest = Math.max(stat.longest, e.turnDurationSeconds);
    turnTotals.set(e.playerId, stat);
  }
  const avgTurnByPlayer = new Map<string, number>();
  for (const [id, stat] of turnTotals) avgTurnByPlayer.set(id, stat.total / stat.count);
  const myTurns = turnTotals.get(playerId);
  const turns = myTurns
    ? {
        avgSeconds: myTurns.total / myTurns.count,
        longestSeconds: myTurns.longest,
        speedRank: rankOf(avgTurnByPlayer, playerId, false),
      }
    : null;

  // How you died.
  const deathCounts = new Map<string, number>();
  for (const p of myParticipations) {
    if (!p.eliminationReason) continue;
    deathCounts.set(p.eliminationReason, (deathCounts.get(p.eliminationReason) ?? 0) + 1);
  }
  const deaths = Array.from(deathCounts.entries())
    .map(([reason, count]) => ({ reason: DEATH_LABELS[reason] ?? reason, count }))
    .sort((a, b) => b.count - a.count);
  const scoops = deathCounts.get("scoop") ?? 0;

  // Closest call: the lowest life you were at in a game you went on to win.
  let closestCall: WrappedData["closestCall"] = null;
  for (const g of myGames) {
    if (g.winnerPlayerId !== playerId) continue;
    const mine = events
      .filter((e) => e.gameId === g.id && e.playerId === playerId && e.type === "change")
      .sort((a, b) => a.elapsedSeconds - b.elapsedSeconds);
    let life = STARTING_LIFE;
    let minLife = STARTING_LIFE;
    for (const e of mine) {
      life += (e.lifeDelta ?? 0) + (e.commanderDamageDelta ?? 0);
      minLife = Math.min(minLife, life);
    }
    if (minLife < STARTING_LIFE && (!closestCall || minLife < closestCall.minLife)) {
      closestCall = { minLife, dateLabel: dateLabel(g.playedAt) };
    }
  }

  // Records.
  let longestGame: WrappedData["longestGame"] = null;
  for (const g of myGames) {
    if (g.durationSeconds && (!longestGame || g.durationSeconds > longestGame.seconds)) {
      longestGame = { seconds: g.durationSeconds, dateLabel: dateLabel(g.playedAt) };
    }
  }

  // A game night that runs past midnight is still one night, so shift by
  // 6 hours before bucketing by date.
  const nightCounts = new Map<string, { games: number; sample: Date }>();
  const monthCounts = new Map<string, { games: number; sample: Date }>();
  for (const g of myGames) {
    const night = denverParts(new Date(g.playedAt.getTime() - 6 * 60 * 60 * 1000));
    const nightKey = `${night.year}-${night.month}-${night.day}`;
    const n = nightCounts.get(nightKey) ?? { games: 0, sample: new Date(g.playedAt.getTime() - 6 * 60 * 60 * 1000) };
    n.games += 1;
    nightCounts.set(nightKey, n);

    const month = denverParts(g.playedAt);
    const monthKey = `${month.year}-${month.month}`;
    const m = monthCounts.get(monthKey) ?? { games: 0, sample: g.playedAt };
    m.games += 1;
    monthCounts.set(monthKey, m);
  }
  let busiestNight: WrappedData["busiestNight"] = null;
  for (const n of nightCounts.values()) {
    if (!busiestNight || n.games > busiestNight.games) {
      busiestNight = { dateLabel: dateLabel(n.sample), games: n.games };
    }
  }
  let favoriteMonth: WrappedData["favoriteMonth"] = null;
  for (const m of monthCounts.values()) {
    if (!favoriteMonth || m.games > favoriteMonth.games) {
      favoriteMonth = {
        monthLabel: new Intl.DateTimeFormat("en-US", { timeZone: WRAPPED_TIME_ZONE, month: "long" }).format(m.sample),
        games: m.games,
      };
    }
  }

  const gamesFirst = myGames.filter((g) => g.firstPlayerId === playerId);
  const firstPlayer = {
    gamesFirst: gamesFirst.length,
    winsFirst: gamesFirst.filter((g) => g.winnerPlayerId === playerId).length,
  };

  // Tournaments that started inside this season.
  const seasonTournaments = allTournaments.filter((t) => isInWrappedSeason(t.createdAt, year));
  const seasonTournamentIds = new Set(seasonTournaments.map((t) => t.id));
  const podTournament = new Map(allPods.filter((p) => seasonTournamentIds.has(p.tournamentId)).map((p) => [p.id, p.tournamentId]));
  const tournamentsPlayed = new Set(
    allPodParticipants
      .filter((pp) => pp.playerId === playerId && podTournament.has(pp.podId))
      .map((pp) => podTournament.get(pp.podId)!)
  );
  const tournamentStats = {
    played: tournamentsPlayed.size,
    won: seasonTournaments.filter((t) => t.status === "complete" && t.winnerPlayerId === playerId).length,
  };

  const gamesRank = rankOf(gamesByPlayer, playerId);
  const winsRank = rankOf(winsByPlayer, playerId);
  const winRate = myGames.length ? wins / myGames.length : 0;

  // Personality — each title goes to the one standout player for that trait
  // (among players with a full season, so a one-game cameo can't claim
  // "fastest"), checked from most to least distinctive.
  const regulars = new Set(
    Array.from(gamesByPlayer.entries())
      .filter(([, n]) => n >= WRAPPED_FULL_MIN_GAMES)
      .map(([id]) => id)
  );
  const onlyRegulars = (m: Map<string, number>) =>
    new Map(Array.from(m.entries()).filter(([id]) => regulars.has(id)));
  const winRateByPlayer = new Map<string, number>();
  for (const [id, n] of gamesByPlayer) winRateByPlayer.set(id, (winsByPlayer.get(id) ?? 0) / n);
  const isTop = (m: Map<string, number>, lowest = false) => {
    const pool = onlyRegulars(m);
    if (!pool.has(playerId)) return false;
    const target = lowest ? Math.min(...pool.values()) : Math.max(...pool.values());
    return pool.get(playerId) === target;
  };
  const topDamage = argMax(dealtByPlayer);

  let personality: WrappedData["personality"];
  if (isTop(winRateByPlayer) && wins > 0) {
    personality = { title: "The Archenemy", blurb: "Everyone at the table knew who to point the removal at." };
  } else if (topDamage && topDamage[0] === playerId && commanderDamageDealt > 0) {
    personality = { title: "The Commander Assassin", blurb: "Your commander was the scariest thing on the board." };
  } else if (turns && isTop(avgTurnByPlayer)) {
    personality = { title: "The Turn Tyrant", blurb: "Your turns were an event. The table learned to bring snacks." };
  } else if (turns && isTop(avgTurnByPlayer, true)) {
    personality = { title: "The Speed Demon", blurb: "In and out. The table thanks you for your service." };
  } else if (closestCall && closestCall.minLife <= 6) {
    personality = { title: "The Comeback Kid", blurb: `You were at ${closestCall.minLife} life and still walked away with the win.` };
  } else if (gamesRank.rank === 1) {
    personality = { title: "The Regular", blurb: "If there was a game, you were in it." };
  } else if (scoops >= 2) {
    personality = { title: "The Graceful Scooper", blurb: "You knew when to hold 'em, and when to fold 'em." };
  } else {
    personality = { title: "The Wildcard", blurb: "Impossible to predict. Impossible to ignore." };
  }

  // The table's year.
  const commanderGames = new Map<string, { games: number; artCropUrl: string | null }>();
  for (const p of participants) {
    const d = p.deckId ? decksById.get(p.deckId) : null;
    if (!d?.commander) continue;
    const stat = commanderGames.get(d.commander) ?? { games: 0, artCropUrl: d.artCropUrl ?? null };
    stat.games += 1;
    stat.artCropUrl ??= d.artCropUrl ?? null;
    commanderGames.set(d.commander, stat);
  }
  let tableTopCommander: WrappedData["table"]["topCommander"] = null;
  for (const [name, stat] of commanderGames) {
    if (!tableTopCommander || stat.games > tableTopCommander.games) {
      tableTopCommander = { name, artCropUrl: stat.artCropUrl, games: stat.games };
    }
  }
  const topWinner = argMax(winsByPlayer);

  const firstGameAt = seasonGames.reduce<Date | null>(
    (min, g) => (!min || g.playedAt < min ? g.playedAt : min),
    null
  );
  const lastDay = new Date(wrappedSeasonEnd(year).getTime() - 1);
  const periodLabel = firstGameAt
    ? `${dateLabel(firstGameAt, firstGameAt.getUTCFullYear() !== year)} – ${dateLabel(lastDay, true)}`
    : `Through ${dateLabel(lastDay, true)}`;

  return {
    year,
    periodLabel,
    player: { id: me.id, name: me.name, screenName: me.screenName },
    short: myGames.length < WRAPPED_FULL_MIN_GAMES,
    gamesPlayed: myGames.length,
    secondsPlayed,
    wins,
    winRate,
    placements,
    gamesRank,
    winsRank,
    topCommanders,
    colors,
    identityLabel,
    commanderDamageDealt,
    favoriteTarget: topTarget ? { player: person(playersById.get(topTarget[0])), damage: topTarget[1] } : null,
    nemesis: topNemesis ? { player: person(playersById.get(topNemesis[0])), damage: topNemesis[1] } : null,
    rival,
    turns,
    deaths,
    scoops,
    closestCall,
    longestGame,
    busiestNight,
    favoriteMonth,
    firstPlayer,
    tournaments: tournamentStats,
    personality,
    table: {
      totalGames: seasonGames.length,
      totalSeconds: seasonGames.reduce((sum, g) => sum + (g.durationSeconds ?? 0), 0),
      players: gamesByPlayer.size,
      topCommander: tableTopCommander,
      mostWins: topWinner && topWinner[1] > 0 ? { player: person(playersById.get(topWinner[0])), wins: topWinner[1] } : null,
    },
  };
}

export async function findPlayerByEmail(email: string) {
  const target = email.trim().toLowerCase();
  const all = await db.select().from(players);
  return all.find((p) => p.email?.trim().toLowerCase() === target) ?? null;
}
