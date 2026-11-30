-- Persoonlijke voorkeuren per account (de indeling van de studio), zodat je op
-- een andere computer je eigen indeling hebt. Veilig om nogmaals te draaien.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "prefs" jsonb;
