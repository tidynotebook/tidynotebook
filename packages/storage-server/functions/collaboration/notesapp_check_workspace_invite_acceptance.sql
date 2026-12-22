CREATE OR REPLACE FUNCTION public.notesapp_check_workspace_invite_acceptance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.notesapp_require_workspace_collaboration(NEW.workspace_id);
  RETURN NEW;
END $function$;
