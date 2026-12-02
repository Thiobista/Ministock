-- Included by bootstrap.sql once per database. Input: target_db, app_user.
SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'target_db') AS db_exists \gset
\if :db_exists
  SELECT pg_get_userbyid(datdba) = :'app_user' AS db_owned
  FROM pg_database WHERE datname = :'target_db' \gset
  \if :db_owned
    \echo 'database' :target_db ': exists, owned by' :app_user
  \else
    \set fail_message 'a database with this name exists but is owned by a different role; refusing to touch it'
    \echo 'database' :target_db ': OWNED BY ANOTHER ROLE'
    \ir _fail.sql
  \endif
\else
  CREATE DATABASE :"target_db" OWNER :"app_user";
  \echo 'database' :target_db ': created, owner' :app_user
\endif

-- Only the owner (and superusers) may connect; idempotent.
REVOKE ALL ON DATABASE :"target_db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"target_db" TO :"app_user";
