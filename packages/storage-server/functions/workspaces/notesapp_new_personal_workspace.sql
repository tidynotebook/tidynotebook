CREATE OR REPLACE FUNCTION public.notesapp_new_personal_workspace(p_account uuid, p_workspace uuid, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  INSERT INTO public.workspaces (id, name, personal) VALUES (p_workspace, p_name, true);
  INSERT INTO public.workspace_usage (workspace_id, bytes_used) VALUES (p_workspace, 0);
  INSERT INTO public.workspace_cursors (workspace_id, last_cursor) VALUES (p_workspace, 1);
  INSERT INTO public.memberships (workspace_id, account_id, role) VALUES (p_workspace, p_account, 'owner');
  INSERT INTO public.sync_changes (workspace_id, cursor, entity_kind, entity_id, deleted)
    VALUES (p_workspace, 1, 'membership', p_account, false);
END $function$;
