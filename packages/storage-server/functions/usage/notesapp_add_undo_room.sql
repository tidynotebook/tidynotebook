-- Keeps what the save of one renamed note paid. The undo of the rename can use
-- these bytes when the account of the owner is full.
CREATE OR REPLACE FUNCTION public.notesapp_add_undo_room(p_workspace_id uuid, p_rename_id uuid, p_text_delta bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.tag_renames r
     SET undo_room = r.undo_room + p_text_delta
   WHERE r.workspace_id = p_workspace_id AND r.id = p_rename_id
     AND r.state = 'renaming' AND p_text_delta BETWEEN 0 AND 2097152;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notesapp: invalid save of a rename' USING ERRCODE = '42501';
  END IF;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_add_undo_room(uuid, uuid, bigint) TO notesapp_app;
