-- Opslaan met alleen de wijziging (3-12-2026): elk project telt zijn versies. Het
-- scherm stuurt een wijziging tegen de versie die het kent; klopt die niet meer
-- (een tweede venster, een andere computer), dan zegt de server "conflict".
-- Veilig om nogmaals te draaien.
ALTER TABLE "songs" ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 0;
