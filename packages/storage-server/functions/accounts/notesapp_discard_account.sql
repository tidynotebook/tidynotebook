-- Removes an account that did nothing since it was created. A published link
-- is something, and a folder link needs no file, so the links count too.
CREATE OR REPLACE FUNCTION public.notesapp_discard_account(p_auth_user_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		target uuid;
		victim uuid;
	BEGIN
		SELECT ai.account_id INTO target
		FROM public.account_identities ai
		WHERE ai.auth_user_id = p_auth_user_id;
		IF target IS NULL THEN
			RETURN false;
		END IF;
		-- Only the account itself. A null identity is distinct from every
		-- account, so an identity free transaction is refused as well.
		IF public.notesapp_current_account() IS DISTINCT FROM target THEN
			RETURN false;
		END IF;
		-- The account must belong to nothing but its own personal workspace,
		-- and that workspace must be the only member of itself.
		IF EXISTS (
			SELECT 1 FROM public.memberships m
			JOIN public.workspaces w ON w.id = m.workspace_id
			WHERE m.account_id = target AND w.personal = false
		) THEN
			RETURN false;
		END IF;
		IF EXISTS (
			SELECT 1 FROM public.memberships other
			WHERE other.account_id <> target
				AND other.workspace_id IN (
					SELECT m.workspace_id FROM public.memberships m
					WHERE m.account_id = target
				)
		) THEN
			RETURN false;
		END IF;
		-- Every record that still names the account keeps it alive. Each of
		-- these is a foreign key to `accounts`, so removing the row would fail
		-- with a constraint violation rather than a usable answer. A published
		-- link names the account as well, and it is a door that the account
		-- opened, so it keeps the account alive too.
		IF EXISTS (SELECT 1 FROM public.revisions WHERE actor_account_id = target)
			OR EXISTS (SELECT 1 FROM public.changesets WHERE actor_account_id = target)
			OR EXISTS (SELECT 1 FROM public.mutation_receipts WHERE actor_account_id = target)
			OR EXISTS (SELECT 1 FROM public.snapshots WHERE account_id = target)
			OR EXISTS (SELECT 1 FROM public.publications WHERE owner_account_id = target)
		THEN
			RETURN false;
		END IF;
		-- The personal workspace must hold nothing. `contents` is checked on
		-- its own, because content can outlive the file that referenced it.
		IF EXISTS (
			SELECT 1 FROM public.memberships m
			WHERE m.account_id = target
				AND (
					EXISTS (SELECT 1 FROM public.files t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.contents t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.attachment_objects t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.revisions t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.changesets t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.mutation_receipts t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.live_paths t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.purge_markers t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.snapshots t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.search_index t WHERE t.workspace_id = m.workspace_id)
					OR EXISTS (SELECT 1 FROM public.publications t WHERE t.workspace_id = m.workspace_id)
				)
		) THEN
			RETURN false;
		END IF;
		PERFORM set_config('notesapp.purge', 'on', true);
		FOR victim IN
			SELECT m.workspace_id FROM public.memberships m
			WHERE m.account_id = target
		LOOP
			DELETE FROM public.sync_changes WHERE workspace_id = victim;
			DELETE FROM public.memberships WHERE workspace_id = victim;
			DELETE FROM public.workspace_cursors WHERE workspace_id = victim;
			DELETE FROM public.workspace_usage WHERE workspace_id = victim;
			DELETE FROM public.workspaces WHERE id = victim;
		END LOOP;
		-- These three belong to the account and to nothing else, so they are
		-- removed rather than treated as a reason to refuse.
		DELETE FROM public.account_audit_events WHERE account_id = target;
		DELETE FROM public.account_preferences WHERE account_id = target;
		DELETE FROM public.account_identities WHERE account_id = target;
		DELETE FROM public.accounts WHERE id = target;
		PERFORM set_config('notesapp.purge', 'off', true);
		RETURN true;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_discard_account(text) TO notesapp_app;
