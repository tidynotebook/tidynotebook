CREATE OR REPLACE FUNCTION public.notesapp_notify_account_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  changed uuid;
BEGIN
  FOR changed IN
    WITH controls AS (
      SELECT n.id, (n.collaboration IS DISTINCT FROM o.collaboration OR
        n.member_limit IS DISTINCT FROM o.member_limit OR
        n.plan_limits IS DISTINCT FROM o.plan_limits) AS collaboration_changed
      FROM new_rows n JOIN old_rows o ON o.id = n.id
      WHERE n.state IS DISTINCT FROM o.state
        OR n.removed_at IS DISTINCT FROM o.removed_at
        OR n.controls_revision IS DISTINCT FROM o.controls_revision
        OR n.collaboration IS DISTINCT FROM o.collaboration
        OR n.member_limit IS DISTINCT FROM o.member_limit
        OR n.plan_limits IS DISTINCT FROM o.plan_limits
    ), workspaces AS (
      SELECT m.workspace_id FROM public.memberships m JOIN controls c ON c.id = m.account_id
      WHERE m.role = 'owner' AND c.collaboration_changed
    )
    SELECT id FROM controls
    UNION
    SELECT m.account_id FROM public.memberships m JOIN workspaces w ON w.workspace_id = m.workspace_id
      WHERE m.role <> 'owner'
    UNION
    SELECT ai.account_id FROM public.workspace_invitations i
      JOIN workspaces w ON w.workspace_id = i.workspace_id
      JOIN public.auth_user u ON lower(btrim(u.email)) = i.email
      JOIN public.account_identities ai ON ai.auth_user_id = u.id
      WHERE i.status = 'pending' AND i.expires_at > now() AND u.email_verified
    ORDER BY 1
  LOOP
    PERFORM pg_notify('notesapp_sync', 'a:' || changed::text);
  END LOOP;
  RETURN NULL;
END $function$;
