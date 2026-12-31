import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const players = pgTable("players", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  screenName: text("screen_name"),
  email: text("email"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const decks = pgTable("decks", {
  id: uuid("id").primaryKey().defaultRandom(),
  playerId: uuid("player_id")
    .notNull()
    .references(() => players.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  commander: text("commander"),
  colors: text("colors"),
  moxfieldUrl: text("moxfield_url"),
  artCropUrl: text("art_crop_url"),
  flavorText: text("flavor_text"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const games = pgTable("games", {
  id: uuid("id").primaryKey().defaultRandom(),
  playedAt: timestamp("played_at", { withTimezone: true }).notNull().defaultNow(),
  durationSeconds: integer("duration_seconds"),
  podSize: integer("pod_size").notNull(),
  winnerPlayerId: uuid("winner_player_id").references(() => players.id),
  winnerDeckId: uuid("winner_deck_id").references(() => decks.id),
  firstPlayerId: uuid("first_player_id").references(() => players.id),
  notes: text("notes"),
});

export const gameParticipants = pgTable("game_participants", {
  id: uuid("id").primaryKey().defaultRandom(),
  gameId: uuid("game_id")
    .notNull()
    .references(() => games.id, { onDelete: "cascade" }),
  playerId: uuid("player_id")
    .notNull()
    .references(() => players.id),
  deckId: uuid("deck_id").references(() => decks.id),
  seatOrder: integer("seat_order").notNull(),
  startingLife: integer("starting_life").notNull().default(40),
  finalLife: integer("final_life"),
  placement: integer("placement"),
  eliminatedById: uuid("eliminated_by_id").references(() => players.id),
  eliminationReason: text("elimination_reason"),
});

export const gameEvents = pgTable("game_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  gameId: uuid("game_id")
    .notNull()
    .references(() => games.id, { onDelete: "cascade" }),
  elapsedSeconds: integer("elapsed_seconds").notNull(),
  type: text("type").notNull(),
  playerId: uuid("player_id")
    .notNull()
    .references(() => players.id),
  lifeDelta: integer("life_delta"),
  commanderDamageDelta: integer("commander_damage_delta"),
  poisonDelta: integer("poison_delta"),
  radiationDelta: integer("radiation_delta"),
  eliminationReason: text("elimination_reason"),
  turnDurationSeconds: integer("turn_duration_seconds"),
});

export const dailyRecapSent = pgTable(
  "daily_recap_sent",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    summaryDate: text("summary_date").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("daily_recap_sent_player_date_idx").on(table.playerId, table.summaryDate)]
);

export const wrappedEmailSent = pgTable(
  "wrapped_email_sent",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("wrapped_email_sent_player_year_idx").on(table.playerId, table.year)]
);

export const commanderDamage = pgTable("commander_damage", {
  id: uuid("id").primaryKey().defaultRandom(),
  gameId: uuid("game_id")
    .notNull()
    .references(() => games.id, { onDelete: "cascade" }),
  dealtByPlayerId: uuid("dealt_by_player_id")
    .notNull()
    .references(() => players.id),
  dealtToPlayerId: uuid("dealt_to_player_id")
    .notNull()
    .references(() => players.id),
  amount: integer("amount").notNull().default(0),
});

// A live-in-progress game's spectator snapshot — any game (tournament pod
// or quick game) pushes here while it's being played, so the Welcome
// screen can show "Live Games" across every device. Rows are ephemeral:
// pushes stop once the game ends, and stale rows (a crash, a refresh that
// lost the session id) are filtered by age at read time rather than
// relying on cleanup always running — see getLiveGames().
export const activeGames = pgTable("active_games", {
  id: uuid("id").primaryKey().defaultRandom(),
  liveSnapshot: jsonb("live_snapshot").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A TV scoreboard paired to one scoring device. Unlike active_games (one
// row per game, deleted when it ends), a room outlives any single game so
// the TV carries on through Play Again. `id` is the unguessable view link,
// `code` is the short version typed into /tv, and `hostKey` is known only
// to the scoring device, so people with the link can watch but not write.
export const tvRooms = pgTable("tv_rooms", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  hostKey: uuid("host_key").notNull().defaultRandom(),
  state: jsonb("state").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Phone controllers for a room: which player each connected phone is.
// `seatKey` lives only on that phone; claiming the seat again (new phone,
// cleared browser) replaces it, which retires the old one.
export const tableSeats = pgTable(
  "table_seats",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => tvRooms.id, { onDelete: "cascade" }),
    playerId: uuid("player_id").notNull(),
    seatKey: uuid("seat_key").notNull().defaultRandom(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.playerId] })]
);

// What phones asked for ("-3 life", "pass"), in order. The board applies
// them; keeping them here means a tap survives the board being briefly
// asleep. `id` comes from the phone so a retried send can't count twice.
export const tableActions = pgTable(
  "table_actions",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => tvRooms.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    playerId: uuid("player_id").notNull(),
    gameId: uuid("game_id").notNull(),
    action: jsonb("action").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.id] }),
    index("table_actions_room_seq_idx").on(t.roomId, t.seq),
  ]
);

export const tournaments = pgTable("tournaments", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizerPlayerId: uuid("organizer_player_id")
    .notNull()
    .references(() => players.id),
  podSize: integer("pod_size").notNull(),
  currentRound: integer("current_round").notNull().default(1),
  status: text("status").notNull().default("in_progress"),
  winnerPlayerId: uuid("winner_player_id").references(() => players.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tournamentPods = pgTable("tournament_pods", {
  // This id doubles as the share token (/t/[token] resolves straight to
  // this PK) — an unguessable uuid link matches the app's existing no-auth
  // sharing model, so there's no need for a separate token column.
  id: uuid("id").primaryKey().defaultRandom(),
  tournamentId: uuid("tournament_id")
    .notNull()
    .references(() => tournaments.id, { onDelete: "cascade" }),
  round: integer("round").notNull(),
  podIndex: integer("pod_index").notNull(),
  isOrganizerPod: boolean("is_organizer_pod").notNull().default(false),
  isAutoAdvance: boolean("is_auto_advance").notNull().default(false),
  sharedAt: timestamp("shared_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  gameId: uuid("game_id").references(() => games.id),
  winnerPlayerId: uuid("winner_player_id").references(() => players.id),
  liveSnapshot: jsonb("live_snapshot"),
  liveSnapshotUpdatedAt: timestamp("live_snapshot_updated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tournamentPodParticipants = pgTable("tournament_pod_participants", {
  id: uuid("id").primaryKey().defaultRandom(),
  podId: uuid("pod_id")
    .notNull()
    .references(() => tournamentPods.id, { onDelete: "cascade" }),
  playerId: uuid("player_id")
    .notNull()
    .references(() => players.id),
  seatOrder: integer("seat_order").notNull(),
});
