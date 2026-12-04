-- Foutmeldingen uit het scherm (4-12-2026). Tot nu toe stonden ze alleen in de log van
-- de container, en die is weg na elke deploy. Nu ook hier, zodat je ze dagen later nog
-- terugvindt: SELECT at, kind, message FROM client_errors ORDER BY at DESC LIMIT 50;
-- De route ruimt meldingen ouder dan 60 dagen op. Veilig om nogmaals te draaien.
CREATE TABLE IF NOT EXISTS "client_errors" (
  "id" bigserial PRIMARY KEY,
  "at" timestamptz NOT NULL DEFAULT now(),
  "user_id" uuid,
  "kind" text NOT NULL DEFAULT 'error',
  "app" text NOT NULL DEFAULT '',
  "url" text NOT NULL DEFAULT '',
  "ua" text NOT NULL DEFAULT '',
  "message" text NOT NULL DEFAULT '',
  "stack" text NOT NULL DEFAULT '',
  "digest" text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS "client_errors_at_idx" ON "client_errors" ("at");
