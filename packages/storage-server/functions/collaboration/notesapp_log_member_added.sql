CREATE OR REPLACE FUNCTION public.notesapp_log_member_added()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.notesapp_record_membership_event(
    public.notesapp_workspace_owner(NEW.workspace_id), NEW.account_id, NEW.workspace_id, true);
  RETURN NEW;
END $function$;
