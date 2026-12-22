CREATE OR REPLACE FUNCTION public.notesapp_operator_hosted_plan_controls_source_revision(p_account uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT (a.hosted_plan->>'controlsSourceRevision')::bigint
    FROM public.accounts a
    WHERE a.id = p_account AND a.removed_at IS NULL
      AND a.hosted_plan->>'controlsRevision' = a.controls_revision::text
      AND public.notesapp_is_operator()
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_hosted_plan_controls_source_revision(uuid) TO notesapp_app;
