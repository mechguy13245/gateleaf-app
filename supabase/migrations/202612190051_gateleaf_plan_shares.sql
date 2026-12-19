-- Read-only plan links (decision GL-052). Apply after
-- 202612190001_gateleaf_postgres.sql with deployment administration access.
-- A row holds one saved trip's encrypted outline snapshot. The public token is
-- stored only as an HMAC digest, plus an encrypted copy for its owner. The
-- composite foreign key removes a link when its trip is deleted or purged,
-- including through account deletion.
BEGIN;

CREATE TABLE IF NOT EXISTS gateleaf.plan_shares (
  digest text PRIMARY KEY,
  account text NOT NULL,
  trip text NOT NULL,
  token text NOT NULL,
  data text NOT NULL,
  updated bigint NOT NULL,
  expires bigint NOT NULL,
  UNIQUE (account, trip),
  FOREIGN KEY (account, trip) REFERENCES gateleaf.trips (account, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS plan_shares_expiry ON gateleaf.plan_shares (expires);

ALTER TABLE gateleaf.plan_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE gateleaf.plan_shares FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE gateleaf.plan_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE gateleaf.plan_shares TO gateleaf_app;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'gateleaf' AND tablename = 'plan_shares' AND policyname = 'gateleaf_server') THEN
    CREATE POLICY gateleaf_server ON gateleaf.plan_shares TO gateleaf_app USING (true) WITH CHECK (true);
  END IF;
END $$;

INSERT INTO gateleaf.schema_migrations (version)
VALUES ('202612190051_gateleaf_plan_shares') ON CONFLICT DO NOTHING;
COMMIT;
