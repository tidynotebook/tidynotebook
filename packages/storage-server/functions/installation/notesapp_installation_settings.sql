-- The mail transport and the legal documents of the installation. The runtime
-- role holds no right on the table, so this function is the one way to read it.
--
-- The server reads the row with no session: a message that a stranger causes
-- and a legal page need it. The password of the mail server is sealed by the
-- server, so this read opens no password.
CREATE OR REPLACE FUNCTION public.notesapp_installation_settings()
 RETURNS TABLE(mail_host text, mail_port integer, mail_security text, mail_username text, mail_password_sealed text, mail_sender text, terms_kind text, terms_text text, terms_url text, terms_version text, privacy_kind text, privacy_text text, privacy_url text, privacy_version text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT s.mail_host, s.mail_port, s.mail_security::text, s.mail_username,
			s.mail_password_sealed, s.mail_sender,
			s.terms_kind::text, s.terms_text, s.terms_url, s.terms_version,
			s.privacy_kind::text, s.privacy_text, s.privacy_url, s.privacy_version
		FROM public.installation_settings s
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_installation_settings() TO notesapp_app;
