-- Migration 0059: annual leave balance follows approvals
--
-- HR enters each person's real annual leave balance in profiles.leave_balance. The app now
-- shows that figure on the Annual card (casual and sick show days taken this year instead).
--
-- 1. When ANNUAL leave becomes APPROVED, its total_days come off the person's leave_balance.
--    If an approved leave is later rejected/cancelled or deleted, the days go back. If the
--    days of an approved leave are edited, the difference is applied. People with no
--    leave_balance (null) are left alone: the app falls back to the leave policy for them.
-- 2. leave_balance joins the fields only ADMIN/HR may edit by hand, so employees can't top up
--    their own balance. The approval trigger is let through with a transaction-local flag.
--
-- Apply by hand in the Supabase SQL Editor (same as 0040-0058).

CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller profiles%ROWTYPE;
  col text;
  -- Fields that only ADMIN/HR (or the platform) may change. Compared as JSON, so a column
  -- missing from this database simply compares null = null.
  privileged text[] := ARRAY[
    'role', 'organization_id', 'email', 'employee_id', 'designation', 'department',
    'line_manager_id', 'team_id', 'shift_id', 'employment_type', 'work_type',
    'joining_date', 'salary', 'status', 'leave_balance'
  ];
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  -- Annual leave deduction written by sync_annual_leave_balance() (below) when a manager
  -- approves leave. Allowed only when nothing but leave_balance changes.
  IF current_setting('app.leave_balance_sync', true) = 'on'
     AND (to_jsonb(NEW) - 'leave_balance' - 'updated' - 'updated_at') = (to_jsonb(OLD) - 'leave_balance' - 'updated' - 'updated_at') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO caller FROM profiles WHERE id = auth.uid();

  IF OLD.role = 'SUPER_ADMIN' OR NEW.role = 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'Only a Super Admin can change a Super Admin account';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'A profile cannot be moved to another organization';
  END IF;

  IF caller.role IN ('ADMIN', 'HR') AND caller.organization_id = OLD.organization_id THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      IF OLD.id = auth.uid() THEN
        RAISE EXCEPTION 'You cannot change your own role';
      END IF;
      IF (NEW.role = 'ADMIN' OR OLD.role = 'ADMIN') AND caller.role <> 'ADMIN' THEN
        RAISE EXCEPTION 'Only an ADMIN can grant or remove the ADMIN role';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- Everyone else may edit only their own profile, and only its personal fields.
  IF OLD.id <> auth.uid() THEN
    RAISE EXCEPTION 'You can only edit your own profile';
  END IF;
  FOREACH col IN ARRAY privileged LOOP
    IF to_jsonb(NEW) -> col IS DISTINCT FROM to_jsonb(OLD) -> col THEN
      RAISE EXCEPTION 'Only ADMIN or HR can change %', col;
    END IF;
  END LOOP;
  -- Self-verification is allowed only once the sign-in email is actually confirmed.
  IF NEW.verified IS DISTINCT FROM OLD.verified AND NOT (
    NEW.verified IS TRUE
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'Only ADMIN or HR can change verification';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_fields();

CREATE OR REPLACE FUNCTION public.sync_annual_leave_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_days numeric := 0;   -- days this row was deducting before the change
  new_days numeric := 0;   -- days it deducts after the change
  emp text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND upper(coalesce(OLD.type, '')) = 'ANNUAL' AND OLD.status = 'APPROVED' THEN
    old_days := coalesce(OLD.total_days, 0);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND upper(coalesce(NEW.type, '')) = 'ANNUAL' AND NEW.status = 'APPROVED' THEN
    new_days := coalesce(NEW.total_days, 0);
  END IF;

  PERFORM set_config('app.leave_balance_sync', 'on', true);

  IF TG_OP = 'UPDATE' AND OLD.employee_id IS DISTINCT FROM NEW.employee_id THEN
    -- Leave moved to another person: give back to the old one, take from the new one.
    UPDATE profiles SET leave_balance = leave_balance + old_days
     WHERE id::text = btrim(OLD.employee_id) AND leave_balance IS NOT NULL AND old_days <> 0;
    UPDATE profiles SET leave_balance = leave_balance - new_days
     WHERE id::text = btrim(NEW.employee_id) AND leave_balance IS NOT NULL AND new_days <> 0;
  ELSIF new_days <> old_days THEN
    emp := btrim(CASE WHEN TG_OP = 'DELETE' THEN OLD.employee_id ELSE NEW.employee_id END);
    UPDATE profiles SET leave_balance = leave_balance - (new_days - old_days)
     WHERE id::text = emp AND leave_balance IS NOT NULL;
  END IF;

  PERFORM set_config('app.leave_balance_sync', 'off', true);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_annual_leave_balance ON public.leaves;
CREATE TRIGGER trg_sync_annual_leave_balance
  AFTER INSERT OR UPDATE OR DELETE ON public.leaves
  FOR EACH ROW EXECUTE FUNCTION public.sync_annual_leave_balance();
