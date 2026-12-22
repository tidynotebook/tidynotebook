CREATE OR REPLACE FUNCTION public.notesapp_lock_membership_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM 1 FROM public.accounts a WHERE a.id = public.notesapp_workspace_owner(NEW.workspace_id) FOR NO KEY UPDATE;
  RETURN NEW;
END $function$;
