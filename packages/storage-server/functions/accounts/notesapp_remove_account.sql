-- An owner account that goes queues its workspaces like a workspace delete.
CREATE OR REPLACE FUNCTION public.notesapp_remove_account(p_account_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		target record;
    affected uuid;
		held record;
	BEGIN
		PERFORM public.notesapp_lock_installation();
		IF public.notesapp_current_account() IS DISTINCT FROM p_account_id
			AND NOT public.notesapp_is_administrator()
			AND NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the account or an administrator can remove it'
				USING ERRCODE = '42501';
		END IF;
		SELECT a.installation_role, a.state INTO target FROM public.accounts a
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'notesapp: no such account' USING ERRCODE = 'P0002';
		END IF;
		IF public.notesapp_current_account() = p_account_id
			AND target.state <> 'enabled' THEN
			RAISE EXCEPTION 'notesapp: a disabled account cannot remove itself'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_keep_administrator(p_account_id,
			target.installation_role, target.state, true);
		FOR held IN
			SELECT m.workspace_id, m.role FROM public.memberships m
			WHERE m.account_id = p_account_id ORDER BY m.workspace_id
		LOOP
			PERFORM pg_advisory_xact_lock(hashtext(held.workspace_id::text)::bigint);
		END LOOP;
		FOR affected IN
      SELECT p_account_id
      UNION SELECT member.account_id FROM public.memberships member
        JOIN public.memberships account_owner ON account_owner.workspace_id = member.workspace_id
        WHERE account_owner.account_id = p_account_id AND account_owner.role = 'owner'
      ORDER BY 1
    LOOP
      PERFORM public.notesapp_lock_account(affected);
    END LOOP;
		-- A workspace that waits for its erase keeps its rows until the erase.
		FOR held IN
			SELECT m.workspace_id, m.role FROM public.memberships m
			JOIN public.workspaces w ON w.id = m.workspace_id
			WHERE m.account_id = p_account_id AND w.deleting_at IS NULL ORDER BY m.workspace_id
		LOOP
			IF held.role = 'owner' THEN
				PERFORM public.notesapp_transfer_stranded_members(held.workspace_id, p_account_id);
				PERFORM public.notesapp_queue_workspace_erasure(held.workspace_id);
			ELSE
				DELETE FROM public.memberships
				WHERE workspace_id = held.workspace_id AND account_id = p_account_id;
        PERFORM public.notesapp_membership_changed(held.workspace_id, p_account_id, true);
			END IF;
		END LOOP;
		DELETE FROM public.account_preferences WHERE account_id = p_account_id;
		DELETE FROM public.account_audit_events WHERE account_id = p_account_id;
		DELETE FROM public.account_handoffs WHERE account_id = p_account_id;
		DELETE FROM public.auth_user u
		USING public.account_identities ai
		WHERE ai.account_id = p_account_id AND u.id = ai.auth_user_id;
		UPDATE public.accounts SET
			removed_at = now(),
			state = 'disabled',
			installation_role = 'member',
			address_proof = NULL,
			removal_at = NULL,
			removal_notices = 0
		WHERE id = p_account_id;
		PERFORM public.notesapp_record_account_event(p_account_id, 'removed');
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_remove_account(uuid) TO notesapp_app;
