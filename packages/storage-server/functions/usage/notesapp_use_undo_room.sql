-- Counts the text that the undo of a rename adds to one note when the account
-- of the owner is full, and tells whether it could. The part above the limit
-- comes from the bytes that the rename paid. So all its undos together go no
-- further above the limit than that, however large the notes are now.
CREATE OR REPLACE FUNCTION public.notesapp_use_undo_room(p_workspace_id uuid, p_rename_id uuid, p_text_delta bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  owned record;
  above bigint;
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  IF p_text_delta NOT BETWEEN 0 AND 2097152 THEN
    RAISE EXCEPTION 'notesapp: invalid undo of a rename' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO owned FROM public.notesapp_account_usage(p_workspace_id);
  above := least(p_text_delta, greatest(0,
    owned.used_bytes + p_text_delta - owned.limit_bytes,
    owned.text_bytes + p_text_delta - owned.text_limit_bytes));
  UPDATE public.tag_renames r
     SET undo_room = r.undo_room - above
   WHERE r.workspace_id = p_workspace_id AND r.id = p_rename_id
     AND r.state = 'undoing' AND r.undo_room >= above;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.workspace_usage
     SET bytes_used = bytes_used + p_text_delta, text_bytes = text_bytes + p_text_delta
   WHERE workspace_id = p_workspace_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notesapp: the workspace has no usage record' USING ERRCODE = '23503';
  END IF;
  RETURN true;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_use_undo_room(uuid, uuid, bigint) TO notesapp_app;
