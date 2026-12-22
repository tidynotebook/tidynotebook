CREATE OR REPLACE FUNCTION public.notesapp_require_workspace_collaboration(p_workspace uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  enabled boolean;
BEGIN
  -- Serialize all reservations for this owner, across its workspaces.
  SELECT a.collaboration INTO enabled FROM public.accounts a
    WHERE a.id = public.notesapp_workspace_owner(p_workspace) FOR NO KEY UPDATE;
  IF enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'The workspace owner cannot add members now' USING ERRCODE = 'NA005';
  END IF;
END $function$;
