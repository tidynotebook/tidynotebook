-- Notes for `search_words` which words a change of `note_terms` brought or
-- took away. A row holds at most 1,000 words, because a run of
-- `notesapp_settle_search_words` takes one row or more. The function runs as the
-- owner of the schema, because the runtime role cannot read or write these
-- words.
CREATE OR REPLACE FUNCTION public.notesapp_queue_search_words()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  workspace uuid;
  held text[] := '{}';
  holds text[] := '{}';
BEGIN
  IF TG_OP <> 'INSERT' THEN
    workspace := OLD.workspace_id;
    held := tsvector_to_array(OLD.terms);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    workspace := NEW.workspace_id;
    holds := tsvector_to_array(NEW.terms);
  END IF;
  IF held = holds THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.search_word_changes (workspace_id, added, removed)
  SELECT workspace,
         coalesce(array_agg(changed.word) FILTER (WHERE changed.added), '{}'),
         coalesce(array_agg(changed.word) FILTER (WHERE NOT changed.added), '{}')
    FROM (
      SELECT coalesce(was.word, now.word) AS word, was.word IS NULL AS added,
             (row_number() OVER () - 1) / 1000 AS part
        FROM unnest(held) AS was(word)
        FULL JOIN unnest(holds) AS now(word) ON now.word = was.word
       WHERE was.word IS NULL OR now.word IS NULL
    ) changed
   GROUP BY changed.part;
  RETURN NULL;
END
$function$;
