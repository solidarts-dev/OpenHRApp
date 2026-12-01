-- Migration 0061: overtime requests
--
-- Staff log overtime they worked (date, start and end time, reason). It is approved or rejected
-- by an ADMIN, HR, or the person's line manager. Nobody can decide their own overtime.
--
-- Rules enforced here (not only in the app):
--   * Employees create overtime only for themselves, in their own organization, as PENDING.
--     The line manager is copied from their profile when the request is saved.
--   * Only ADMIN/HR of the organization or the line manager on the request can approve/reject.
--     The decider's name and time are stamped automatically.
--   * The employee can cancel their own request while it is PENDING. Decided requests are final
--     (ADMIN/HR can still correct them).
--   * In-app notifications: the line manager (or ADMIN/HR when there is none) is told about a new
--     request, and the employee is told when it is approved or rejected.
--
-- Apply by hand in the Supabase SQL Editor (same as 0040-0060).

CREATE TABLE IF NOT EXISTS public.overtime (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  employee_name   text,
  line_manager_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  work_date       date NOT NULL,
  start_time      time NOT NULL,
  end_time        time NOT NULL,
  hours           numeric(5,2) NOT NULL CHECK (hours > 0 AND hours <= 24),
  reason          text NOT NULL CHECK (length(btrim(reason)) > 0),
  status          text NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  remarks         text,
  decided_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_by_name text,
  decided_at      timestamptz,
  created         timestamptz NOT NULL DEFAULT now(),
  updated         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS overtime_org_date_idx ON public.overtime (organization_id, work_date DESC);
CREATE INDEX IF NOT EXISTS overtime_employee_idx ON public.overtime (employee_id, work_date DESC);
CREATE INDEX IF NOT EXISTS overtime_manager_idx ON public.overtime (line_manager_id) WHERE status = 'PENDING';

ALTER TABLE public.overtime ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "overtime_select" ON public.overtime;
DROP POLICY IF EXISTS "overtime_insert" ON public.overtime;
DROP POLICY IF EXISTS "overtime_update" ON public.overtime;
DROP POLICY IF EXISTS "overtime_delete" ON public.overtime;

CREATE POLICY "overtime_select" ON public.overtime FOR SELECT USING (
  public.is_super_admin()
  OR (organization_id = public.auth_org_id() AND (
        employee_id = auth.uid()
        OR line_manager_id = auth.uid()
        OR public.auth_role() IN ('ADMIN', 'HR')
     ))
);

CREATE POLICY "overtime_insert" ON public.overtime FOR INSERT WITH CHECK (
  organization_id = public.auth_org_id() AND employee_id = auth.uid()
);

CREATE POLICY "overtime_update" ON public.overtime FOR UPDATE USING (
  public.is_super_admin()
  OR (organization_id = public.auth_org_id() AND (
        employee_id = auth.uid()
        OR line_manager_id = auth.uid()
        OR public.auth_role() IN ('ADMIN', 'HR')
     ))
);

CREATE POLICY "overtime_delete" ON public.overtime FOR DELETE USING (
  public.is_super_admin()
  OR (organization_id = public.auth_org_id() AND public.auth_role() IN ('ADMIN', 'HR'))
);

-- New request: force PENDING, copy the line manager and name from the profile.
CREATE OR REPLACE FUNCTION public.overtime_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  prof profiles%ROWTYPE;
BEGIN
  SELECT * INTO prof FROM profiles WHERE id = NEW.employee_id;
  NEW.employee_name := coalesce(nullif(btrim(NEW.employee_name), ''), prof.name);
  NEW.line_manager_id := CASE WHEN prof.line_manager_id = NEW.employee_id THEN NULL ELSE prof.line_manager_id END;
  IF auth.uid() IS NOT NULL THEN
    NEW.status := 'PENDING';
    NEW.remarks := NULL;
    NEW.decided_by := NULL;
    NEW.decided_by_name := NULL;
    NEW.decided_at := NULL;
  END IF;
  IF NEW.work_date > (now() AT TIME ZONE 'Africa/Harare')::date THEN
    RAISE EXCEPTION 'OVERTIME_INVALID: Overtime can only be logged for today or an earlier day.' USING errcode = 'P0001';
  END IF;
  IF NEW.work_date < (now() AT TIME ZONE 'Africa/Harare')::date - 60 THEN
    RAISE EXCEPTION 'OVERTIME_INVALID: Overtime older than 60 days can''t be logged. Ask HR.' USING errcode = 'P0001';
  END IF;
  NEW.created := now();
  NEW.updated := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_overtime_before_insert ON public.overtime;
CREATE TRIGGER trg_overtime_before_insert
  BEFORE INSERT ON public.overtime
  FOR EACH ROW EXECUTE FUNCTION public.overtime_before_insert();

-- Changes: who may do what.
CREATE OR REPLACE FUNCTION public.overtime_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller profiles%ROWTYPE;
  is_admin boolean;
BEGIN
  NEW.updated := now();
  IF auth.uid() IS NULL OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  SELECT * INTO caller FROM profiles WHERE id = auth.uid();
  is_admin := caller.role IN ('ADMIN', 'HR') AND caller.organization_id = OLD.organization_id;

  -- These never change after the request is made.
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
     OR NEW.created IS DISTINCT FROM OLD.created THEN
    RAISE EXCEPTION 'OVERTIME_DENIED: This overtime request can''t be moved.' USING errcode = 'P0001';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'CANCELLED' THEN
      IF OLD.employee_id <> auth.uid() AND NOT is_admin THEN
        RAISE EXCEPTION 'OVERTIME_DENIED: Only the employee can cancel this request.' USING errcode = 'P0001';
      END IF;
      IF OLD.status <> 'PENDING' AND NOT is_admin THEN
        RAISE EXCEPTION 'OVERTIME_DENIED: This request was already decided.' USING errcode = 'P0001';
      END IF;
    ELSIF NEW.status IN ('APPROVED', 'REJECTED') THEN
      IF OLD.employee_id = auth.uid() THEN
        RAISE EXCEPTION 'OVERTIME_DENIED: You can''t approve or reject your own overtime.' USING errcode = 'P0001';
      END IF;
      IF NOT is_admin AND OLD.line_manager_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'OVERTIME_DENIED: Only an admin, HR or the employee''s manager can decide this.' USING errcode = 'P0001';
      END IF;
      IF OLD.status <> 'PENDING' AND NOT is_admin THEN
        RAISE EXCEPTION 'OVERTIME_DENIED: This request was already decided.' USING errcode = 'P0001';
      END IF;
      NEW.decided_by := auth.uid();
      NEW.decided_by_name := caller.name;
      NEW.decided_at := now();
    ELSE
      IF NOT is_admin THEN
        RAISE EXCEPTION 'OVERTIME_DENIED: Only HR can reopen a request.' USING errcode = 'P0001';
      END IF;
    END IF;
  ELSE
    -- No status change: the employee may edit a pending request; ADMIN/HR may correct any.
    IF NOT is_admin AND NOT (OLD.employee_id = auth.uid() AND OLD.status = 'PENDING') THEN
      RAISE EXCEPTION 'OVERTIME_DENIED: This request can''t be edited now.' USING errcode = 'P0001';
    END IF;
    IF NOT is_admin THEN
      NEW.line_manager_id := OLD.line_manager_id;
      NEW.remarks := OLD.remarks;
      NEW.decided_by := OLD.decided_by;
      NEW.decided_by_name := OLD.decided_by_name;
      NEW.decided_at := OLD.decided_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_overtime_before_update ON public.overtime;
CREATE TRIGGER trg_overtime_before_update
  BEFORE UPDATE ON public.overtime
  FOR EACH ROW EXECUTE FUNCTION public.overtime_before_update();

-- In-app notifications.
CREATE OR REPLACE FUNCTION public.overtime_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  msg text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    msg := coalesce(NEW.employee_name, 'An employee') || ' logged ' || rtrim(rtrim(NEW.hours::text, '0'), '.')
           || ' h of overtime on ' || to_char(NEW.work_date, 'DD Mon YYYY') || '.';
    IF NEW.line_manager_id IS NOT NULL THEN
      INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
      VALUES (NEW.organization_id, NEW.line_manager_id, 'OVERTIME', 'Overtime to approve', msg, 'NORMAL', NEW.id::text, 'OVERTIME', 'overtime');
    ELSE
      INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
      SELECT NEW.organization_id, p.id, 'OVERTIME', 'Overtime to approve', msg, 'NORMAL', NEW.id::text, 'OVERTIME', 'overtime'
        FROM profiles p
       WHERE p.organization_id = NEW.organization_id AND p.role IN ('ADMIN', 'HR') AND p.id <> NEW.employee_id;
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('APPROVED', 'REJECTED') THEN
    INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
    VALUES (NEW.organization_id, NEW.employee_id, 'OVERTIME',
            'Overtime ' || lower(NEW.status),
            'Your ' || rtrim(rtrim(NEW.hours::text, '0'), '.') || ' h of overtime on ' || to_char(NEW.work_date, 'DD Mon YYYY')
              || ' was ' || lower(NEW.status) || coalesce(' by ' || NEW.decided_by_name, '') || '.'
              || coalesce(' Note: ' || nullif(btrim(NEW.remarks), ''), ''),
            'NORMAL', NEW.id::text, 'OVERTIME', 'overtime');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_overtime_notify ON public.overtime;
CREATE TRIGGER trg_overtime_notify
  AFTER INSERT OR UPDATE ON public.overtime
  FOR EACH ROW EXECUTE FUNCTION public.overtime_notify();
