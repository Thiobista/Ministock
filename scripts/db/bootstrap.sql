-- Idempotent local setup: dedicated non-superuser role + app and test databases.
-- Run through `pnpm db:bootstrap`, which supplies the psql variables below
-- from .env. Existing roles/databases are left untouched.
\set ON_ERROR_STOP on

-- CREATEDB is required only so `prisma migrate dev` can create its
-- temporary shadow database. The role is not a superuser.
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEROLE CREATEDB',
              :'app_user', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user')
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'app_db', :'app_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'app_db')
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'test_db', :'app_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'test_db')
\gexec

SELECT rolname AS role, rolsuper AS superuser, rolcreatedb AS createdb
FROM pg_roles WHERE rolname = :'app_user';
SELECT datname AS database, pg_get_userbyid(datdba) AS owner
FROM pg_database WHERE datname IN (:'app_db', :'test_db') ORDER BY datname;
