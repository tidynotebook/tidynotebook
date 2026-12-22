-- The current period in which an account allows analytics. A change from off
-- to on starts a new period. `usage_analytics_since` is its start, so an
-- event that the server captured while the account was off is never sent
-- after it turns on again. Null means that the account allowed analytics
-- from its start. `usage_analytics_period` is a random id of the period that
-- a browser sends with its events, so the server drops an event of an
-- earlier period or of another account. Only this trigger sets the two
-- columns: a new row starts with a new id and no start, and an update keeps
-- them unless it turns analytics on.
CREATE OR REPLACE FUNCTION public.notesapp_usage_analytics_period()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.usage_analytics_since := NULL;
    NEW.usage_analytics_period := gen_random_uuid();
  ELSIF NEW.usage_analytics AND NOT OLD.usage_analytics THEN
    NEW.usage_analytics_since := clock_timestamp();
    NEW.usage_analytics_period := gen_random_uuid();
  ELSE
    NEW.usage_analytics_since := OLD.usage_analytics_since;
    NEW.usage_analytics_period := OLD.usage_analytics_period;
  END IF;
  RETURN NEW;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_period() TO PUBLIC;
