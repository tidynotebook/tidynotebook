-- The server names the workspace of a transaction in `notesapp.workspace_id`.
-- An access policy calls this function as `(select ...)`, so one answer serves
-- every row of that workspace in a statement. Null decides nothing: the policy
-- then asks `notesapp_is_member` for the row, also when the name is missing,
-- wrong or not a UUID. The name can therefore never change which rows pass.
CREATE OR REPLACE FUNCTION public.notesapp_named_workspace_member()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  named text := current_setting('notesapp.workspace_id', true);
BEGIN
  IF pg_input_is_valid(named, 'uuid') AND public.notesapp_is_member(named::uuid) THEN
    RETURN named::uuid;
  END IF;
  RETURN NULL;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_named_workspace_member() TO notesapp_app;
