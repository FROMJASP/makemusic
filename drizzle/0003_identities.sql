-- Inloggen met Google en Discord: een account kan zonder wachtwoord bestaan, en
-- heeft nul of meer gekoppelde identiteiten. Veilig om nogmaals te draaien.
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;
CREATE TABLE IF NOT EXISTS "identities" (
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"email" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	PRIMARY KEY ("provider", "subject")
);
CREATE INDEX IF NOT EXISTS "identities_user_id_idx" ON "identities" ("user_id");
