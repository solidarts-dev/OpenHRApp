-- Migration 0062: close forgotten sign-outs at the shift end, every morning at 06:05
--
-- Someone who forgets to sign out is recorded as having left at the end of that day's shift
-- (17:00 weekdays, 13:00 on the Saturday shift), so forgetting never earns overtime.
-- Until 06:00 the next morning the person can still sign out themselves (the app then
-- offers the extra time as overtime), so this job runs at 06:05 Africa/Harare.
--
-- Same rule as the app (src/utils/overtimeOffer.ts shiftEndFor):
--   the person's shift if it works that weekday, otherwise a shift of the organization that
--   does (default first), otherwise their shift, otherwise app_config.officeEndTime, else 17:00.
-- The check-out is never put before the check-in.
--
-- This replaces the cron-auto-close-sessions Edge Function, which was never scheduled here.
-- Apply by hand in the Supabase SQL Editor (same as 0040-0061).

CREATE OR REPLACE FUNCTION public.shift_end_for(p_employee uuid, p_org uuid, p_date date)
RETURNS time
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  day_full text := trim(to_char(p_date, 'FMDay'));          -- e.g. Saturday
  day_short text := upper(left(day_full, 3));               -- e.g. SAT
  own shifts%ROWTYPE;
  t time;
  cfg jsonb;
BEGIN
  SELECT s.* INTO own FROM profiles p JOIN shifts s ON s.id = p.shift_id WHERE p.id = p_employee;
  IF own.id IS NOT NULL AND (own.working_days IS NULL OR cardinality(own.working_days) = 0
       OR day_full = ANY(own.working_days) OR day_short = ANY(own.working_days)) THEN
    RETURN own.end_time;
  END IF;

  SELECT s.end_time INTO t FROM shifts s
   WHERE s.organization_id = p_org AND (day_full = ANY(s.working_days) OR day_short = ANY(s.working_days))
   ORDER BY s.is_default DESC NULLS LAST, s.created
   LIMIT 1;
  IF t IS NOT NULL THEN RETURN t; END IF;
  IF own.id IS NOT NULL THEN RETURN own.end_time; END IF;

  SELECT CASE WHEN value IS NULL OR btrim(value) = '' THEN NULL ELSE value::jsonb END INTO cfg
    FROM settings WHERE organization_id = p_org AND key = 'app_config';
  BEGIN
    t := nullif(cfg->>'officeEndTime', '')::time;
  EXCEPTION WHEN others THEN t := NULL;
  END;
  RETURN coalesce(t, time '17:00');
END;
$$;

CREATE OR REPLACE FUNCTION public.close_forgotten_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Harare')::date;
  r record;
  out_at timestamptz;
  n integer := 0;
BEGIN
  -- Before 06:00 yesterday's sessions may still be signed out by their owners.
  IF (now() AT TIME ZONE 'Africa/Harare')::time < time '06:00' THEN
    today := today - 1;
  END IF;

  FOR r IN
    SELECT a.id, a.organization_id, a.employee_id, a.date, a.check_in, a.remarks
      FROM attendance a
     WHERE a.check_out IS NULL
       AND coalesce(a.status, '') <> 'ABSENT'
       AND a.date < today
     ORDER BY a.date
     LIMIT 2000
  LOOP
    out_at := ((r.date + public.shift_end_for(
                  CASE WHEN r.employee_id ~* '^[0-9a-f-]{36}$' THEN r.employee_id::uuid END,
                  r.organization_id, r.date))::timestamp AT TIME ZONE 'Africa/Harare');
    IF r.check_in IS NOT NULL AND out_at < r.check_in THEN
      out_at := r.check_in;
    END IF;
    UPDATE attendance
       SET check_out = out_at,
           remarks = coalesce(r.remarks, '') || ' [System: Auto-Closed Past Date]'
     WHERE id = r.id AND check_out IS NULL;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.close_forgotten_sessions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shift_end_for(uuid, uuid, date) FROM PUBLIC, anon, authenticated;

-- 06:05 in Harare = 04:05 UTC, every day.
DO $$
BEGIN
  PERFORM cron.unschedule('close-forgotten-sessions')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'close-forgotten-sessions');
  PERFORM cron.schedule('close-forgotten-sessions', '5 4 * * *', 'SELECT public.close_forgotten_sessions();');
END;
$$;
