"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  COMMANDER_DAMAGE_LETHAL,
  POISON_LETHAL,
  STARTING_LIFE,
  makeEmptyDamage,
  makePlayers,
  type PodSelection,
  type Player,
  type EliminationReason,
} from "@/lib/types";
import type { PlayerProfile } from "@/lib/library";
import { createDeck, getPlayersWithDecks, saveGame, saveVotes, type GameEventInput } from "@/app/actions";
import {
  createTournament,
  markPodStarted,
  pushPodLiveSnapshot,
  reportPodResult,
  type TournamentPodView,
} from "@/app/tournamentActions";
import { endActiveGame, getLiveGames, pushActiveGameSnapshot, type LiveGameView } from "@/app/liveGameActions";
import { getLayoutTemplate, getValidRotations, gridTemplateAreas, type Rotation } from "@/lib/layout";
import { flushSync } from "react-dom";
import WelcomeScreen from "@/components/WelcomeScreen";
import PodSetupScreen from "@/components/PodSetupScreen";
import TableSetupScreen, { type SeatPreset } from "@/components/TableSetupScreen";
import TournamentSetupScreen from "@/components/TournamentSetupScreen";
import TournamentShareLinksScreen from "@/components/TournamentShareLinksScreen";
import TournamentBracketScreen from "@/components/TournamentBracketScreen";
import TournamentJoinCompleteScreen from "@/components/TournamentJoinCompleteScreen";
import LiveGamesScreen from "@/components/LiveGamesScreen";
import PlayerLibraryScreen from "@/components/PlayerLibraryScreen";
import PlayerCard, { type OpponentDamage } from "@/components/PlayerCard";
import RotatableCard from "@/components/RotatableCard";
import FirstPlayerRandomizer from "@/components/FirstPlayerRandomizer";
import EndGameModal from "@/components/EndGameModal";
import VictoryFlourish from "@/components/VictoryFlourish";
import { BoardVoting } from "@/components/Voting";
import { VOTE_QUESTIONS, tallyVotes, type Ballot, type Voting } from "@/lib/votes";
import ConfirmModal from "@/components/ConfirmModal";
import CounterModal from "@/components/CounterModal";
import EliminationModal from "@/components/EliminationModal";
import StatsScreen from "@/components/StatsScreen";
import GameTimer from "@/components/GameTimer";
import GameHistoryScreen from "@/components/GameHistoryScreen";
import ShowOnTvModal from "@/components/ShowOnTvModal";
import BoardCard from "@/components/BoardCard";
import PhonesModal from "@/components/PhonesModal";
import {
  createTvRoom,
  forgetTvRoom,
  isTvRoomFresh,
  loadPhonesWanted,
  loadTvRoom,
  sendToTv,
  storePhonesWanted,
  storeTvRoom,
} from "@/lib/tvHost";
import type { Horn, TvRoom, TvSetup, TvState } from "@/lib/tv";
import { ACKS_KEPT, ACKS_SENT, turnKey, type TableActionMessage } from "@/lib/table";
import { playHorn, useHornReady } from "@/lib/horn";
import { useTableHost } from "@/lib/useTableHost";
import type { SetupPhones } from "@/lib/useSetupPhones";
import { useWakeLock } from "@/lib/useWakeLock";
import { useConfirmUnload } from "@/lib/useConfirmUnload";
import {
  saveGameSnapshot,
  loadGameSnapshot,
  clearGameSnapshot,
  summarizeGameSnapshot,
  type GameSnapshot,
} from "@/lib/gameSnapshot";

type HomeScreen =
  | "welcome"
  | "newGame"
  | "library"
  | "stats"
  | "gameHistory"
  | "tournamentSetup"
  | "tournamentShareLinks"
  | "tournamentBracket"
  | "tournamentJoinComplete"
  | "liveGames"
  | "rematch";
type CounterMap = Record<string, number>;
type PendingChange = { life: number; commanderDamage: number; poison: number; radiation: number };

export type TournamentPodContext = {
  podId: string;
  tournamentId: string;
  organizerPlayerId: string;
  round: number;
  mode: "join" | "organizer";
  players: PlayerProfile[];
};

const CHANGE_BATCH_WINDOW_MS = 10000;
const LIVE_SNAPSHOT_PUSH_MS = 20000;
const HORN_SHOWN_MS = 4000;
// About as long as the horn, so a pile-on is one honk, not a stutter.
const HONK_GAP_MS = 2500;
const VOTE_RETRY_MS = 4000;

function tvPlayers(players: Player[], poison: CounterMap, radiation: CounterMap) {
  return players.map((p) => ({
    id: p.id,
    name: p.name,
    commander: p.commander ?? p.deckName ?? null,
    artCropUrl: p.artCropUrl ?? null,
    life: p.life,
    eliminated: p.eliminated,
    poison: poison[p.id] ?? 0,
    radiation: radiation[p.id] ?? 0,
  }));
}

