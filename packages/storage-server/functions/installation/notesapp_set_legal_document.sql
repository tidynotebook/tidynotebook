-- Sets one legal document, or removes it when the kind is null, for an
-- administrator.
CREATE OR REPLACE FUNCTION public.notesapp_set_legal_document(p_name text, p_kind public.legal_document_kind, p_text text, p_url text, p_version text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_lock_installation();
		PERFORM public.notesapp_require_administrator();
		IF p_name = 'terms' THEN
			UPDATE public.installation_settings SET
				terms_kind = p_kind, terms_text = p_text, terms_url = p_url,
				terms_version = p_version, updated_at = now();
		ELSIF p_name = 'privacy' THEN
			UPDATE public.installation_settings SET
				privacy_kind = p_kind, privacy_text = p_text, privacy_url = p_url,
				privacy_version = p_version, updated_at = now();
		ELSE
			RAISE EXCEPTION 'notesapp: no legal document is named %', p_name
				USING ERRCODE = '22023';
		END IF;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_legal_document(text, public.legal_document_kind, text, text, text) TO notesapp_app;
