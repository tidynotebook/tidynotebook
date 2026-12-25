-- Whether the server reserves an identifier, so no workspace can take it. The
-- list holds the name of each lock that all the work of the server shares.
CREATE OR REPLACE FUNCTION public.notesapp_reserved_workspace_id(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT hashtext(p_workspace_id::text) IN (
    hashtext('notesapp:installation'),
    hashtext('notesapp:account-events'),
    hashtext('notesapp:archive-jobs'),
    hashtext('notesapp:oauth-client-bound'),
    hashtext('notesapp:oauth-client-expiry'),
    hashtext('notesapp:serial:oauth-resource-seed'),
    hashtext('notesapp:job:sync'),
    hashtext('notesapp:job:attachments'),
    hashtext('notesapp:job:objects'),
    hashtext('notesapp:job:publications'),
    hashtext('notesapp:job:tag-renames'),
    hashtext('notesapp:job:attempts'),
    hashtext('notesapp:job:pending'),
    hashtext('notesapp:job:streams'),
    hashtext('notesapp:job:trials'),
    hashtext('notesapp:job:schedules'),
    hashtext('notesapp:job:planner'),
    hashtext('notesapp:job:sender'),
    hashtext('notesapp:job:removals'),
    hashtext('notesapp:job:oauth-clients'),
    hashtext('notesapp:job:oauth-repeats'),
    hashtext('notesapp:job:usage'),
    hashtext('notesapp:job:notes'),
    hashtext('notesapp:job:workspace-erasure')
  );
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_reserved_workspace_id(uuid) TO notesapp_app;
