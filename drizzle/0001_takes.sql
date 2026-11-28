-- De takes-tabel. Lokaal ontstaan met db:push, nooit als migratie vastgelegd,
-- en daardoor nooit op prod of dev aangemaakt. Veilig om nogmaals te draaien.
CREATE TABLE IF NOT EXISTS "takes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"song_id" uuid NOT NULL REFERENCES "songs"("id") ON DELETE CASCADE,
	"name" text NOT NULL,
	"storage" text DEFAULT 'local' NOT NULL,
	"file" text DEFAULT '' NOT NULL,
	"mime" text NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"offset_ms" integer DEFAULT 0 NOT NULL,
	"start_bar" integer DEFAULT 0 NOT NULL,
	"bar_count" integer DEFAULT 0 NOT NULL,
	"bpm" integer DEFAULT 92 NOT NULL,
	"lap" integer DEFAULT 0 NOT NULL,
	"track_id" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
