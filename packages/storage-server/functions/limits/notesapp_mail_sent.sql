-- Reads the messages that the mail service accepted in the current day and in
-- the current month in UTC.
CREATE OR REPLACE FUNCTION public.notesapp_mail_sent()
 RETURNS TABLE(day_sent integer, month_sent integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT coalesce(sum(d.sent) FILTER (WHERE d.day = today.day), 0)::integer,
			coalesce(sum(d.sent), 0)::integer
		FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS day) today
		LEFT JOIN public.mail_days d
			ON d.day BETWEEN date_trunc('month', today.day)::date AND today.day
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_mail_sent() TO notesapp_app;
