CREATE OR REPLACE FUNCTION public.notesapp_verified_workspace_email(p_account uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT lower(btrim(u.email)) FROM public.account_identities ai
  JOIN public.auth_user u ON u.id = ai.auth_user_id
  WHERE ai.account_id = p_account AND u.email_verified
$function$;
