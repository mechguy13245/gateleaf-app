-- Gateleaf's private persistence only. The deployment operator creates the
-- restricted LOGIN role gateleaf_app separately; no credentials belong here.
BEGIN;

CREATE SCHEMA IF NOT EXISTS gateleaf;
REVOKE ALL ON SCHEMA gateleaf FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA gateleaf TO gateleaf_app;

CREATE TABLE IF NOT EXISTS gateleaf.schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gateleaf.key_check (
  id integer PRIMARY KEY CHECK (id = 1),
  check_value text NOT NULL
);
CREATE TABLE IF NOT EXISTS gateleaf.users (
  id text PRIMARY KEY,
  login text UNIQUE NOT NULL,
  name text NOT NULL,
  salt text NOT NULL,
  verifier text NOT NULL
);
CREATE TABLE IF NOT EXISTS gateleaf.google_identities (
  account text PRIMARY KEY REFERENCES gateleaf.users ON DELETE CASCADE,
  identity text UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS gateleaf.recovery (
  account text PRIMARY KEY REFERENCES gateleaf.users ON DELETE CASCADE,
  code text UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS gateleaf.sessions (
  digest text PRIMARY KEY,
  account text NOT NULL REFERENCES gateleaf.users ON DELETE CASCADE,
  expires bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS gateleaf.trips (
  account text NOT NULL REFERENCES gateleaf.users ON DELETE CASCADE,
  id text NOT NULL,
  room text NOT NULL,
  organizer integer NOT NULL CHECK (organizer IN (0, 1)),
  done integer NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  version integer NOT NULL,
  data text NOT NULL,
  modified bigint NOT NULL,
  expires bigint NOT NULL,
  created_order bigint GENERATED ALWAYS AS IDENTITY,
  PRIMARY KEY (account, id),
  UNIQUE (room, account)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_organizer ON gateleaf.trips (room) WHERE organizer = 1;
CREATE INDEX IF NOT EXISTS sessions_expiry ON gateleaf.sessions (expires);
CREATE INDEX IF NOT EXISTS trips_expiry ON gateleaf.trips (expires);
CREATE TABLE IF NOT EXISTS gateleaf.invitations (
  digest text PRIMARY KEY,
  room text UNIQUE NOT NULL,
  account text NOT NULL,
  title text NOT NULL,
  expires bigint NOT NULL,
  FOREIGN KEY (room, account) REFERENCES gateleaf.trips (room, account) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS gateleaf.limits (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL,
  expires bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS gateleaf.metrics (
  day text NOT NULL,
  event text NOT NULL,
  n integer NOT NULL,
  PRIMARY KEY (day, event)
);

-- Runtime access is server-only and explicitly limited to this schema. Each
-- application operation also enforces the authenticated Gateleaf account.
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['key_check', 'users', 'google_identities', 'recovery', 'sessions', 'trips', 'invitations', 'limits', 'metrics'] LOOP
    EXECUTE format('ALTER TABLE gateleaf.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE gateleaf.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('REVOKE ALL ON TABLE gateleaf.%I FROM PUBLIC, anon, authenticated', name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE gateleaf.%I TO gateleaf_app', name);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'gateleaf' AND tablename = name AND policyname = 'gateleaf_server') THEN
      EXECUTE format('CREATE POLICY gateleaf_server ON gateleaf.%I TO gateleaf_app USING (true) WITH CHECK (true)', name);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON TABLE gateleaf.schema_migrations FROM PUBLIC, anon, authenticated, gateleaf_app;
GRANT SELECT ON TABLE gateleaf.schema_migrations TO gateleaf_app;
GRANT USAGE, SELECT ON SEQUENCE gateleaf.trips_created_order_seq TO gateleaf_app;

INSERT INTO gateleaf.schema_migrations (version)
VALUES ('202612190001_gateleaf_postgres') ON CONFLICT DO NOTHING;
COMMIT;
