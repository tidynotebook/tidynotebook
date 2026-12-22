CREATE OR REPLACE FUNCTION public.notesapp_bound_oauth_clients()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:oauth-client-bound')::bigint);
  IF (SELECT count(*) FROM public.auth_oauth_client) >= 1000 THEN
    RAISE EXCEPTION 'notesapp: the OAuth client bound is full' USING ERRCODE = '54000';
  END IF;
  RETURN NEW;
END $function$;
