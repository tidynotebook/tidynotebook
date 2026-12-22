CREATE OR REPLACE FUNCTION public.notesapp_oauth_pair_held(p_client text, p_user text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()
   AND granted AND objsubid = 2
   AND classid::bigint = (hashtext('notesapp:oauth-pair')::bigint & 4294967295)
   AND objid::bigint = (hashtext(p_client || ':' || public.notesapp_oauth_account(p_user)::text)::bigint & 4294967295));
$function$;
