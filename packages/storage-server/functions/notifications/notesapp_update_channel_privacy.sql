-- Apply lock screen preferences to channels an older server cannot see.
CREATE OR REPLACE FUNCTION public.notesapp_update_channel_privacy()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  UPDATE public.notification_channels SET show_task_name=NEW.task_show_name
  WHERE account_id=NEW.account_id AND show_task_name<>NEW.task_show_name;
  RETURN NEW;
END;
$function$;
