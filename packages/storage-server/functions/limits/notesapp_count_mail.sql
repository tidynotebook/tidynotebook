-- Counts one message that the mail service accepted, and answers the count of
-- the day and of the month in UTC with it. The row of the day makes two
-- processes count one after the other, so each count of a day is answered
-- once, and one process sees the message that reaches a threshold.
CREATE OR REPLACE FUNCTION public.notesapp_count_mail()
 RETURNS TABLE(day_sent integer, month_sent integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		today date := (now() AT TIME ZONE 'UTC')::date;
	BEGIN
		INSERT INTO public.mail_days AS d (day, sent) VALUES (today, 1)
		ON CONFLICT (day) DO UPDATE SET sent = d.sent + 1
		RETURNING d.sent INTO day_sent;
		SELECT sum(d.sent)::integer INTO month_sent FROM public.mail_days d
			WHERE d.day BETWEEN date_trunc('month', today)::date AND today;
		RETURN NEXT;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_count_mail() TO notesapp_app;
