-- Marks one challenge used. Answers true for the first use and false for
-- every later one, so two sign-ups with one solution make one account.
CREATE OR REPLACE FUNCTION public.notesapp_use_challenge(p_digest text, p_expires_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		INSERT INTO public.used_challenges (digest, expires_at)
		VALUES (p_digest, p_expires_at)
		ON CONFLICT (digest) DO NOTHING;
		RETURN FOUND;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_use_challenge(text, timestamp with time zone) TO notesapp_app;
