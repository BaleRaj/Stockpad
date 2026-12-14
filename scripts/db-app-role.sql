-- scripts/db-app-role.sql — a separate database account for StockPad (optional, recommended).
--
-- StockPad then connects as "stockpad_app", which can only read and write StockPad's rows:
-- it cannot drop tables, create other accounts or run programs on the computer, as the main
-- "postgres" account can. Updates (migration_v3.sql etc.) and backups restores still use "postgres".
--
-- Run once, as postgres, on the StockPad database (it asks for the new account's password):
--   psql -U postgres -d stockpad -f scripts\db-app-role.sql
-- Then in .env:
--   DATABASE_URL="postgresql://stockpad_app:THE_PASSWORD@localhost:5432/stockpad?schema=public"
-- and restart StockPad. Safe to run again (for example to change the password).

\set ON_ERROR_STOP on

\if :{?app_password}
\else
  \prompt 'New password for stockpad_app: ' app_password
\endif

SELECT format('CREATE ROLE stockpad_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockpad_app') \gexec
SELECT format('ALTER ROLE stockpad_app LOGIN PASSWORD %L', :'app_password') \gexec
ALTER ROLE stockpad_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

SELECT format('GRANT CONNECT ON DATABASE %I TO stockpad_app', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO stockpad_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stockpad_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO stockpad_app;

-- Tables and sequences that later updates create (run as postgres) get the same rights.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stockpad_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO stockpad_app;

-- The activity log can be added to but never changed or deleted by the app.
-- (migration_v3.sql does the same when it runs after this script.)
DO $$ BEGIN
  IF to_regclass('public."ActivityLog"') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "ActivityLog" FROM stockpad_app;
  END IF;
END $$;

-- Nobody but the owner may create objects in the schema.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

\echo 'stockpad_app is ready. Put it in DATABASE_URL in .env and restart StockPad.'
