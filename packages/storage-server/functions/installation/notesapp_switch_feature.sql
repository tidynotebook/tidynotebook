-- A reason turns the feature off. No reason removes the switch.
CREATE OR REPLACE FUNCTION public.notesapp_switch_feature(p_feature text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF public.notesapp_is_operator() IS NOT TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can switch a feature' USING ERRCODE = '42501';
  END IF;
  UPDATE public.installation_settings SET updated_at = now(),
    disabled_features = CASE WHEN p_reason IS NULL THEN disabled_features - p_feature
      ELSE disabled_features || jsonb_build_object(p_feature, jsonb_build_object('reason', p_reason, 'at', now())) END
    WHERE id;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_switch_feature(text, text) TO notesapp_app;
