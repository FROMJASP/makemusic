-- Gedeelde workspaces, stemmen, reacties en meldingen (5-12-2026, docs/workspace-share.md). Alleen tekst: een
-- workspace is een paar KB JSON (indeling, sneltoetsen, muis), nooit geluid of een project. Alles verdwijnt met het
-- account (ON DELETE CASCADE). Draai op prod, dev en de mini-DB voordat de code live gaat. Veilig om nogmaals te draaien.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role" text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS "shared_workspaces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "about" text NOT NULL DEFAULT '',
  "looks_like" text NOT NULL DEFAULT '',
  "data" jsonb NOT NULL,
  "preview" jsonb NOT NULL,
  "votes" integer NOT NULL DEFAULT 0,
  "comments" integer NOT NULL DEFAULT 0,
  "reports" integer NOT NULL DEFAULT 0,
  "hidden" boolean NOT NULL DEFAULT false,
  "removed" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
-- De galerij: alleen wat zichtbaar is, populair en nieuw zonder sorteren (keyset per 30).
CREATE INDEX IF NOT EXISTS "shared_ws_popular_idx" ON "shared_workspaces" ("votes" DESC, "created_at" DESC, "id" DESC) WHERE NOT "hidden" AND NOT "removed" AND "reports" < 3;
CREATE INDEX IF NOT EXISTS "shared_ws_new_idx" ON "shared_workspaces" ("created_at" DESC, "id" DESC) WHERE NOT "hidden" AND NOT "removed" AND "reports" < 3;
CREATE INDEX IF NOT EXISTS "shared_ws_user_idx" ON "shared_workspaces" ("user_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "shared_workspace_votes" (
  "workspace_id" uuid NOT NULL REFERENCES "shared_workspaces"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("workspace_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "shared_ws_votes_user_idx" ON "shared_workspace_votes" ("user_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "shared_workspace_comments" (
  "id" bigserial PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "shared_workspaces"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "reports" integer NOT NULL DEFAULT 0,
  "removed" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "shared_ws_comments_idx" ON "shared_workspace_comments" ("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "shared_ws_comments_user_idx" ON "shared_workspace_comments" ("user_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "shared_workspace_reports" (
  "id" bigserial PRIMARY KEY,
  "workspace_id" uuid NOT NULL REFERENCES "shared_workspaces"("id") ON DELETE CASCADE,
  "comment_id" bigint NOT NULL DEFAULT 0,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("workspace_id", "comment_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "shared_ws_reports_user_idx" ON "shared_workspace_reports" ("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "shared_ws_reports_at_idx" ON "shared_workspace_reports" ("created_at" DESC);
