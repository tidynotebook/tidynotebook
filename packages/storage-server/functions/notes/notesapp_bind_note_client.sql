-- Binds a client of a live note to the account that uses it.
--
-- The function takes no workspace lock. The key share lock on the file orders
-- it with a permanent deletion: `notesapp_purge_files` removes the file before
-- the bindings. A save locks its files FOR NO KEY UPDATE, which a key share
-- lock passes, so a binding waits only for a save that adds the same binding.
CREATE OR REPLACE FUNCTION public.notesapp_bind_note_client(p_workspace uuid, p_file uuid, p_epoch integer, p_client bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  caller_role text;
  binding public.note_client_bindings%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.files
    WHERE workspace_id = p_workspace AND id = p_file FOR KEY SHARE;
  caller_role := public.notesapp_member_role(p_workspace);
  IF caller_role IS NULL OR NOT public.notesapp_workspace_live_collaboration(p_workspace) OR NOT EXISTS (
    SELECT 1 FROM public.note_documents d JOIN public.files f
    ON f.workspace_id = d.workspace_id AND f.id = d.file_id
    WHERE d.workspace_id = p_workspace AND d.file_id = p_file AND d.epoch = p_epoch AND NOT f.deleted
  ) THEN RETURN false; END IF;
  INSERT INTO public.note_client_bindings (workspace_id, file_id, epoch, client_id, account_id, can_write)
    VALUES (p_workspace, p_file, p_epoch, p_client, caller, caller_role <> 'viewer' AND public.notesapp_workspace_writable(p_workspace))
    ON CONFLICT (workspace_id, file_id, epoch, client_id) DO UPDATE
    SET can_write = true
    WHERE public.note_client_bindings.account_id = caller
      AND NOT public.note_client_bindings.can_write AND excluded.can_write;
  SELECT * INTO binding FROM public.note_client_bindings
    WHERE workspace_id = p_workspace AND file_id = p_file AND epoch = p_epoch AND client_id = p_client;
  RETURN binding.account_id = caller;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_bind_note_client(uuid, uuid, integer, bigint) TO notesapp_app;
