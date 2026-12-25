-- Starts a rename of a tag, and lists its notes. A note with p_full tags or
-- more is in the list too, because the index does not hold all its tags.
-- Gives the code of a refusal, or null. The caller holds the workspace lock.
-- An undone rename has only its numbers left, so the oldest of them end when
-- there are more than p_most.
CREATE OR REPLACE FUNCTION public.notesapp_start_tag_rename(p_workspace_id uuid, p_id uuid, p_from text, p_from_key text, p_to text, p_to_key text, p_full integer, p_days integer, p_most integer)
 RETURNS text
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
  IF EXISTS (SELECT 1 FROM public.tag_renames r
      WHERE r.workspace_id = p_workspace_id AND r.id = p_id) THEN
    RETURN 'mutation_reused';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tag_renames r
      WHERE r.workspace_id = p_workspace_id AND r.expires_at > now()
        AND r.state IN ('renaming', 'undoing')) THEN
    RETURN 'tag_rename_open';
  END IF;
  IF (SELECT count(*) FROM public.tag_renames r
      WHERE r.workspace_id = p_workspace_id AND r.expires_at > now()
        AND r.state = 'renamed') >= p_most THEN
    RETURN 'tag_rename_limit';
  END IF;
  IF NOT (SELECT room.enough
      FROM public.notesapp_tag_rename_room(p_workspace_id, p_from_key, p_full) room) THEN
    RETURN CASE WHEN public.notesapp_allows_quota_cleanup(p_workspace_id)
      THEN 'managed_quota' ELSE 'quota' END;
  END IF;
  UPDATE public.tag_renames r SET expires_at = now()
   WHERE r.workspace_id = p_workspace_id AND r.id IN (
     SELECT old.id FROM public.tag_renames old
      WHERE old.workspace_id = p_workspace_id AND old.expires_at > now()
        AND old.state = 'undone'
      ORDER BY old.started_at DESC, old.id
      OFFSET p_most);
  INSERT INTO public.tag_renames (workspace_id, id, from_name, from_key, to_name, to_key, state, expires_at)
  VALUES (p_workspace_id, p_id, p_from, p_from_key, p_to, p_to_key, 'renaming',
          now() + make_interval(days => p_days));
  INSERT INTO public.tag_rename_notes (workspace_id, rename_id, file_id, state)
  SELECT p_workspace_id, p_id, t.file_id, 'waiting'
    FROM public.note_tags t
    JOIN public.files f
      ON f.workspace_id = t.workspace_id AND f.id = t.file_id
     AND f.head_revision_id = t.revision_id AND NOT f.deleted
   WHERE t.workspace_id = p_workspace_id
     AND (p_from_key = ANY (t.keys) OR cardinality(t.keys) >= p_full);
  RETURN NULL;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_start_tag_rename(uuid, uuid, text, text, text, text, integer, integer, integer) TO notesapp_app;
