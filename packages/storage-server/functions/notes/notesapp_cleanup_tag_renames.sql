-- Deletes a part of the renames whose time is over, their notes first, and
-- gives the number of deleted rows. The caller asks again until it is 0.
CREATE OR REPLACE FUNCTION public.notesapp_cleanup_tag_renames(p_batch integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  expired record;
  removed integer;
BEGIN
  SELECT r.workspace_id, r.id INTO expired
    FROM public.tag_renames r
   WHERE r.expires_at <= now()
   ORDER BY r.expires_at
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  DELETE FROM public.tag_rename_notes
   WHERE ctid = ANY (ARRAY(
     SELECT n.ctid FROM public.tag_rename_notes n
      WHERE n.workspace_id = expired.workspace_id AND n.rename_id = expired.id
      LIMIT p_batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed < p_batch THEN
    DELETE FROM public.tag_renames r
     WHERE r.workspace_id = expired.workspace_id AND r.id = expired.id;
    removed := removed + 1;
  END IF;
  RETURN removed;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_cleanup_tag_renames(integer) TO notesapp_app;
