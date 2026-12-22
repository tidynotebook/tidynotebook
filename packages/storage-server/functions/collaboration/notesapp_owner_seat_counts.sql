CREATE OR REPLACE FUNCTION public.notesapp_owner_seat_counts(p_owner uuid, p_emails text[])
 RETURNS TABLE(members_used integer, pending_invites integer, additional_places integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH owned AS MATERIALIZED (
    SELECT m.workspace_id FROM public.memberships m
      JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
    WHERE m.account_id = p_owner AND m.role = 'owner'
  ), counted AS MATERIALIZED (
    SELECT DISTINCT m.account_id FROM public.memberships m JOIN owned USING (workspace_id)
    WHERE m.account_id <> p_owner
  ), addresses AS MATERIALIZED (
    SELECT lower(btrim(u.email)) AS email FROM public.account_identities ai
      JOIN public.auth_user u ON u.id = ai.auth_user_id
    WHERE ai.account_id = p_owner OR ai.account_id IN (SELECT account_id FROM counted)
  ), reserved AS MATERIALIZED (
    SELECT DISTINCT i.email FROM public.workspace_invitations i JOIN owned USING (workspace_id)
    WHERE i.status = 'pending' AND i.expires_at > now()
      AND i.email NOT IN (SELECT email FROM addresses)
  )
  SELECT (SELECT count(*) FROM counted)::integer,
    (SELECT count(*) FROM reserved)::integer,
    (SELECT count(*) FROM (
      SELECT unnest(p_emails) AS email
      EXCEPT SELECT email FROM addresses
      EXCEPT SELECT email FROM reserved
    ) candidates)::integer
$function$;
