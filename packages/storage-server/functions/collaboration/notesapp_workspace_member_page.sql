CREATE OR REPLACE FUNCTION public.notesapp_workspace_member_page(p_workspace uuid, p_after uuid, p_member uuid DEFAULT NULL::uuid)
 RETURNS TABLE(account_id uuid, display_name text, email text, role text, member_count bigint, color_slot integer, owner_workspace_memberships integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace) THEN
    RAISE EXCEPTION 'Workspace access is required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    WITH ordered AS (
      SELECT m.account_id AS id, nullif(u.name, '') AS label, u.email AS address, m.role::text AS access, m.color_slot AS slot,
        row_number() OVER (ORDER BY
          CASE m.role::text WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END,
          lower(coalesce(nullif(u.name, ''), u.email)), m.account_id) AS position
      FROM public.memberships m
      JOIN public.account_identities ai ON ai.account_id = m.account_id
      JOIN public.auth_user u ON u.id = ai.auth_user_id
      WHERE m.workspace_id = p_workspace
    )
    SELECT m.id, m.label, m.address, m.access,
      (SELECT count(*) FROM public.memberships tally WHERE tally.workspace_id = p_workspace), m.slot,
      public.notesapp_owner_workspace_memberships(public.notesapp_workspace_owner(p_workspace), m.id)
    FROM ordered m
    WHERE (p_after IS NULL OR m.position > coalesce((SELECT o.position FROM ordered o WHERE o.id = p_after), 0))
      AND (p_member IS NULL OR m.id = p_member)
    ORDER BY m.position LIMIT 101;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_member_page(uuid, uuid, uuid) TO notesapp_app;
