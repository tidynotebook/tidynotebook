CREATE TABLE "mail_days" (
	"day" date PRIMARY KEY NOT NULL,
	"sent" integer NOT NULL,
	CONSTRAINT "mail_days_sent_check" CHECK ("mail_days"."sent" > 0)
);
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_count_mail() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_count_mail() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_give_back_attempt(p_key text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		UPDATE public.attempt_counters SET count = count - 1
			WHERE key = p_key AND count > 0
	$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_give_back_attempt(text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_give_back_attempt(text) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_mail_sent() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_mail_sent() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 85; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
