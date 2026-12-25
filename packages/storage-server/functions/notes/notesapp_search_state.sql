-- What the order of a search needs to know of all the live notes: how many
-- there are, how many of them have their words of today, and how long a note is.
-- The dates of a filter are in the time zone of the person.
CREATE OR REPLACE FUNCTION public.notesapp_search_state(p_workspace_id uuid)
 RETURNS TABLE(notes integer, read integer, average_length double precision, zone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT count(*)::integer, count(t.file_id)::integer,
           coalesce(avg(t.length), 0)::double precision,
           coalesce((SELECT p.time_zone FROM public.account_preferences p
                      WHERE p.account_id = public.notesapp_current_account()), 'UTC')
      FROM public.files f
      LEFT JOIN public.note_terms t
        ON t.workspace_id = f.workspace_id AND t.file_id = f.id
       AND t.revision_id = f.head_revision_id
     WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
       AND NOT f.deleted AND f.head_revision_id IS NOT NULL;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_search_state(uuid) TO notesapp_app;
