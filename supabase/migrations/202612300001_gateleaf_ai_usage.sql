BEGIN;
-- One row per signed-in AI request. No prompt, document, itinerary or result.
CREATE TABLE IF NOT EXISTS gateleaf.ai_usage (
  user_id text NOT NULL,
  livemode boolean NOT NULL,
  request_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('plan','review','rewrite')),
  lease uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  charged_at timestamptz,
  PRIMARY KEY (user_id, livemode, request_id)
);
ALTER TABLE gateleaf.ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gateleaf.ai_usage FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON gateleaf.ai_usage FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON gateleaf.ai_usage FROM authenticated;
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON gateleaf.ai_usage TO gateleaf_billing;
DROP POLICY IF EXISTS ai_usage_billing_role ON gateleaf.ai_usage;
CREATE POLICY ai_usage_billing_role ON gateleaf.ai_usage FOR ALL TO gateleaf_billing USING (true) WITH CHECK (true);
INSERT INTO gateleaf.schema_migrations (version) VALUES ('202612300001_gateleaf_ai_usage') ON CONFLICT DO NOTHING;
COMMIT;
