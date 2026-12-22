CREATE OR REPLACE FUNCTION public.notesapp_workspace_invite_details(p_digest text)
 RETURNS SETOF public.notesapp_pending_workspace_invites
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT v.* FROM public.notesapp_pending_workspace_invites v
  JOIN public.workspace_invitations i ON i.id = v.id
  WHERE i.token_digest = p_digest
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_invite_details(text) TO notesapp_app;
