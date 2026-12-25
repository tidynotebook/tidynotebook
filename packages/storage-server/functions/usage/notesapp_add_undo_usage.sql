-- Counts the text that the undo of a rename adds to one note, also when the
-- account of the owner is full. An undo must always be possible, and it saves
-- each renamed note one time at most, so it cannot grow without end.
CREATE OR REPLACE FUNCTION public.notesapp_add_undo_usage(p_workspace_id uuid, p_rename_id uuid, p_file_id uuid, p_text_delta bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor')
    OR p_text_delta NOT BETWEEN 0 AND 2097152
    OR NOT EXISTS (SELECT 1 FROM public.tag_rename_notes n
        JOIN public.tag_renames r ON r.workspace_id = n.workspace_id AND r.id = n.rename_id
       WHERE n.workspace_id = p_workspace_id AND n.rename_id = p_rename_id
         AND n.file_id = p_file_id AND n.state = 'renamed' AND r.state = 'undoing') THEN
    RAISE EXCEPTION 'notesapp: invalid undo of a rename' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  UPDATE public.workspace_usage
     SET bytes_used = bytes_used + p_text_delta, text_bytes = text_bytes + p_text_delta
   WHERE workspace_id = p_workspace_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notesapp: the workspace has no usage record' USING ERRCODE = '23503';
  END IF;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_add_undo_usage(uuid, uuid, uuid, bigint) TO notesapp_app;
