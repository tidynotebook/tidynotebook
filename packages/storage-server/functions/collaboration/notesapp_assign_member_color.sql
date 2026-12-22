CREATE OR REPLACE FUNCTION public.notesapp_assign_member_color()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW.workspace_id::text)::bigint);
  SELECT min(candidate.slot) INTO NEW.color_slot
  FROM (
    SELECT 0 AS slot
    UNION ALL SELECT color_slot + 1 FROM public.memberships WHERE workspace_id = NEW.workspace_id
  ) candidate
  WHERE NOT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE workspace_id = NEW.workspace_id AND color_slot = candidate.slot
  );
  RETURN NEW;
END $function$;
