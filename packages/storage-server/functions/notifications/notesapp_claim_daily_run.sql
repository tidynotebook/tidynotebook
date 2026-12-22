-- Claims the run of one daily job for one day in UTC, and answers whether
-- this call claimed it. Every process of the installation asks
-- before it runs the job, so the job runs once a day whatever the count of
-- processes, and a later day claims it again.
CREATE OR REPLACE FUNCTION public.notesapp_claim_daily_run(p_job text, p_day date)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		claimed text;
	BEGIN
		INSERT INTO public.daily_runs (job, day) VALUES (p_job, p_day)
		ON CONFLICT (job) DO UPDATE SET day = excluded.day
			WHERE daily_runs.day < excluded.day
		RETURNING daily_runs.job INTO claimed;
		RETURN claimed IS NOT NULL;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_claim_daily_run(text, date) TO notesapp_app, notesapp_auth;
