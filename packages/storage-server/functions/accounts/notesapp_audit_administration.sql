-- Appends one record of an administrator action to the trail of the target
-- account. The actor is the content free target of the record.
CREATE OR REPLACE FUNCTION public.notesapp_audit_administration(p_account_id uuid, p_action text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		INSERT INTO public.account_audit_events
			(id, account_id, action, target_kind, target_id)
		VALUES (gen_random_uuid(), p_account_id, p_action, 'administrator',
			public.notesapp_current_account())
	$function$;
