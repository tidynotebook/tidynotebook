CREATE OR REPLACE FUNCTION public.notesapp_task_source_client(p_grant text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT c.client_id FROM public.auth_oauth_consent c
  JOIN public.account_identities ai ON ai.auth_user_id=c.user_id
  WHERE c.id=p_grant AND ai.account_id=public.notesapp_current_account()
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_task_source_client(text) TO notesapp_app;
