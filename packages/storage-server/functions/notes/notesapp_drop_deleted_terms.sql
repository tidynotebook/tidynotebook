-- Removes the words of notes in Trash, and answers whether more of them can
-- wait. A server of an earlier release does not know `note_terms`, so it moves
-- a note to Trash and leaves the words.
--
-- The lock on the file keeps a restore of the note out, which writes the words
-- again. A file that another transaction holds waits for the next call.
CREATE OR REPLACE FUNCTION public.notesapp_drop_deleted_terms()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  most_notes constant integer := 200;
  removed integer;
BEGIN
  WITH deleted AS MATERIALIZED (
    SELECT file.workspace_id, file.id
      FROM public.files file
      JOIN public.note_terms held
        ON held.workspace_id = file.workspace_id AND held.file_id = file.id
     WHERE file.deleted
     LIMIT most_notes
       FOR UPDATE OF file SKIP LOCKED
  )
  DELETE FROM public.note_terms held USING deleted
   WHERE held.workspace_id = deleted.workspace_id AND held.file_id = deleted.id;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed = most_notes;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_drop_deleted_terms() TO notesapp_app;
