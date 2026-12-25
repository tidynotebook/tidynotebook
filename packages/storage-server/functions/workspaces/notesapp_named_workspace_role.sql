-- The answer of `notesapp_named_workspace_member` for a list of roles.
CREATE OR REPLACE FUNCTION public.notesapp_named_workspace_role(p_roles text[])
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  named text := current_setting('notesapp.workspace_id', true);
BEGIN
  IF pg_input_is_valid(named, 'uuid') AND public.notesapp_member_role(named::uuid) = ANY (p_roles) THEN
    RETURN named::uuid;
  END IF;
  RETURN NULL;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_named_workspace_role(text[]) TO notesapp_app;
