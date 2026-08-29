import { pgTable, text, uuid, timestamp, jsonb } from "drizzle-orm/pg-core";
import type { SongData } from "@/lib/song";

export const songs = pgTable("songs", {
  id: uuid("id").primaryKey().defaultRandom(),
  challengeId: text("challenge_id").notNull(),
  title: text("title").notNull(),
  data: jsonb("data").$type<SongData>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Song = typeof songs.$inferSelect;
export type NewSong = typeof songs.$inferInsert;
