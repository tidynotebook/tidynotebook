CREATE OR REPLACE FUNCTION public.notesapp_named_workspace_member()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  named text := current_setting('notesapp.workspace_id', true);
BEGIN
  IF pg_input_is_valid(named, 'uuid') AND public.notesapp_is_member(named::uuid) THEN
    RETURN named::uuid;
  END IF;
  RETURN NULL;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_named_workspace_member() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_named_workspace_member() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_named_workspace_role(p_roles text[])
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  named text := current_setting('notesapp.workspace_id', true);
BEGIN
  IF pg_input_is_valid(named, 'uuid') AND public.notesapp_member_role(named::uuid) = ANY (p_roles) THEN
    RETURN named::uuid;
  END IF;
  RETURN NULL;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_named_workspace_role(text[]) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_named_workspace_role(text[]) TO notesapp_app;
--> statement-breakpoint
alter policy workspace_read on attachment_objects
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on attachment_objects;
--> statement-breakpoint
create policy workspace_insert on attachment_objects for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on attachment_objects for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on attachment_objects for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
drop policy workspace_write on changesets;
--> statement-breakpoint
create policy workspace_insert on changesets for insert to notesapp_app
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (actor_account_id = notesapp_current_account()));
--> statement-breakpoint
create policy workspace_update on changesets for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (actor_account_id = notesapp_current_account()));
--> statement-breakpoint
create policy workspace_delete on changesets for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on contents
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on contents;
--> statement-breakpoint
create policy workspace_insert on contents for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on contents for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on contents for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on files
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on files;
--> statement-breakpoint
create policy workspace_insert on files for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on files for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on files for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on live_paths
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on live_paths;
--> statement-breakpoint
create policy workspace_insert on live_paths for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on live_paths for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on live_paths for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy claim_own_note_client on note_client_bindings
  with check ((account_id = notesapp_current_account()) AND can_write AND (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])));
--> statement-breakpoint
alter policy workspace_read on note_documents
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on note_documents;
--> statement-breakpoint
create policy workspace_insert on note_documents for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on note_documents for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on note_documents for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on note_links
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on note_links;
--> statement-breakpoint
create policy workspace_insert on note_links for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on note_links for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on note_links for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on note_terms
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on note_terms;
--> statement-breakpoint
create policy workspace_insert on note_terms for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on note_terms for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on note_terms for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on note_tags
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on note_tags;
--> statement-breakpoint
create policy workspace_insert on note_tags for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on note_tags for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on note_tags for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
drop policy workspace_write on purge_markers;
--> statement-breakpoint
create policy workspace_insert on purge_markers for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on purge_markers for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on purge_markers for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on read_only_folders
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on read_only_folders;
--> statement-breakpoint
create policy workspace_insert on read_only_folders for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on read_only_folders for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy record_revision_contributor on revision_contributors
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (EXISTS ( SELECT 1
   FROM revisions r
  WHERE ((r.workspace_id = revision_contributors.workspace_id) AND (r.id = revision_contributors.revision_id) AND (r.actor_account_id = notesapp_current_account()) AND ((revision_contributors.account_id = r.actor_account_id) OR (EXISTS ( SELECT 1
           FROM note_client_bindings b
          WHERE ((b.workspace_id = r.workspace_id) AND (b.file_id = r.file_id) AND (b.epoch = r.document_epoch) AND (b.account_id = revision_contributors.account_id) AND b.can_write))))))));
--> statement-breakpoint
drop policy workspace_write on revision_parents;
--> statement-breakpoint
create policy workspace_insert on revision_parents for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on revision_parents for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on revision_parents for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on revisions
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on revisions;
--> statement-breakpoint
create policy workspace_insert on revisions for insert to notesapp_app
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (actor_account_id = notesapp_current_account()));
--> statement-breakpoint
create policy workspace_update on revisions for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (actor_account_id = notesapp_current_account()));
--> statement-breakpoint
create policy workspace_delete on revisions for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy workspace_read on search_index
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on search_index;
--> statement-breakpoint
create policy workspace_insert on search_index for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on search_index for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on search_index for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy snapshot_items_member_policy on snapshot_items
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id))
  with check (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
alter policy workspace_read on sync_changes
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
drop policy workspace_write on sync_changes;
--> statement-breakpoint
create policy workspace_insert on sync_changes for insert to notesapp_app
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_update on sync_changes for update to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
create policy workspace_delete on sync_changes for delete to notesapp_app
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy task_insert on task_completions
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (completed_by = notesapp_current_account()));
--> statement-breakpoint
alter policy task_read on task_completions
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
alter policy task_remove on task_completions
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy task_insert on task_events
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (account_id = notesapp_current_account()));
--> statement-breakpoint
alter policy task_read on task_events
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
alter policy task_insert on task_reminders
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy task_read on task_reminders
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
alter policy task_remove on task_reminders
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy task_update on task_reminders
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
alter policy task_insert on tasks
  with check ((workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor'])) AND (created_by = notesapp_current_account()));
--> statement-breakpoint
alter policy task_purge on tasks
  using ((trashed_at IS NOT NULL) AND (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin'])));
--> statement-breakpoint
alter policy task_read on tasks
  using (workspace_id = (select notesapp_named_workspace_member())
    or notesapp_is_member(workspace_id));
--> statement-breakpoint
alter policy task_update on tasks
  using (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']))
  with check (workspace_id = (select notesapp_named_workspace_role(array['owner', 'admin', 'editor']))
    or notesapp_member_role(workspace_id) = any (array['owner', 'admin', 'editor']));
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_task_clock(uuid, uuid, uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_task_clock(uuid, uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 102; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
