-- Whether the account of the transaction is an enabled administrator. A
-- removed account is never one, because removal makes it a disabled member.
CREATE OR REPLACE FUNCTION public.notesapp_is_administrator()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT EXISTS (
			SELECT 1 FROM public.accounts a
			WHERE a.id = public.notesapp_current_account()
				AND a.installation_role = 'administrator'
				AND a.state = 'enabled'
				AND a.removed_at IS NULL
		)
	$function$;
