-- Indexen voor veel projecten en takes per account (1-12-2026). Zonder de eerste
-- doorzocht Postgres de hele takes-tabel om de takes van één project te vinden.
-- De tweede geeft de Projects-lijst (nieuwste eerst, 50 tegelijk) zonder sorteren.
-- Veilig om nogmaals te draaien.
CREATE INDEX IF NOT EXISTS "takes_song_id_idx" ON "takes" ("song_id");
CREATE INDEX IF NOT EXISTS "songs_user_updated_idx" ON "songs" ("user_id", "updated_at" DESC);
