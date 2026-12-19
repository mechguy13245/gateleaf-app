-- GL-041 shared trip details and GL-042 trip-based retention. Apply before
-- deploying the release that reads these columns; the app fails closed until
-- this version is in gateleaf.schema_migrations. No credentials belong here.
BEGIN;

-- The organizer's switch for showing whitelisted trip details to invited
-- travelers. Only the organizer row's value is used.
ALTER TABLE gateleaf.trips ADD COLUMN IF NOT EXISTS shared integer NOT NULL DEFAULT 1;
-- A date the owner chose with Keep longer, which a recomputed date never
-- shortens. NULL marks a row saved under the earlier 30-day rule.
ALTER TABLE gateleaf.trips ADD COLUMN IF NOT EXISTS kept bigint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'trips_shared_check' AND conrelid = 'gateleaf.trips'::regclass
  ) THEN
    ALTER TABLE gateleaf.trips ADD CONSTRAINT trips_shared_check CHECK (shared IN (0, 1));
  END IF;
  -- Groups and pending links created under GL-010 were promised that only
  -- the title, usernames and declared progress cross accounts. They stay
  -- unshared until the organizer turns sharing on. Runs once.
  IF NOT EXISTS (
    SELECT 1 FROM gateleaf.schema_migrations
    WHERE version = '202612190041_gateleaf_shared_trips_retention'
  ) THEN
    UPDATE gateleaf.trips SET shared = 0
    WHERE organizer = 1
      AND (room IN (SELECT room FROM gateleaf.trips WHERE organizer = 0)
        OR room IN (SELECT room FROM gateleaf.invitations));
  END IF;
END $$;

INSERT INTO gateleaf.schema_migrations (version)
VALUES ('202612190041_gateleaf_shared_trips_retention') ON CONFLICT DO NOTHING;
COMMIT;
