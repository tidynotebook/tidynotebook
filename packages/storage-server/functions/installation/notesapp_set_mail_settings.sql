-- Sets the mail transport, or removes it when every argument is null, for an
-- administrator. The checks of the table refuse a half transport.
CREATE OR REPLACE FUNCTION public.notesapp_set_mail_settings(p_host text, p_port integer, p_security public.mail_security, p_username text, p_password_sealed text, p_sender text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_lock_installation();
		PERFORM public.notesapp_require_administrator();
		UPDATE public.installation_settings SET
			mail_host = p_host,
			mail_port = p_port,
			mail_security = p_security,
			mail_username = p_username,
			mail_password_sealed = p_password_sealed,
			mail_sender = p_sender,
			updated_at = now();
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_mail_settings(text, integer, public.mail_security, text, text, text) TO notesapp_app;
