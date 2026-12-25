-- The storage that a rename of a tag and its undo need, and whether the owner
-- of the workspace has it. Each note gets two versions, and the text of the
-- old one is stored already. The last MiB of an account is not for new text.
CREATE OR REPLACE FUNCTION public.notesapp_tag_rename_room(p_workspace_id uuid, p_key text, p_full integer)
 RETURNS TABLE(bytes bigint, enough boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  needed bigint;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  SELECT coalesce(sum(c.size + 2 * (1024 + 512)), 0)::bigint INTO needed
    FROM public.note_tags t
    JOIN public.files f
      ON f.workspace_id = t.workspace_id AND f.id = t.file_id
     AND f.head_revision_id = t.revision_id AND NOT f.deleted
    JOIN public.revisions v
      ON v.workspace_id = f.workspace_id AND v.id = f.head_revision_id
    JOIN public.contents c
      ON c.workspace_id = v.workspace_id AND c.digest = v.content_digest
   WHERE t.workspace_id = p_workspace_id
     AND (p_key = ANY (t.keys) OR cardinality(t.keys) >= p_full);
  RETURN QUERY
    SELECT needed,
           needed = 0
           OR (used.bytes + needed <= a.limit_bytes - 1048576
             AND (a.text_limit_bytes IS NULL
               OR used.texts + needed <= a.text_limit_bytes - 1048576))
      FROM public.accounts a
     CROSS JOIN LATERAL (
       SELECT coalesce(sum(u.bytes_used), 0) AS bytes, coalesce(sum(u.text_bytes), 0) AS texts
         FROM public.workspace_usage u
         JOIN public.memberships m ON m.workspace_id = u.workspace_id
         JOIN public.workspaces w ON w.id = u.workspace_id AND w.deleting_at IS NULL
        WHERE m.account_id = a.id AND m.role = 'owner'
     ) used
     WHERE a.id = public.notesapp_workspace_owner(p_workspace_id);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_tag_rename_room(uuid, text, integer) TO notesapp_app;
