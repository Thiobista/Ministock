-- Included to abort the bootstrap with a readable error and non-zero exit
-- code (ON_ERROR_STOP). Input: fail_message.
SET ministock.bootstrap_error = :'fail_message';
DO $$ BEGIN RAISE EXCEPTION 'MiniStock bootstrap: %', current_setting('ministock.bootstrap_error'); END $$;
