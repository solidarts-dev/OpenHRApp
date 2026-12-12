-- Migration 0063: in-app notifications for leave requests
--
-- Leave requests sent no in-app notifications (only optional emails). The database now creates them:
--   * A new request waiting for approval: every ADMIN and HR in the organization, plus the person's
--     line manager, gets "New leave application". The applicant is never notified of their own request.
--   * A manager forwarding to HR: the applicant is told it is now waiting for HR.
--   * Approved or rejected: the applicant is told, with who decided and any note.
--   * HR recording leave that is already approved: the employee is told it was recorded.
-- Cancelled requests send nothing. Notifications are skipped when the organization has switched
-- off "Leave Requests" in its notification settings. A failure here never blocks the leave change.
--
-- Apply by hand in the SQL Editor, after 0062.

CREATE OR REPLACE FUNCTION public.leave_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cfg text;
  who text := coalesce(nullif(btrim(NEW.employee_name), ''), 'An employee');
  kind text := initcap(replace(lower(NEW.type), '_', ' ')) || ' Leave';
  days text := rtrim(rtrim(coalesce(NEW.total_days, 0)::text, '0'), '.');
  span text;
  note text;
BEGIN
  SELECT value INTO cfg FROM settings
   WHERE organization_id = NEW.organization_id AND key = 'notification_config';
  BEGIN
    IF cfg IS NOT NULL AND (cfg::jsonb ? 'enabledTypes')
       AND NOT (cfg::jsonb -> 'enabledTypes') ? 'LEAVE' THEN
      RETURN NULL;
    END IF;
  EXCEPTION WHEN others THEN
    NULL; -- unreadable settings: notify anyway
  END;

  days := days || CASE WHEN days = '1' THEN ' day' ELSE ' days' END;
  span := CASE WHEN NEW.start_date = NEW.end_date
            THEN to_char(NEW.start_date, 'DD Mon YYYY')
            ELSE to_char(NEW.start_date, 'DD Mon') || ' – ' || to_char(NEW.end_date, 'DD Mon YYYY') END;

  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IN ('PENDING_MANAGER', 'PENDING_HR') THEN
        INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
        SELECT NEW.organization_id, p.id, 'LEAVE', 'New leave application',
               who || ' applied for ' || days || ' of ' || kind || ' (' || span || ').',
               'NORMAL', NEW.id::text, 'LEAVE', 'leave'
          FROM profiles p
         WHERE p.organization_id = NEW.organization_id
           AND p.id::text <> NEW.employee_id
           AND (p.role IN ('ADMIN', 'HR') OR p.id::text = NEW.line_manager_id);
      ELSIF NEW.status = 'APPROVED' THEN
        INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
        SELECT NEW.organization_id, p.id, 'LEAVE', 'Leave recorded',
               'Your ' || kind || ' for ' || days || ' (' || span || ') was recorded as approved'
                 || coalesce(' by ' || NEW.decided_by_name, '') || '.',
               'NORMAL', NEW.id::text, 'LEAVE', 'leave'
          FROM profiles p
         WHERE p.id::text = NEW.employee_id AND p.id IS DISTINCT FROM auth.uid();
      END IF;

    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
      note := nullif(btrim(coalesce(NEW.approver_remarks, NEW.manager_remarks, '')), '');
      IF NEW.status = 'PENDING_HR' AND OLD.status = 'PENDING_MANAGER' THEN
        INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
        SELECT NEW.organization_id, p.id, 'LEAVE', 'Leave approved by your manager',
               'Your ' || kind || ' for ' || days || ' (' || span || ') was approved by your manager and is now waiting for HR.',
               'NORMAL', NEW.id::text, 'LEAVE', 'leave'
          FROM profiles p WHERE p.id::text = NEW.employee_id;
      ELSIF NEW.status IN ('APPROVED', 'REJECTED') THEN
        INSERT INTO notifications (organization_id, user_id, type, title, message, priority, reference_id, reference_type, action_url)
        SELECT NEW.organization_id, p.id, 'LEAVE',
               'Leave ' || lower(NEW.status),
               'Your ' || kind || ' for ' || days || ' (' || span || ') was ' || lower(NEW.status)
                 || coalesce(' by ' || NEW.decided_by_name, '') || '.'
                 || CASE WHEN NEW.status = 'REJECTED' THEN coalesce(' Note: ' || note, '') ELSE '' END,
               CASE WHEN NEW.status = 'REJECTED' THEN 'HIGH' ELSE 'NORMAL' END,
               NEW.id::text, 'LEAVE', 'leave'
          FROM profiles p WHERE p.id::text = NEW.employee_id;
      END IF;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'leave_notify failed for leave %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_notify ON public.leaves;
CREATE TRIGGER trg_leave_notify
  AFTER INSERT OR UPDATE ON public.leaves
  FOR EACH ROW EXECUTE FUNCTION public.leave_notify();
