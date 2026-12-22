CREATE OR REPLACE FUNCTION public.notesapp_guard_publication_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE allowed boolean;
BEGIN
  SELECT (a.plan_limits ->> 'publishing')::boolean INTO allowed
    FROM public.accounts a WHERE a.id = public.notesapp_workspace_owner(NEW.workspace_id)
    FOR SHARE;
  IF allowed IS FALSE THEN
    RAISE EXCEPTION 'notesapp: publishing is unavailable' USING ERRCODE = 'NA008';
  END IF;
  RETURN NEW;
END $function$;
