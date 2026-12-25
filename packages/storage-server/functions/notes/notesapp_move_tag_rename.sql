-- Moves a rename to its next state, and the end of its undo when that is less
-- than p_days away. Gives the code of a refusal, or null. The caller holds the
-- workspace lock.
--
-- An undo waits for the undo of each newer rename that took the new tag of this
-- one further in the same notes. Without that order the old tag could not come
-- back. A complete rename or undo keeps only the rows that say something.
CREATE OR REPLACE FUNCTION public.notesapp_move_tag_rename(p_workspace_id uuid, p_id uuid, p_state text, p_days integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  held record;
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  SELECT r.state, r.to_key, r.started_at INTO held
    FROM public.tag_renames r
   WHERE r.workspace_id = p_workspace_id AND r.id = p_id AND r.expires_at > now()
     FOR UPDATE;
  IF NOT FOUND OR (held.state, p_state) NOT IN (
      ('renaming', 'renamed'), ('renaming', 'undoing'), ('renamed', 'undoing'),
      ('undoing', 'undone')) THEN
    RAISE EXCEPTION 'notesapp: the rename cannot take this state'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_state = 'undoing' THEN
    IF EXISTS (SELECT 1 FROM public.tag_renames r
        WHERE r.workspace_id = p_workspace_id AND r.id <> p_id AND r.expires_at > now()
          AND r.state IN ('renaming', 'undoing')) THEN
      RETURN 'tag_rename_open';
    END IF;
    IF EXISTS (SELECT 1 FROM public.tag_renames r
        WHERE r.workspace_id = p_workspace_id AND r.id <> p_id AND r.expires_at > now()
          AND r.state = 'renamed' AND r.started_at > held.started_at
          AND (r.from_key = held.to_key
            OR starts_with(r.from_key, held.to_key || '/')
            OR starts_with(held.to_key, r.from_key || '/'))
          AND EXISTS (SELECT 1 FROM public.tag_rename_notes later
            JOIN public.tag_rename_notes own
              ON own.workspace_id = later.workspace_id AND own.file_id = later.file_id
             AND own.rename_id = p_id AND own.state = 'renamed'
           WHERE later.workspace_id = r.workspace_id AND later.rename_id = r.id
             AND later.state = 'renamed')) THEN
      RETURN 'tag_rename_newer';
    END IF;
  END IF;
  IF p_state IN ('renamed', 'undone') THEN
    DELETE FROM public.tag_rename_notes n
     WHERE n.workspace_id = p_workspace_id AND n.rename_id = p_id
       AND (n.state IN ('waiting', 'same') OR (p_state = 'undone' AND n.state = 'kept'));
  END IF;
  UPDATE public.tag_renames r
     SET state = p_state,
         expires_at = greatest(r.expires_at, now() + make_interval(days => p_days))
   WHERE r.workspace_id = p_workspace_id AND r.id = p_id;
  RETURN NULL;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_move_tag_rename(uuid, uuid, text, integer) TO notesapp_app;
