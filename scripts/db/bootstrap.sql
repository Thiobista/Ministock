-- MiniStock local PostgreSQL bootstrap. Run via `pnpm db:bootstrap`.
--
-- Creates (or validates) a dedicated, unprivileged application role and the
-- application, test and shadow databases owned by it. Safe to re-run:
--   * never drops or alters databases or data,
--   * never changes an existing role's password unless sync_password=on,
--   * refuses to continue if an existing role is over-privileged or an
--     existing database belongs to a different role.
--
-- Inputs (psql variables, non-secret): app_user, app_db, test_db, shadow_db,
-- sync_password (on|off). The password arrives only as a SCRAM-SHA-256
-- verifier in the MINISTOCK_APP_PASSWORD_VERIFIER environment variable, so the
-- plaintext never appears in process arguments, SQL text or server logs.

\set ON_ERROR_STOP on
\set QUIET on

\getenv app_password_verifier MINISTOCK_APP_PASSWORD_VERIFIER
\if :{?app_password_verifier}
\else
  \set fail_message 'MINISTOCK_APP_PASSWORD_VERIFIER is not set; run through pnpm db:bootstrap'
  \ir _fail.sql
\endif

-- The bootstrap itself needs a role that may create roles and databases.
SELECT (rolsuper OR (rolcreaterole AND rolcreatedb)) AS can_bootstrap
FROM pg_roles WHERE rolname = current_user \gset
\if :can_bootstrap
\else
  \set fail_message 'connected role cannot create roles and databases; connect as a superuser (PG_SUPERUSER)'
  \ir _fail.sql
\endif

-- ── Application role ──────────────────────────────────────────────────────
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') AS role_exists \gset
\if :role_exists
  SELECT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS role_privileged,
         rolcanlogin AS role_can_login
  FROM pg_roles WHERE rolname = :'app_user' \gset
  \if :role_privileged
    \set fail_message 'existing application role has SUPERUSER/CREATEDB/CREATEROLE/REPLICATION/BYPASSRLS. Review it, then run: ALTER ROLE <role> NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;'
    \ir _fail.sql
  \endif
  \if :role_can_login
  \else
    \set fail_message 'existing application role cannot LOGIN; refusing to modify it automatically'
    \ir _fail.sql
  \endif
  \if :sync_password
    ALTER ROLE :"app_user" WITH PASSWORD :'app_password_verifier';
    \echo 'role' :app_user ': exists, privileges OK, password SYNCHRONIZED (--sync-password)'
  \else
    \echo 'role' :app_user ': exists, privileges OK, password unchanged'
  \endif
\else
  CREATE ROLE :"app_user" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'app_password_verifier';
  \echo 'role' :app_user ': created (LOGIN, no elevated privileges)'
\endif

-- ── Databases ─────────────────────────────────────────────────────────────
\set target_db :app_db
\ir _database.sql
\set target_db :test_db
\ir _database.sql
\set target_db :shadow_db
\ir _database.sql
