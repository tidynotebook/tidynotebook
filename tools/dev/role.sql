-- Makes the one database role that `pnpm dev` needs on this computer. A
-- superuser runs this file one time. `pnpm dev` prints the command.
--
-- The role is not a superuser, because a superuser bypasses row level security
-- and the application would then run under other rules than an installation.
-- CREATEDB makes one database for each worktree. CREATEROLE lets the migrations
-- make the application roles. pg_signal_backend lets `pnpm dev reset` end the
-- sessions of those roles before it drops a database.
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF current_setting('server_version_num')::int / 10000 <> 18 THEN
    RAISE EXCEPTION 'Tidy Notebook needs PostgreSQL 18, and this server is %.',
      current_setting('server_version');
  END IF;
  -- A role belongs to the whole server, so a new password here would stop an
  -- installation that uses the same server.
  IF EXISTS (
    SELECT FROM pg_roles
    WHERE rolname IN
      ('notesapp_migrate', 'notesapp_app', 'notesapp_auth', 'notesapp_worker')
  ) AND NOT EXISTS (
    SELECT FROM pg_roles
    WHERE rolname = 'notesapp_migrate'
      AND shobj_description(oid, 'pg_authid') = 'Tidy Notebook development'
  ) THEN
    RAISE EXCEPTION 'This server has the roles of a Tidy Notebook installation. Use another server for development.';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'notesapp_migrate') THEN
    CREATE ROLE notesapp_migrate;
  END IF;
END
$$;

ALTER ROLE notesapp_migrate
  LOGIN PASSWORD 'notesapp_migrate_development'
  CREATEROLE CREATEDB NOSUPERUSER NOBYPASSRLS NOREPLICATION;
GRANT pg_signal_backend TO notesapp_migrate;
COMMENT ON ROLE notesapp_migrate IS 'Tidy Notebook development';

COMMIT;
