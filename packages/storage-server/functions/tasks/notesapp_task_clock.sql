CREATE OR REPLACE FUNCTION public.notesapp_task_clock(p_workspace uuid, p_assignee uuid, p_creator uuid)
 RETURNS TABLE(zone text, automatic_minutes integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER ROWS 1
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT coalesce(pref.time_zone, 'UTC'),
         CASE WHEN pref.account_id IS NULL THEN 0 ELSE pref.automatic_reminder_minutes END
  FROM public.memberships m
  LEFT JOIN public.account_preferences pref ON pref.account_id = m.account_id
  WHERE m.workspace_id = p_workspace AND public.notesapp_is_member(p_workspace)
    AND (m.account_id = p_assignee OR (p_assignee IS NULL AND
         (m.account_id = p_creator OR m.role = 'owner')))
  ORDER BY CASE WHEN m.account_id = p_creator THEN 0 ELSE 1 END, m.account_id
  LIMIT 1
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_task_clock(uuid, uuid, uuid) TO notesapp_app;