export default function GameApp({
  initialPlayers,
  initialTournamentPod,
  wrappedYear = null,
}: {
  initialPlayers: PlayerProfile[];
  initialTournamentPod?: TournamentPodContext;
  wrappedYear?: number | null;
}) {
  const [libraryPlayers, setLibraryPlayers] = useState<PlayerProfile[]>(initialPlayers);
  const [players, setPlayers] = useState<Player[] | null>(null);
  useConfirmUnload(Boolean(players));
  const [homeScreen, setHomeScreen] = useState<HomeScreen>("welcome");
  const [damage, setDamage] = useState<Record<string, Record<string, number>>>({});
  const [poison, setPoison] = useState<CounterMap>({});
  const [radiation, setRadiation] = useState<CounterMap>({});
  const [firstPlayerId, setFirstPlayerId] = useState<string | null>(null);
  const [showRandomizer, setShowRandomizer] = useState(false);
  const [eliminationOrder, setEliminationOrder] = useState<string[]>([]);
  const [showEndGame, setShowEndGame] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [rotations, setRotations] = useState<Record<string, Rotation>>({});
  const [counterModalPlayerId, setCounterModalPlayerId] = useState<string | null>(null);
  const [eliminationModalPlayerId, setEliminationModalPlayerId] = useState<string | null>(null);
  const [gameStartedAt, setGameStartedAt] = useState<number | null>(null);
  const [currentTurnPlayerId, setCurrentTurnPlayerId] = useState<string | null>(null);
  const [turnStartedAtElapsed, setTurnStartedAtElapsed] = useState<number | null>(null);
  const [lastPass, setLastPass] = useState<{
    previousPlayerId: string;
    previousTurnStartedAtElapsed: number;
    previousRoundNumber: number;
    pushedEvent: GameEventInput;
  } | null>(null);
  const [hasPassedOnce, setHasPassedOnce] = useState(false);
  const [roundNumber, setRoundNumber] = useState(1);
  const [showRerollConfirm, setShowRerollConfirm] = useState(false);
  const [activeSnapshot, setActiveSnapshot] = useState<GameSnapshot | null>(() =>
    loadGameSnapshot()
  );
  const [showEraseActiveGameConfirm, setShowEraseActiveGameConfirm] = useState(false);
  const [showAbandonConfirm, setShowAbandonConfirm] = useState(false);
  const [victoryFlourish, setVictoryFlourish] = useState<string | null>(null);
  // Frozen at the moment the game is won, for the TV's win screen.
  const [finished, setFinished] = useState<{
    // The saved game, which the votes belong to.
    savedGameId: string;
    winnerId: string;
    elapsedSeconds: number;
    ballots: Record<string, Ballot>;
    // Someone asked for the results before everyone had voted.
    revealed: boolean;
  } | null>(null);
  const [ballotPlayerId, setBallotPlayerId] = useState<string | null>(null);
  const [tvRoom, setTvRoom] = useState<TvRoom | null>(() => loadTvRoom());
  const [showTvModal, setShowTvModal] = useState(false);
  const [tvError, setTvError] = useState(false);
  // The TV and the phones share one room; this is whether the TV is using it.
  const tvOn = tvRoom !== null && tvRoom.forTv !== false;
  // Table Mode: this device is the board and phones control their own seat.
  const [phonesOn, setPhonesOn] = useState(false);
  const [showPhonesModal, setShowPhonesModal] = useState(false);
  // Phone requests already dealt with, newest last.
  const [acks, setAcks] = useState<string[]>([]);
  const tableCursorRef = useRef(0);
  // The table setup screen, as phones should see it while it's open.
  const [setup, setSetup] = useState<TvSetup | null>(null);
  const creatingRoomRef = useRef(false);
  const [horn, setHorn] = useState<Horn | null>(null);
  const lastHonkRef = useRef(0);
  // When each player last pressed the horn.
  const honkPressesRef = useRef<Record<string, number>>({});
  useHornReady();
  useEffect(() => {
    if (!horn) return;
    const timer = setTimeout(() => setHorn(null), HORN_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [horn]);
  const [tournamentPod, setTournamentPod] = useState<TournamentPodContext | null>(
    initialTournamentPod ?? null
  );
  const [activeTournamentId, setActiveTournamentId] = useState<string | null>(null);
  const [tournamentOrganizerPlayerId, setTournamentOrganizerPlayerId] = useState<string | null>(null);
  // Keeps the screen awake for the entire New Game / Tournament flow —
  // picking players, seats, decks, readying up, waiting on a bracket round
  // — not just once a live game itself starts. Those setup screens are
  // exactly where someone's most likely to be passing a phone around the
  // table (or just staring at it waiting) with no taps for a while.
  useWakeLock(Boolean(players) || Boolean(tournamentPod) || homeScreen !== "welcome");
  const [tournamentJoinWinnerName, setTournamentJoinWinnerName] = useState<string | null>(null);
  const [bracketStartRound, setBracketStartRound] = useState(1);
  // Set by "Play Again" on the win screen: the finished game's seats (and,
  // for "Same Decks", decks) and card rotations, so table setup opens
  // already filled in.
  const [rematch, setRematch] = useState<{ seats: SeatPreset[]; rotations: Rotation[] } | null>(null);
  const [activeGameSessionId, setActiveGameSessionId] = useState<string | null>(null);
  const [liveGames, setLiveGames] = useState<LiveGameView[]>([]);

  const eventsRef = useRef<GameEventInput[]>([]);
  const pendingChangesRef = useRef<Record<string, PendingChange>>({});
  const pendingWindowStartRef = useRef<number | null>(null);
  const batchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Guards the autosave interval against a stale-closure race: resetToSetup()
  // flips this synchronously, so a backstop tick that was already in flight
  // when the game ended can't resurrect the snapshot it just cleared.
  const activeGameRef = useRef(false);

  useEffect(() => {
    return () => {
      if (batchTimeoutRef.current) clearTimeout(batchTimeoutRef.current);
    };
  }, []);

  // Polls for any live game across every device (tournament or not) so
  // the Welcome screen can show a "Live Games" entry — only while it's
  // actually the screen being shown, and hidden entirely when the list
  // comes back empty.
  useEffect(() => {
    if (players || homeScreen !== "welcome") return;
    let cancelled = false;
    function poll() {
      getLiveGames().then((games) => {
        if (!cancelled) setLiveGames(games);
      });
    }
    poll();
    const interval = setInterval(poll, 20000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [players, homeScreen]);

  function elapsedSecondsNow(): number {
    return gameStartedAt ? Math.max(0, Math.floor((Date.now() - gameStartedAt) / 1000)) : 0;
  }

  function flushPendingChanges() {
    if (batchTimeoutRef.current) {
      clearTimeout(batchTimeoutRef.current);
      batchTimeoutRef.current = null;
    }
    const pending = pendingChangesRef.current;
    const elapsedSeconds = pendingWindowStartRef.current ?? elapsedSecondsNow();
    pendingChangesRef.current = {};
    pendingWindowStartRef.current = null;

    for (const [playerId, change] of Object.entries(pending)) {
      if (
        change.life === 0 &&
        change.commanderDamage === 0 &&
        change.poison === 0 &&
        change.radiation === 0
      )
        continue;
      eventsRef.current.push({
        elapsedSeconds,
        type: "change",
        playerId,
        lifeDelta: change.life,
        commanderDamageDelta: change.commanderDamage,
        poisonDelta: change.poison,
        radiationDelta: change.radiation,
      });
    }
  }

  function queueChange(playerId: string, kind: keyof PendingChange, delta: number) {
    if (delta === 0) return;
    if (pendingWindowStartRef.current === null) {
      pendingWindowStartRef.current = elapsedSecondsNow();
    }
    const current = pendingChangesRef.current[playerId] ?? {
      life: 0,
      commanderDamage: 0,
      poison: 0,
      radiation: 0,
    };
    current[kind] += delta;
    pendingChangesRef.current[playerId] = current;

    if (batchTimeoutRef.current) clearTimeout(batchTimeoutRef.current);
    batchTimeoutRef.current = setTimeout(flushPendingChanges, CHANGE_BATCH_WINDOW_MS);
  }

  function logInstantEvent(
    playerId: string,
    type: "eliminated" | "revived",
    eliminationReason?: EliminationReason | null
  ) {
    eventsRef.current.push({
      elapsedSeconds: elapsedSecondsNow(),
      type,
      playerId,
      eliminationReason: eliminationReason ?? null,
    });
  }

  // Autosaves the live game to local storage so an accidental refresh or
  // tab close doesn't lose it — re-persists on every meaningful state
  // change, plus every 10s as a backstop for long stretches (a slow turn)
  // where nothing else changes.
  useEffect(() => {
    if (!players || !gameStartedAt || !activeGameSessionId) return;

    function persist() {
      if (!activeGameRef.current) return;
      saveGameSnapshot({
        activeGameSessionId: activeGameSessionId!,
        players: players!,
        damage,
        poison,
        radiation,
        firstPlayerId,
        eliminationOrder,
        rotations,
        elapsedSecondsAtSave: elapsedSecondsNow(),
        currentTurnPlayerId,
        turnStartedAtElapsed,
        hasPassedOnce,
        roundNumber,
        events: eventsRef.current,
        phonesOn,
        tableCursor: tableCursorRef.current,
        acks,
      });
    }

    persist();
    const interval = setInterval(persist, 10000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    players,
    damage,
    poison,
    radiation,
    firstPlayerId,
    eliminationOrder,
    rotations,
    currentTurnPlayerId,
    turnStartedAtElapsed,
    hasPassedOnce,
    roundNumber,
    gameStartedAt,
    activeGameSessionId,
    phonesOn,
    acks,
  ]);

  // Mirrors the local autosave above, but coarser (~20s) and pushed to the
  // DB instead of localStorage — every active game pushes here (so any
  // device's "Live Games" list can see it), and a tournament pod also
  // pushes the same snapshot to its own pod row for the round's Live
  // Results view.
  useEffect(() => {
    if (!players || !gameStartedAt || !activeGameSessionId) return;

    function push() {
      if (!activeGameRef.current) return;
      const snapshot = {
        players: players!.map((p) => ({ id: p.id, name: p.name, life: p.life, eliminated: p.eliminated })),
        damage,
        currentTurnPlayerId,
        elapsedSeconds: elapsedSecondsNow(),
        updatedAt: Date.now(),
      };
      pushActiveGameSnapshot(activeGameSessionId!, snapshot).catch(() => {});
      if (tournamentPod) pushPodLiveSnapshot(tournamentPod.podId, snapshot).catch(() => {});
    }

    push();
    const interval = setInterval(push, LIVE_SNAPSHOT_PUSH_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentPod, players, damage, gameStartedAt, currentTurnPlayerId, activeGameSessionId]);

  const phoneSeats = useTableHost({
    room: tvRoom,
    active: phonesOn && Boolean(players) && Boolean(activeGameSessionId),
    cursorRef: tableCursorRef,
    // One full render per request, so each one sees the totals the last one
    // left behind even when several arrive together.
    apply: (message) => flushSync(() => applyPhoneAction(message)),
  });

  function remoteUndoPlayerId(): string | null {
    const id = lastPass?.previousPlayerId;
    return id && players?.some((p) => p.id === id && !p.eliminated) ? id : null;
  }

  // Won the roll to go first, and hasn't tapped Start Game yet.
  const starterId = showRandomizer && currentTurnPlayerId === null ? firstPlayerId : null;

  function applyPhoneAction({ id, playerId, gameId, action }: TableActionMessage) {
    if (!players || gameId !== activeGameSessionId) return;
    const seen = acks.indexOf(id);
    if (seen !== -1) {
      // Sent again long after we handled it: that phone missed our answer.
      if (seen < acks.length - ACKS_SENT) setAcks([...acks.filter((a) => a !== id), id]);
      return;
    }
    setAcks([...acks, id].slice(-ACKS_KEPT));

    const player = players.find((p) => p.id === playerId);
    if (!player) return;
    if (action.type === "vote") return castVote(playerId, action);
    if (finished) return;
    if (action.type === "horn") return honk(playerId, action.to);
    if (player.eliminated) {
      if (action.type === "revive") revivePlayer(playerId);
      return;
    }
    switch (action.type) {
      case "life":
        return changeLife(playerId, action.delta);
      case "commanderDamage":
        if (action.fromId !== playerId && players.some((p) => p.id === action.fromId)) {
          changeDamage(action.fromId, playerId, action.delta);
        }
        return;
      case "poison":
        return changePoison(playerId, action.delta);
      case "radiation":
        return changeRadiation(playerId, action.delta);
      case "start":
        if (starterId === playerId) handleRandomizerClose();
        return;
      case "pass":
        if (
          currentTurnPlayerId === playerId &&
          action.turn === turnKey({ roundNumber, currentTurnPlayerId, turnStartedAtElapsed })
        ) {
          passTurn();
        }
        return;
      case "undoPass":
        if (remoteUndoPlayerId() === playerId) undoPass();
        return;
      case "out":
        return eliminatePlayer(playerId, action.reason);
    }
  }

  function votingNow(): Voting | null {
    if (!finished || !players) return null;
    const voted = Object.keys(finished.ballots);
    const done = finished.revealed || voted.length === players.length;
    return { voted, results: done ? tallyVotes(Object.values(finished.ballots)) : null };
  }

  function castVote(voterId: string, votes: Ballot) {
    const voting = votingNow();
    if (!finished || !players || !voting || voting.results || voting.voted.includes(voterId)) return;
    const allowed = (id: string | null) => (id !== voterId && players.some((p) => p.id === id) ? id : null);
    const ballot: Ballot = { hated: allowed(votes.hated), best: allowed(votes.best) };
    setFinished({ ...finished, ballots: { ...finished.ballots, [voterId]: ballot } });

    const rows = VOTE_QUESTIONS.flatMap(({ key }) => {
      const playerId = ballot[key];
      return playerId ? { id: crypto.randomUUID(), question: key, playerId } : [];
    });
    if (rows.length === 0) return;
    const save = (triesLeft: number) => {
      saveVotes(finished.savedGameId, rows).catch(() => {
        if (triesLeft > 0) setTimeout(() => save(triesLeft - 1), VOTE_RETRY_MS);
      });
    };
    save(5);
  }

  // Sounds on the phone of whoever's turn it is, or right here if their
  // phone is asleep or they don't have one.
  function honk(from: string, to: string) {
    const now = Date.now();
    if (to !== currentTurnPlayerId || from === to) return;
    // Two people honking at once both get the credit, even though it only
    // sounds once. Hammering the button doesn't count extra.
    if (now - (honkPressesRef.current[from] ?? 0) < HONK_GAP_MS) return;
    honkPressesRef.current[from] = now;
    eventsRef.current.push({ elapsedSeconds: elapsedSecondsNow(), type: "honk", playerId: from });
    if (now - lastHonkRef.current < HONK_GAP_MS) return;
    lastHonkRef.current = now;
    setHorn({ id: crypto.randomUUID(), from, to });
    if (!phoneSeats[to]) playHorn();
  }

  function tvState(): TvState {
    if (players && activeGameSessionId) {
      return {
        phase: finished ? "finished" : "playing",
        gameId: activeGameSessionId,
        players: tvPlayers(players, poison, radiation),
        damage,
        currentTurnPlayerId,
        starterId,
        roundNumber,
        elapsedSeconds: finished?.elapsedSeconds ?? elapsedSecondsNow(),
        turnStartedAtElapsed,
        winnerId: finished?.winnerId ?? null,
        controllers: phonesOn,
        connected: Object.keys(phoneSeats).filter((id) => phoneSeats[id]),
        acks: acks.slice(-ACKS_SENT),
        undoPassPlayerId: remoteUndoPlayerId(),
        horn,
        voting: votingNow(),
      };
    }
    if (setup) return setup;
    // Stepped away mid-game — keep the score up rather than blanking the TV.
    if (activeSnapshot) {
      return {
        phase: "paused",
        gameId: activeSnapshot.activeGameSessionId,
        players: tvPlayers(activeSnapshot.players, activeSnapshot.poison, activeSnapshot.radiation),
        damage: activeSnapshot.damage,
        currentTurnPlayerId: activeSnapshot.currentTurnPlayerId,
        roundNumber: activeSnapshot.roundNumber,
        elapsedSeconds: activeSnapshot.elapsedSecondsAtSave,
        turnStartedAtElapsed: activeSnapshot.turnStartedAtElapsed,
        winnerId: null,
        controllers: activeSnapshot.phonesOn ?? false,
      };
    }
    return { phase: "waiting" };
  }

  // Feeds the paired TV scoreboard: on every change, plus a heartbeat
  // during play so the TV can tell a quiet turn from a dead phone.
  useEffect(() => {
    if (!tvRoom) return;
    const push = () => sendToTv(tvRoom, tvState());
    push();
    if (players ? finished : !setup) return;
    const interval = setInterval(push, LIVE_SNAPSHOT_PUSH_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tvRoom,
    players,
    damage,
    poison,
    radiation,
    currentTurnPlayerId,
    starterId,
    turnStartedAtElapsed,
    roundNumber,
    gameStartedAt,
    activeGameSessionId,
    finished,
    activeSnapshot,
    setup,
    phonesOn,
    phoneSeats,
    acks,
    lastPass,
    horn,
  ]);

  function openTvModal() {
    setShowTvModal(true);
    if (!tvRoom) startTv(true);
    else if (!tvOn) {
      const shared = { ...tvRoom, forTv: true };
      storeTvRoom(shared);
      setTvRoom(shared);
    }
  }

  function startTv(forTv: boolean) {
    setTvError(false);
    createTvRoom(forTv)
      .then(setTvRoom)
      .catch(() => setTvError(true));
  }

  function stopTv() {
    if (tvRoom) sendToTv(tvRoom, { phase: "ended" });
    forgetTvRoom();
    setTvRoom(null);
    setShowTvModal(false);
  }

  function openPhonesModal() {
    setPhonesOn(true);
    setShowPhonesModal(true);
    if (!tvRoom) startTv(false);
  }

  function turnOffPhones() {
    setPhonesOn(false);
    setShowPhonesModal(false);
    if (!tvOn) stopTv();
  }

  // Table setup shows its codes right away, so it needs the room up front.
  function preparePhoneRoom() {
    if (creatingRoomRef.current || (tvRoom && isTvRoomFresh(tvRoom))) return;
    creatingRoomRef.current = true;
    setTvError(false);
    createTvRoom(false)
      .then(setTvRoom)
      .catch(() => setTvError(true))
      .finally(() => {
        creatingRoomRef.current = false;
      });
  }

  const setupPhones: SetupPhones = {
    on: phonesOn,
    onChange: (on) => {
      storePhonesWanted(on);
      if (on) setPhonesOn(true);
      else turnOffPhones();
    },
    room: tvRoom,
    error: tvError,
    prepareRoom: preparePhoneRoom,
    cursorRef: tableCursorRef,
    onSetup: setSetup,
  };

  function openNewGame() {
    setPhonesOn(loadPhonesWanted());
    setHomeScreen("newGame");
  }

  function nextTurnPlayerId(afterId: string): string | null {
    if (!players) return null;
    const idx = players.findIndex((p) => p.id === afterId);
    if (idx === -1) return players.find((p) => !p.eliminated)?.id ?? null;
    for (let step = 1; step <= players.length; step++) {
      const candidate = players[(idx + step) % players.length];
      if (!candidate.eliminated) return candidate.id;
    }
    return null;
  }

  function endCurrentTurnAndAdvance(passingPlayerId: string, undoable: boolean) {
    if (turnStartedAtElapsed === null) return;
    const now = elapsedSecondsNow();
    const duration = Math.max(0, now - turnStartedAtElapsed);
    const event: GameEventInput = {
      elapsedSeconds: now,
      type: "turnEnded",
      playerId: passingPlayerId,
      turnDurationSeconds: duration,
    };
    eventsRef.current.push(event);
    setLastPass(
      undoable
        ? {
            previousPlayerId: passingPlayerId,
            previousTurnStartedAtElapsed: turnStartedAtElapsed,
            previousRoundNumber: roundNumber,
            pushedEvent: event,
          }
        : null
    );
    setHasPassedOnce(true);
    const next = nextTurnPlayerId(passingPlayerId);
    if (next && next === firstPlayerId) {
      setRoundNumber((n) => n + 1);
    }
    setCurrentTurnPlayerId(next);
    setTurnStartedAtElapsed(next ? now : null);
  }

  function passTurn() {
    if (!currentTurnPlayerId) return;
    endCurrentTurnAndAdvance(currentTurnPlayerId, true);
  }

  function undoPass() {
    if (!lastPass) return;
    const idx = eventsRef.current.lastIndexOf(lastPass.pushedEvent);
    if (idx !== -1) eventsRef.current.splice(idx, 1);
    setCurrentTurnPlayerId(lastPass.previousPlayerId);
    setTurnStartedAtElapsed(lastPass.previousTurnStartedAtElapsed);
    setRoundNumber(lastPass.previousRoundNumber);
    setLastPass(null);
  }

  function handleRandomizerClose() {
    setShowRandomizer(false);
    if (currentTurnPlayerId === null && firstPlayerId) {
      setCurrentTurnPlayerId(firstPlayerId);
      setTurnStartedAtElapsed(elapsedSecondsNow());
    }
  }

  const maxIncomingDamage = useMemo(() => {
    const map: Record<string, number> = {};
    if (!players) return map;
    for (const to of players) {
      let max = 0;
      for (const from of players) {
        if (from.id === to.id) continue;
        max = Math.max(max, damage[from.id]?.[to.id] ?? 0);
      }
      map[to.id] = max;
    }
    return map;
  }, [players, damage]);

  function startGame(selections: PodSelection[], customRotations: Rotation[], phonesJoined: boolean) {
    activeGameRef.current = true;
    setShowPhonesModal(false);
    // Nobody scanned a code, so this is an ordinary one-device game. The 📱
    // button can still turn phones on later.
    if (phonesOn && !phonesJoined) turnOffPhones();
    setActiveGameSessionId(crypto.randomUUID());
    setFinished(null);
    // A TV paired at some earlier game night shouldn't pick up this game.
    const staleRoom = tvRoom !== null && !isTvRoomFresh(tvRoom);
    if (staleRoom) {
      forgetTvRoom();
      setTvRoom(null);
    }
    if (phonesOn && phonesJoined && (staleRoom || !tvRoom)) startTv(false);
    const newPlayers = makePlayers(selections);
    setPlayers(newPlayers);
    setDamage(makeEmptyDamage(newPlayers));
    setPoison(Object.fromEntries(newPlayers.map((p) => [p.id, 0])));
    setRadiation(Object.fromEntries(newPlayers.map((p) => [p.id, 0])));
    setFirstPlayerId(null);
    setEliminationOrder([]);

    const template = getLayoutTemplate(newPlayers.length);
    const initialRotations: Record<string, Rotation> = {};
    newPlayers.forEach((p, i) => {
      initialRotations[p.id] = customRotations[i] ?? template.placements[i]?.rotation ?? 0;
    });
    setRotations(initialRotations);
    setGameStartedAt(Date.now());
    setShowRandomizer(true);
    setCurrentTurnPlayerId(null);
    setTurnStartedAtElapsed(null);
    setLastPass(null);
    setHasPassedOnce(false);
    setRoundNumber(1);
    setShowRerollConfirm(false);

    if (batchTimeoutRef.current) clearTimeout(batchTimeoutRef.current);
    batchTimeoutRef.current = null;
    pendingChangesRef.current = {};
    pendingWindowStartRef.current = null;
    eventsRef.current = [];
  }

  function startTournamentPodGame(selections: PodSelection[], customRotations: Rotation[], phonesJoined: boolean) {
    if (tournamentPod) markPodStarted(tournamentPod.podId).catch(() => {});
    startGame(selections, customRotations, phonesJoined);
  }

  function addDeckForTournamentPod(
    playerId: string,
    name: string,
    commander: string,
    colors: string,
    artCropUrl: string | null,
    flavorText: string | null
  ) {
    return createDeck(playerId, name, commander, colors, artCropUrl, flavorText).then((deck) => {
      setTournamentPod((prev) =>
        prev
          ? {
              ...prev,
              players: prev.players.map((p) =>
                p.id === playerId
                  ? { ...p, decks: [...p.decks, { ...deck, gamesPlayed: 0, wins: 0 }] }
                  : p
              ),
            }
          : prev
      );
      return deck;
    });
  }

  async function handleCreateTournament(
    organizerPlayerId: string,
    rosterPlayerIds: string[],
    podSize: number
  ) {
    const state = await createTournament(organizerPlayerId, rosterPlayerIds, podSize);
    setActiveTournamentId(state.id);
    setTournamentOrganizerPlayerId(organizerPlayerId);
    setHomeScreen("tournamentShareLinks");
  }

  function startOwnTournamentPod(pod: TournamentPodView) {
    if (!activeTournamentId || !tournamentOrganizerPlayerId) return;
    const podPlayers = pod.participants
      .map((participant) => libraryPlayers.find((p) => p.id === participant.playerId))
      .filter((p): p is PlayerProfile => Boolean(p));
    setTournamentPod({
      podId: pod.id,
      tournamentId: activeTournamentId,
      organizerPlayerId: tournamentOrganizerPlayerId,
      round: pod.round,
      mode: "organizer",
      players: podPlayers,
    });
  }

  function restartGame() {
    if (!players) return;
    const freshPlayers = players.map((p) => ({
      ...p,
      life: STARTING_LIFE,
      eliminated: false,
      eliminationReason: undefined,
    }));
    setPlayers(freshPlayers);
    setDamage(makeEmptyDamage(freshPlayers));
    setPoison(Object.fromEntries(freshPlayers.map((p) => [p.id, 0])));
    setRadiation(Object.fromEntries(freshPlayers.map((p) => [p.id, 0])));
    setFirstPlayerId(null);
    setEliminationOrder([]);
    setGameStartedAt(Date.now());
    setCurrentTurnPlayerId(null);
    setTurnStartedAtElapsed(null);
    setLastPass(null);
    setHasPassedOnce(false);
    setRoundNumber(1);
    setShowRandomizer(true);

    if (batchTimeoutRef.current) clearTimeout(batchTimeoutRef.current);
    batchTimeoutRef.current = null;
    pendingChangesRef.current = {};
    pendingWindowStartRef.current = null;
    eventsRef.current = [];
  }

  // Captures the seats before resetToSetup wipes the game, then reopens
  // table setup with everyone back in their spot. Same decks lands straight
  // on Ready Up; new decks lands on each seat's deck list.
  function playAgain(sameDecks: boolean) {
    if (!players) return;
    const seats: SeatPreset[] = players.map((p) => ({
      playerId: p.profileId,
      deckId: sameDecks ? p.deckId : null,
    }));
    const seatRotations = players.map((p) => rotations[p.id] ?? 0);
    setVictoryFlourish(null);
    resetToSetup(false);
    setRematch({ seats, rotations: seatRotations });
    setHomeScreen("rematch");
  }

  function addDeckToLibrary(
    playerId: string,
    name: string,
    commander: string,
    colors: string,
    artCropUrl: string | null,
    flavorText: string | null
  ) {
    return createDeck(playerId, name, commander, colors, artCropUrl, flavorText).then((deck) => {
      setLibraryPlayers((prev) =>
        prev.map((p) =>
          p.id === playerId ? { ...p, decks: [...p.decks, { ...deck, gamesPlayed: 0, wins: 0 }] } : p
        )
      );
      return deck;
    });
  }

  function rotatePlayer(id: string) {
    if (!players) return;
    const idx = players.findIndex((p) => p.id === id);
    const area = idx !== -1 ? getLayoutTemplate(players.length).placements[idx]?.area : undefined;
    const validRotations = area ? getValidRotations(players.length, area) : ([0, 90, 180, 270] as Rotation[]);
    setRotations((prev) => {
      const current = prev[id] ?? 0;
      const currentIdx = validRotations.indexOf(current);
      const next = validRotations[(currentIdx + 1) % validRotations.length];
      return { ...prev, [id]: next };
    });
  }

  function resetToSetup(keepSnapshot: boolean) {
    activeGameRef.current = false;
    if (keepSnapshot) {
      setActiveSnapshot(loadGameSnapshot());
    } else {
      clearGameSnapshot();
      setActiveSnapshot(null);
      // Only when the game truly won't resume (ended or abandoned) — a
      // paused "Exit — Continue Later" keeps its live-games row until it
      // ages out on its own, so a device that only briefly stepped away
      // doesn't vanish from the list.
      if (activeGameSessionId) endActiveGame(activeGameSessionId).catch(() => {});
    }
    setActiveGameSessionId(null);
    setPlayers(null);
    setDamage({});
    setPoison({});
    setRadiation({});
    setFirstPlayerId(null);
    setShowRandomizer(false);
    setEliminationOrder([]);
    setShowEndGame(false);
    setFinished(null);
    setShowTvModal(false);
    setShowPhonesModal(false);
    setSaveError(null);
    setRotations({});
    setCounterModalPlayerId(null);
    setEliminationModalPlayerId(null);
    setGameStartedAt(null);
    setCurrentTurnPlayerId(null);
    setTurnStartedAtElapsed(null);
    setLastPass(null);
    setHasPassedOnce(false);
    setRoundNumber(1);
    setShowRerollConfirm(false);
    setHomeScreen("welcome");

    if (batchTimeoutRef.current) clearTimeout(batchTimeoutRef.current);
    batchTimeoutRef.current = null;
    pendingChangesRef.current = {};
    pendingWindowStartRef.current = null;
    eventsRef.current = [];
  }

  function abandonGame() {
    resetToSetup(false);
  }

  // Deliberately leaves the live game for the main menu without ending it —
  // writes a fresh snapshot right now (rather than waiting on the passive
  // autosave) so "Continue Game" on the Welcome screen picks up exactly
  // where this left off, same as an accidental refresh would.
  function pauseAndExit() {
    if (!players) return;
    flushPendingChanges();
    saveGameSnapshot({
      activeGameSessionId: activeGameSessionId ?? crypto.randomUUID(),
      players,
      damage,
      poison,
      radiation,
      firstPlayerId,
      eliminationOrder,
      rotations,
      elapsedSecondsAtSave: elapsedSecondsNow(),
      currentTurnPlayerId,
      turnStartedAtElapsed,
      hasPassedOnce,
      roundNumber,
      events: eventsRef.current,
      phonesOn,
      tableCursor: tableCursorRef.current,
      acks,
    });
    resetToSetup(true);
  }

  function continueGame() {
    const snapshot = activeSnapshot;
    if (!snapshot) return;
    activeGameRef.current = true;
    // A snapshot saved before this field existed won't have it — fall
    // back to a fresh id rather than pushing to an undefined row.
    setActiveGameSessionId(snapshot.activeGameSessionId ?? crypto.randomUUID());
    setPhonesOn(snapshot.phonesOn ?? false);
    if (snapshot.phonesOn && !tvRoom) startTv(false);
    setAcks(snapshot.acks ?? []);
    tableCursorRef.current = snapshot.tableCursor ?? 0;
    setPlayers(snapshot.players);
    setDamage(snapshot.damage);
    setPoison(snapshot.poison);
    setRadiation(snapshot.radiation);
    setFirstPlayerId(snapshot.firstPlayerId);
    setEliminationOrder(snapshot.eliminationOrder);
    setRotations(snapshot.rotations);
    setGameStartedAt(Date.now() - snapshot.elapsedSecondsAtSave * 1000);
    setCurrentTurnPlayerId(snapshot.currentTurnPlayerId);
    setTurnStartedAtElapsed(snapshot.turnStartedAtElapsed);
    setHasPassedOnce(snapshot.hasPassedOnce);
    setRoundNumber(snapshot.roundNumber);
    setLastPass(null);
    setShowRandomizer(false);
    setShowRerollConfirm(false);
    setShowEndGame(false);
    setSaveError(null);

    if (batchTimeoutRef.current) clearTimeout(batchTimeoutRef.current);
    batchTimeoutRef.current = null;
    pendingChangesRef.current = {};
    pendingWindowStartRef.current = null;
    eventsRef.current = snapshot.events;
  }

  function changeLife(id: string, delta: number, kind: "life" | "commanderDamage" = "life") {
    setPlayers((prev) =>
      prev
        ? prev.map((p) => (p.id === id ? { ...p, life: p.life + delta } : p))
        : prev
    );
    queueChange(id, kind, delta);
  }

  function eliminatePlayer(id: string, reason: EliminationReason) {
    setPlayers((prev) =>
      prev
        ? prev.map((p) => (p.id === id ? { ...p, eliminated: true, eliminationReason: reason } : p))
        : prev
    );
    setEliminationOrder((order) => (order.includes(id) ? order : [...order, id]));
    // Flush any pending batched damage first so the hit that caused the
    // death is logged (and ordered) before the elimination itself, instead
    // of sitting in the batch window until it happens to flush later.
    flushPendingChanges();
    logInstantEvent(id, "eliminated", reason);
    if (id === currentTurnPlayerId) {
      endCurrentTurnAndAdvance(id, false);
    }
    // With phones, nobody is necessarily holding the board when the game
    // ends, so it brings up "Who won?" by itself.
    if (phonesOn && players && players.filter((p) => !p.eliminated && p.id !== id).length === 1) {
      setShowPhonesModal(false);
      setShowEndGame(true);
    }
  }

  function revivePlayer(id: string) {
    setPlayers((prev) =>
      prev
        ? prev.map((p) =>
            p.id === id ? { ...p, eliminated: false, eliminationReason: undefined } : p
          )
        : prev
    );
    setEliminationOrder((order) => order.filter((x) => x !== id));
    logInstantEvent(id, "revived");
  }

  function changeDamage(fromId: string, toId: string, delta: number) {
    const current = damage[fromId]?.[toId] ?? 0;
    const next = Math.max(0, current + delta);
    const actualDelta = next - current;
    if (actualDelta === 0) return;

    setDamage((prev) => {
      const prevCurrent = prev[fromId]?.[toId] ?? 0;
      return {
        ...prev,
        [fromId]: { ...prev[fromId], [toId]: prevCurrent + actualDelta },
      };
    });
    changeLife(toId, -actualDelta, "commanderDamage");
  }

  function changePoison(id: string, delta: number) {
    const current = poison[id] ?? 0;
    const next = Math.max(0, current + delta);
    const actualDelta = next - current;
    if (actualDelta === 0) return;

    setPoison((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? 0) + delta) }));
    queueChange(id, "poison", actualDelta);
  }

  function changeRadiation(id: string, delta: number) {
    const current = radiation[id] ?? 0;
    const next = Math.max(0, current + delta);
    const actualDelta = next - current;
    if (actualDelta === 0) return;

    setRadiation((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? 0) + delta) }));
    queueChange(id, "radiation", actualDelta);
  }

  function placementsFor(winnerId: string): Record<string, number> {
    if (!players) return {};
    const others = players.filter((p) => p.id !== winnerId);
    const alive = others
      .filter((p) => !p.eliminated)
      .sort((a, b) => b.life - a.life);
    const eliminated = others
      .filter((p) => p.eliminated)
      .sort((a, b) => eliminationOrder.indexOf(b.id) - eliminationOrder.indexOf(a.id));
    const ordered = [...alive, ...eliminated];

    const placements: Record<string, number> = { [winnerId]: 1 };
    ordered.forEach((p, i) => {
      placements[p.id] = i + 2;
    });
    return placements;
  }

  async function handleEndGame(winnerId: string) {
    if (!players) return;
    setSaving(true);
    setSaveError(null);

    const placements = placementsFor(winnerId);
    const winner = players.find((p) => p.id === winnerId)!;

    const damageRows: { fromPlayerId: string; toPlayerId: string; amount: number }[] = [];
    for (const from of players) {
      for (const to of players) {
        if (from.id === to.id) continue;
        const amount = damage[from.id]?.[to.id] ?? 0;
        if (amount > 0) damageRows.push({ fromPlayerId: from.id, toPlayerId: to.id, amount });
      }
    }

    try {
      const durationSeconds = gameStartedAt
        ? Math.max(0, Math.floor((Date.now() - gameStartedAt) / 1000))
        : 0;
      flushPendingChanges();
      const { id: gameId } = await saveGame({
        podSize: players.length,
        durationSeconds,
        winnerPlayerId: winner.profileId,
        winnerDeckId: winner.deckId,
        firstPlayerId: firstPlayerId,
        participants: players.map((p, i) => ({
          playerId: p.profileId,
          deckId: p.deckId,
          seatOrder: i + 1,
          finalLife: p.life,
          placement: placements[p.id],
          eliminationReason: p.eliminationReason ?? null,
        })),
        damage: damageRows,
        events: eventsRef.current,
      });
      if (tournamentPod) {
        await reportPodResult(tournamentPod.podId, gameId, winner.profileId);
      }
      if (activeGameSessionId) endActiveGame(activeGameSessionId).catch(() => {});
      // The "Nth time this commander's hit the table" line on TableSetupScreen
      // reads gamesPlayed/wins off libraryPlayers, which otherwise only
      // gets touched by explicit CRUD edits — without this, playing the
      // same deck again shows the stats from before this game ever saved.
      getPlayersWithDecks()
        .then(setLibraryPlayers)
        .catch(() => {});
      setShowEndGame(false);
      setBallotPlayerId(null);
      setFinished({
        savedGameId: gameId,
        winnerId: winner.id,
        elapsedSeconds: durationSeconds,
        ballots: {},
        revealed: false,
      });
      setVictoryFlourish(winner.name);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Couldn't save the game. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const sortedLibraryPlayers = useMemo(
    () => [...libraryPlayers].sort((a, b) => a.name.localeCompare(b.name)),
    [libraryPlayers]
  );

  if (!players) {
    if (tournamentPod) {
      return (
        <TableSetupScreen
          players={tournamentPod.players}
          onBack={tournamentPod.mode === "organizer" ? () => setTournamentPod(null) : undefined}
          onStart={startTournamentPodGame}
          onAddDeck={addDeckForTournamentPod}
          phones={setupPhones}
        />
      );
    }
    if (homeScreen === "tournamentSetup") {
      return (
        <TournamentSetupScreen
          players={sortedLibraryPlayers}
          onBack={() => setHomeScreen("welcome")}
          onCreate={handleCreateTournament}
        />
      );
    }
    if (homeScreen === "tournamentShareLinks" && activeTournamentId) {
      return (
        <TournamentShareLinksScreen
          tournamentId={activeTournamentId}
          onStartOwnPod={startOwnTournamentPod}
        />
      );
    }
    if (homeScreen === "tournamentBracket" && activeTournamentId) {
      return (
        <TournamentBracketScreen
          tournamentId={activeTournamentId}
          startRound={bracketStartRound}
          libraryPlayers={sortedLibraryPlayers}
          onAdvancedRound={() => setHomeScreen("tournamentShareLinks")}
          onDone={() => {
            setActiveTournamentId(null);
            setTournamentOrganizerPlayerId(null);
            setHomeScreen("welcome");
          }}
        />
      );
    }
    if (homeScreen === "tournamentJoinComplete") {
      return <TournamentJoinCompleteScreen winnerName={tournamentJoinWinnerName} />;
    }
    if (homeScreen === "rematch" && rematch) {
      const rematchPlayers = rematch.seats
        .map((seat) => libraryPlayers.find((p) => p.id === seat.playerId))
        .filter((p): p is PlayerProfile => Boolean(p));
      // Someone was deleted between games — fall back to a normal new game.
      if (rematchPlayers.length === rematch.seats.length) {
        return (
          <TableSetupScreen
            key="rematch"
            title="Play Again"
            players={rematchPlayers}
            initialSeats={rematch.seats}
            initialRotations={rematch.rotations}
            onBack={() => {
              setRematch(null);
              setHomeScreen("welcome");
            }}
            onStart={(selections, seatRotations, phonesJoined) => {
              setRematch(null);
              startGame(selections, seatRotations, phonesJoined);
            }}
            onAddDeck={addDeckToLibrary}
            phones={setupPhones}
          />
        );
      }
    }
    if (homeScreen === "newGame") {
      return (
        <PodSetupScreen
          players={sortedLibraryPlayers}
          onChangePlayers={setLibraryPlayers}
          onBack={() => setHomeScreen("welcome")}
          onManagePlayers={() => setHomeScreen("library")}
          onStart={startGame}
          phones={setupPhones}
        />
      );
    }
    if (homeScreen === "library") {
      return (
        <PlayerLibraryScreen
          players={sortedLibraryPlayers}
          onChangePlayers={setLibraryPlayers}
          onBack={() => setHomeScreen("welcome")}
        />
      );
    }
    if (homeScreen === "stats") {
      return <StatsScreen onBack={() => setHomeScreen("welcome")} />;
    }
    if (homeScreen === "gameHistory") {
      return <GameHistoryScreen onBack={() => setHomeScreen("welcome")} />;
    }
    if (homeScreen === "liveGames") {
      return <LiveGamesScreen initial={liveGames} onBack={() => setHomeScreen("welcome")} />;
    }
    return (
      <>
        <WelcomeScreen
          activeGameSummary={activeSnapshot ? summarizeGameSnapshot(activeSnapshot) : null}
          onContinueGame={continueGame}
          onNewGame={() => {
            if (activeSnapshot) {
              setShowEraseActiveGameConfirm(true);
            } else {
              openNewGame();
            }
          }}
          onLibrary={() => setHomeScreen("library")}
          onStats={() => setHomeScreen("stats")}
          onGameHistory={() => setHomeScreen("gameHistory")}
          onTournament={() => setHomeScreen("tournamentSetup")}
          liveGamesCount={liveGames.length}
          wrappedYear={wrappedYear}
          onViewLiveGames={() => setHomeScreen("liveGames")}
        />
        {showEraseActiveGameConfirm && (
          <ConfirmModal
            title="Start a new game?"
            message="This will erase your active game in progress. This can't be undone."
            confirmLabel="Erase & Start New"
            onCancel={() => setShowEraseActiveGameConfirm(false)}
            onConfirm={() => {
              clearGameSnapshot();
              setActiveSnapshot(null);
              setShowEraseActiveGameConfirm(false);
              openNewGame();
            }}
          />
        )}
      </>
    );
  }

  const layoutTemplate = getLayoutTemplate(players.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center justify-between gap-1 border-b border-neutral-800 px-2 py-1 md:gap-2 md:px-4 md:py-2">
        <button
          onClick={() => setShowEndGame(true)}
          className="shrink-0 text-sm font-semibold text-neutral-400 md:text-base tablet:min-h-14 tablet:rounded-full tablet:bg-neutral-800 tablet:px-6 tablet:text-lg"
        >
          🏁 End
        </button>
        <button
          onClick={openTvModal}
          aria-label={tvOn ? "Show on TV (on)" : "Show on TV"}
          className={`tap-target-expand shrink-0 rounded-full px-1.5 py-1 text-base leading-none active:scale-95 md:px-3 md:py-2 md:text-xl tablet:min-h-14 tablet:min-w-16 tablet:text-3xl ${
            tvOn ? "bg-emerald-500/25" : "bg-neutral-800"
          }`}
        >
          📺
        </button>
        <button
          onClick={openPhonesModal}
          aria-label={phonesOn ? "Everyone's phones (on)" : "Everyone's phones"}
          className={`tap-target-expand shrink-0 rounded-full px-1.5 py-1 text-base leading-none active:scale-95 md:px-3 md:py-2 md:text-xl tablet:min-h-14 tablet:min-w-16 tablet:text-3xl ${
            phonesOn ? "bg-emerald-500/25" : "bg-neutral-800"
          }`}
        >
          📱
        </button>
        <button
          onClick={undoPass}
          disabled={!lastPass}
          className="shrink-0 rounded-full bg-neutral-800 px-2.5 py-1.5 text-xs font-bold text-neutral-400 active:scale-95 disabled:opacity-30 md:px-4 md:py-2 md:text-sm tablet:min-h-14 tablet:px-6 tablet:text-lg"
        >
          Undo Pass
        </button>
        {gameStartedAt && turnStartedAtElapsed !== null ? (
          <GameTimer startedAt={gameStartedAt + turnStartedAtElapsed * 1000} />
        ) : (
          <span className="text-sm font-semibold tabular-nums text-neutral-600 md:text-base">0:00</span>
        )}
        <button
          onClick={passTurn}
          disabled={!currentTurnPlayerId}
          className="tap-target-expand shrink-0 rounded-full bg-neutral-800 px-3 py-2 text-xs font-bold text-emerald-400 active:scale-95 disabled:opacity-30 md:px-5 md:py-2.5 md:text-sm tablet:min-h-14 tablet:px-10 tablet:text-xl"
        >
          ⏭️ Pass ⏭️
        </button>
        <div className="flex min-w-8 shrink-0 items-center justify-end">
          {!hasPassedOnce ? (
            <button
              onClick={() => setShowRerollConfirm(true)}
              aria-label="Restart game"
              className="text-lg leading-none md:text-2xl tablet:min-h-14 tablet:min-w-14 tablet:text-4xl"
            >
              🎲
            </button>
          ) : (
            <span className="text-sm font-semibold tabular-nums text-neutral-400 md:text-base">
              Turn {roundNumber}
            </span>
          )}
        </div>
      </header>

      <div
        className="flex-1 gap-1.5 p-1.5"
        style={{
          display: "grid",
          gridTemplateColumns: layoutTemplate.columns,
          gridTemplateRows: layoutTemplate.rows,
          gridTemplateAreas: gridTemplateAreas(layoutTemplate),
        }}
      >
        {players.map((p, i) => {
          const myPlacement = layoutTemplate.placements[i];
          const opponents: OpponentDamage[] = players
            .filter((o) => o.id !== p.id)
            .map((o) => ({ id: o.id, name: o.name, amount: damage[o.id]?.[p.id] ?? 0 }));
          const controls = (
            <PlayerCard
              player={p}
              isFirst={p.id === firstPlayerId}
              isLethal={
                p.life <= 0 ||
                (maxIncomingDamage[p.id] ?? 0) >= COMMANDER_DAMAGE_LETHAL ||
                (poison[p.id] ?? 0) >= POISON_LETHAL
              }
              opponents={opponents}
              poison={poison[p.id] ?? 0}
              radiation={radiation[p.id] ?? 0}
              isCurrentTurn={p.id === currentTurnPlayerId}
              onChangeLife={(delta) => changeLife(p.id, delta)}
              onOpenElimination={() => setEliminationModalPlayerId(p.id)}
              onRevive={() => revivePlayer(p.id)}
              onRotate={() => rotatePlayer(p.id)}
              onOpenCounters={() => setCounterModalPlayerId(p.id)}
              onHonk={
                !phonesOn
                  ? undefined
                  : currentTurnPlayerId && currentTurnPlayerId !== p.id
                  ? () => honk(p.id, currentTurnPlayerId)
                  : null
              }
            />
          );

          return (
            <RotatableCard
              key={p.id}
              rotation={rotations[p.id] ?? 0}
              style={{ gridArea: myPlacement?.area }}
            >
              {phonesOn && p.id in phoneSeats ? (
                <BoardCard
                  player={p}
                  connected={phoneSeats[p.id]}
                  isCurrentTurn={p.id === currentTurnPlayerId}
                  opponents={opponents}
                  poison={poison[p.id] ?? 0}
                  radiation={radiation[p.id] ?? 0}
                  controls={controls}
                />
              ) : (
                controls
              )}
            </RotatableCard>
          );
        })}
      </div>

      {counterModalPlayerId &&
        (() => {
          const p = players.find((pl) => pl.id === counterModalPlayerId);
          if (!p) return null;
          const opponents: OpponentDamage[] = players
            .filter((o) => o.id !== p.id)
            .map((o) => ({ id: o.id, name: o.name, amount: damage[o.id]?.[p.id] ?? 0 }));
          return (
            <CounterModal
              playerName={p.name}
              rotation={rotations[p.id] ?? 0}
              opponents={opponents}
              poison={poison[p.id] ?? 0}
              radiation={radiation[p.id] ?? 0}
              onChangeCommanderDamage={(fromId, delta) => changeDamage(fromId, p.id, delta)}
              onChangePoison={(delta) => changePoison(p.id, delta)}
              onChangeRadiation={(delta) => changeRadiation(p.id, delta)}
              onClose={() => setCounterModalPlayerId(null)}
            />
          );
        })()}

      {eliminationModalPlayerId &&
        (() => {
          const p = players.find((pl) => pl.id === eliminationModalPlayerId);
          if (!p) return null;
          return (
            <EliminationModal
              playerName={p.name}
              rotation={rotations[p.id] ?? 0}
              onPick={(reason) => {
                eliminatePlayer(p.id, reason);
                setEliminationModalPlayerId(null);
              }}
              onCancel={() => setEliminationModalPlayerId(null)}
            />
          );
        })()}

      {showRandomizer && !showPhonesModal && (
        <FirstPlayerRandomizer
          players={players}
          onPicked={setFirstPlayerId}
          onClose={handleRandomizerClose}
          startsOnPhone={phonesOn && starterId !== null && Boolean(phoneSeats[starterId])}
          closeLabel={currentTurnPlayerId === null ? "Start Game" : "Done"}
        />
      )}

      {showRerollConfirm && (
        <ConfirmModal
          title="Restart the game?"
          message="This resets everyone's life, damage, and counters back to a clean slate and re-rolls the first player."
          confirmLabel="Restart"
          onCancel={() => setShowRerollConfirm(false)}
          onConfirm={() => {
            setShowRerollConfirm(false);
            restartGame();
          }}
        />
      )}

      {showTvModal && (
        <ShowOnTvModal
          room={tvRoom}
          error={tvError}
          onRetry={() => startTv(true)}
          onStop={phonesOn ? null : stopTv}
          onClose={() => setShowTvModal(false)}
        />
      )}

      {showPhonesModal && (
        <PhonesModal
          room={tvRoom}
          error={tvError}
          players={players}
          seats={phoneSeats}
          starting={showRandomizer}
          onRetry={() => startTv(false)}
          onTurnOff={turnOffPhones}
          onClose={() => setShowPhonesModal(false)}
        />
      )}

      {showEndGame && (
        <EndGameModal
          players={players}
          saving={saving}
          error={saveError}
          gameStartedAt={gameStartedAt}
          onCancel={() => {
            setShowEndGame(false);
            setSaveError(null);
          }}
          onConfirm={handleEndGame}
          onPauseAndExit={() => {
            setShowEndGame(false);
            pauseAndExit();
          }}
          onAbandon={() => {
            setShowEndGame(false);
            setShowAbandonConfirm(true);
          }}
        />
      )}

      {showAbandonConfirm && (
        <ConfirmModal
          title="Abandon this game?"
          message="This won't be saved to anyone's history and can't be undone."
          confirmLabel="Abandon Game"
          onCancel={() => setShowAbandonConfirm(false)}
          onConfirm={() => {
            setShowAbandonConfirm(false);
            abandonGame();
          }}
        />
      )}

      {victoryFlourish && (
        <VictoryFlourish
          winnerName={victoryFlourish}
          onPlayAgain={tournamentPod ? undefined : playAgain}
          voting={
            finished && (
              <BoardVoting
                players={players}
                phones={phonesOn ? Object.keys(phoneSeats).filter((id) => phoneSeats[id]) : []}
                voting={votingNow()!}
                voterId={ballotPlayerId}
                onPickVoter={setBallotPlayerId}
                onCast={castVote}
                onReveal={() => setFinished({ ...finished, revealed: true })}
              />
            )
          }
          onMainMenu={() => {
            const finishedPod = tournamentPod;
            setVictoryFlourish(null);
            resetToSetup(false);
            if (finishedPod?.mode === "join") {
              setTournamentJoinWinnerName(victoryFlourish);
              setTournamentPod(null);
              setHomeScreen("tournamentJoinComplete");
            } else if (finishedPod?.mode === "organizer") {
              setTournamentPod(null);
              setBracketStartRound(finishedPod.round);
              setHomeScreen("tournamentBracket");
            }
          }}
        />
      )}
    </div>
  );
}
