-- Starts a rename of a tag, and lists its notes. A note with p_full tags or
-- more is in the list too, because the index does not hold all its tags.
CREATE OR REPLACE FUNCTION public.notesapp_start_tag_rename(p_workspace_id uuid, p_id uuid, p_from text, p_to text, p_key text, p_full integer, p_days integer)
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
  PERFORM public.notesapp_require_writable(p_workspace_id);
  INSERT INTO public.tag_renames (workspace_id, id, from_name, to_name, state, expires_at)
  VALUES (p_workspace_id, p_id, p_from, p_to, 'renaming',
          now() + make_interval(days => p_days));
  INSERT INTO public.tag_rename_notes (workspace_id, rename_id, file_id, state)
  SELECT p_workspace_id, p_id, t.file_id, 'waiting'
    FROM public.note_tags t
    JOIN public.files f
      ON f.workspace_id = t.workspace_id AND f.id = t.file_id
     AND f.head_revision_id = t.revision_id AND NOT f.deleted
   WHERE t.workspace_id = p_workspace_id
     AND (p_key = ANY (t.keys) OR cardinality(t.keys) >= p_full);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_start_tag_rename(uuid, uuid, text, text, text, integer, integer) TO notesapp_app;
