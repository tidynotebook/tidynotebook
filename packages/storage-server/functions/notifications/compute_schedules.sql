CREATE OR REPLACE FUNCTION public.compute_schedules()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE request public.schedule_requests%ROWTYPE; space uuid; task_key uuid; last_task uuid; processed integer := 0;
BEGIN
  SELECT * INTO request FROM public.schedule_requests ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF request.task_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(request.workspace_id::text)::bigint);
    PERFORM public.notesapp_compute_task_schedule(request.workspace_id,request.task_id,false,request.requested_at);
    DELETE FROM public.schedule_requests WHERE id=request.id;
    RETURN 1;
  END IF;
  IF NOT EXISTS (SELECT FROM public.account_preferences p WHERE p.account_id=request.account_id AND p.task_preference_version=request.preference_version) THEN
    DELETE FROM public.schedule_requests WHERE id=request.id;
    RETURN 1;
  END IF;
  SELECT t.workspace_id INTO space FROM public.tasks t WHERE t.assignee_id=request.account_id
    AND (request.after_workspace IS NULL OR (t.workspace_id,t.id)>(request.after_workspace,request.after_task))
    ORDER BY t.workspace_id,t.id LIMIT 1;
  IF space IS NULL THEN
    DELETE FROM public.schedule_requests WHERE id=request.id;
    RETURN 1;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(space::text)::bigint);
  FOR task_key IN SELECT t.id FROM public.tasks t WHERE t.assignee_id=request.account_id AND t.workspace_id=space
    AND (request.after_workspace IS DISTINCT FROM space OR t.id>request.after_task)
    ORDER BY t.id LIMIT 64
  LOOP
    PERFORM public.notesapp_compute_task_schedule(space,task_key,true,request.requested_at);
    last_task := task_key;
    processed := processed+1;
  END LOOP;
  IF last_task IS NOT NULL THEN
    UPDATE public.schedule_requests SET after_workspace=space,after_task=last_task WHERE id=request.id;
  END IF;
  RETURN processed;
END $function$;
GRANT EXECUTE ON FUNCTION public.compute_schedules() TO notesapp_worker;
