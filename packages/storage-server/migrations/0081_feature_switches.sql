ALTER TABLE "installation_settings" ADD COLUMN "disabled_features" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- The switches of an operator that turn a feature off while the server runs.
-- Each key of the column is a feature that is off, with the reason and the
-- time. The database cannot turn a feature on that the environment does not
-- permit, because no key means that the environment decides.
CREATE FUNCTION public.notesapp_disabled_features()
RETURNS TABLE (feature text, reason text, disabled_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT entry.key, entry.value->>'reason', (entry.value->>'at')::timestamptz
    FROM public.installation_settings s, jsonb_each(s.disabled_features) entry
    WHERE s.id ORDER BY entry.key
$$;
--> statement-breakpoint
-- A reason turns the feature off. No reason removes the switch.
CREATE FUNCTION public.notesapp_switch_feature(p_feature text, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF public.notesapp_is_operator() IS NOT TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can switch a feature' USING ERRCODE = '42501';
  END IF;
  UPDATE public.installation_settings SET updated_at = now(),
    disabled_features = CASE WHEN p_reason IS NULL THEN disabled_features - p_feature
      ELSE disabled_features || jsonb_build_object(p_feature, jsonb_build_object('reason', p_reason, 'at', now())) END
    WHERE id;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_disabled_features(), public.notesapp_switch_feature(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_disabled_features(), public.notesapp_switch_feature(text, text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 82; $$;
