import { pgTable, text, uuid, timestamp, jsonb, integer, primaryKey, boolean, bigserial, bigint } from "drizzle-orm/pg-core";
import type { SongData } from "@/lib/song";
import type { SharedPayload, SharedPreview } from "@/lib/workspaceShare";

/** Een account. Het wachtwoord staat er alleen als scrypt-hash met zout in. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  /** Leeg bij een account dat alleen via Google of Discord inlogt. */
  passwordHash: text("password_hash"),
  /** Persoonlijke voorkeuren die met je meegaan naar elke computer (de indeling van de studio). */
  prefs: jsonb("prefs").$type<{ layout?: unknown; workspaces?: unknown; templates?: unknown; presets?: unknown; collections?: unknown; themes?: unknown }>(),
  /** "admin" mag gedeelde workspaces en reacties van anderen weghalen (drizzle/0010); anders leeg. */
  role: text("role").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;

/**
 * Een ingelogde sessie. In de cookie staat een willekeurig token; hier alleen de
 * sha256 daarvan, zodat een uitgelekte database niemand inlogt.
 */
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Een gekoppelde inlog van buiten (Google, Discord): wie het daar is, en van wie hier. */
export const identities = pgTable(
  "identities",
  {
    provider: text("provider").notNull(),
    subject: text("subject").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: text("email"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.subject] })],
);

/** Een link uit een wachtwoord-vergeten-mail: alleen de sha256 van het token, één keer te gebruiken. */
export const passwordResets = pgTable("password_resets", {
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const songs = pgTable("songs", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Van wie het project is. Leeg alleen bij projecten van voor de accounts. */
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  challengeId: text("challenge_id").notNull(),
  title: text("title").notNull(),
  data: jsonb("data").$type<SongData>().notNull(),
  /** Telt bij elke keer opslaan op; een wijziging komt alleen aan tegen de versie die de server heeft (drizzle/0007). */
  version: integer("version").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Song = typeof songs.$inferSelect;
export type NewSong = typeof songs.$inferInsert;

/** Een opname bij een stuk. Het geluid staat op schijf, hier alleen de gegevens. */
export const takes = pgTable("takes", {
  id: uuid("id").primaryKey().defaultRandom(),
  songId: uuid("song_id")
    .notNull()
    .references(() => songs.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /**
   * Waar het geluid staat. "local" betekent: in de browser van de computer
   * waarop is gespeeld, en dan is `file` leeg. "server" is de oude manier.
   */
  storage: text("storage").notNull().default("local"),
  file: text("file").notNull().default(""),
  mime: text("mime").notNull(),
  durationMs: integer("duration_ms").notNull().default(0),
  /** Handmatige verschuiving in milliseconden, om de opname gelijk te leggen. */
  offsetMs: integer("offset_ms").notNull().default(0),
  /** Bij welke maat de opname begon, geteld over alle delen heen. */
  startBar: integer("start_bar").notNull().default(0),
  /** Hoeveel maten de opname beslaat. Bij een lus is dat de lengte van de lus. */
  barCount: integer("bar_count").notNull().default(0),
  /** Het tempo waarop gespeeld werd; zonder dat weet je niet waar een maat ligt. */
  bpm: integer("bpm").notNull().default(92),
  /** De hoeveelste ronde van de lus. Nul als er niet in een lus is opgenomen. */
  lap: integer("lap").notNull().default(0),
  /** Op welk spoor deze opname staat. Leeg betekent: het eerste spoor. */
  trackId: text("track_id").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type Take = typeof takes.$inferSelect;

// ---------------------------------------------------------------- gedeelde workspaces (drizzle/0010, docs/workspace-share.md)

/** Een gedeelde workspace: alleen tekst, schoongemaakt met `cleanSharedPayload` (src/lib/workspaceShare.ts). */
export const sharedWorkspaces = pgTable("shared_workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  about: text("about").notNull().default(""),
  looksLike: text("looks_like").notNull().default(""),
  data: jsonb("data").$type<SharedPayload>().notNull(),
  preview: jsonb("preview").$type<SharedPreview>().notNull(),
  votes: integer("votes").notNull().default(0),
  comments: integer("comments").notNull().default(0),
  reports: integer("reports").notNull().default(0),
  /** Door de maker verborgen. */
  hidden: boolean("hidden").notNull().default(false),
  /** Door beheer weggehaald. */
  removed: boolean("removed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Eén stem per gebruiker per workspace (de sleutel). */
export const sharedWorkspaceVotes = pgTable(
  "shared_workspace_votes",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => sharedWorkspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);

/** Een reactie: platte tekst (`plainText`), nooit HTML. */
export const sharedWorkspaceComments = pgTable("shared_workspace_comments", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => sharedWorkspaces.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  reports: integer("reports").notNull().default(0),
  removed: boolean("removed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Een melding van misbruik; comment_id 0 is de workspace zelf. Eén per gebruiker per ding. */
export const sharedWorkspaceReports = pgTable("shared_workspace_reports", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => sharedWorkspaces.id, { onDelete: "cascade" }),
  commentId: bigint("comment_id", { mode: "number" }).notNull().default(0),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
