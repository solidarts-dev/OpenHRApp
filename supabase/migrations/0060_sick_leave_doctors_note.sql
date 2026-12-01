-- Migration 0060: sick leave needs a doctor's note
--
-- An employee applying for SICK leave must attach a doctor's sick note (photo or PDF). The app
-- uploads it to the private 'leave-documents' bucket first, then saves the leave with its path.
--
-- Folder layout: leave-documents/<organization id>/<employee id>/<timestamp>-<file name>
--
-- Who can open a note: the employee who uploaded it, and ADMIN/HR/MANAGER/TEAM_LEAD/MANAGEMENT
-- of the same organization, plus the line manager named on the leave request.
--
-- The database refuses a SICK leave request without a note when an employee applies. ADMIN and
-- HR entering leave by hand, and server jobs, are not required to attach one.
--
-- Apply by hand in the Supabase SQL Editor (same as 0040-0059).

ALTER TABLE public.leaves ADD COLUMN IF NOT EXISTS attachment_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('leave-documents', 'leave-documents', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- True when the caller is the line manager on a leave request that uses this file.
CREATE OR REPLACE FUNCTION public.storage_leave_doc_manager(path text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM leaves l
     WHERE l.attachment_path = path AND l.line_manager_id = auth.uid()::text
  )
$$;
GRANT EXECUTE ON FUNCTION public.storage_leave_doc_manager(text) TO authenticated;

DROP POLICY IF EXISTS "leave_docs_select" ON storage.objects;
DROP POLICY IF EXISTS "leave_docs_insert" ON storage.objects;
DROP POLICY IF EXISTS "leave_docs_delete" ON storage.objects;

CREATE POLICY "leave_docs_select" ON storage.objects FOR SELECT USING (
  bucket_id = 'leave-documents' AND (
    public.is_super_admin()
    OR (
      (storage.foldername(name))[1] = public.auth_org_id()::text
      AND (
        (storage.foldername(name))[2] = auth.uid()::text
        OR public.auth_role() IN ('ADMIN', 'HR', 'MANAGER', 'TEAM_LEAD', 'MANAGEMENT')
        OR public.storage_leave_doc_manager(name)
      )
    )
  )
);

-- Only into the uploader's own folder inside their own organization.
CREATE POLICY "leave_docs_insert" ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'leave-documents'
  AND (storage.foldername(name))[1] = public.auth_org_id()::text
  AND (storage.foldername(name))[2] = auth.uid()::text
);

CREATE POLICY "leave_docs_delete" ON storage.objects FOR DELETE USING (
  bucket_id = 'leave-documents' AND (
    public.is_super_admin()
    OR ((storage.foldername(name))[1] = public.auth_org_id()::text
        AND public.auth_role() IN ('ADMIN', 'HR'))
  )
);

CREATE OR REPLACE FUNCTION public.require_sick_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF upper(coalesce(NEW.type, '')) <> 'SICK' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.auth_role() IN ('ADMIN', 'HR', 'SUPER_ADMIN') AND NEW.employee_id <> auth.uid()::text THEN
    RETURN NEW;                                   -- entered by hand for someone else
  END IF;
  IF NEW.attachment_path IS NULL OR btrim(NEW.attachment_path) = ''
     OR NEW.attachment_path NOT LIKE NEW.organization_id::text || '/' || auth.uid()::text || '/%' THEN
    RAISE EXCEPTION 'SICK_NOTE_REQUIRED: Attach your doctor''s sick note to apply for sick leave.'
      USING errcode = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_require_sick_note ON public.leaves;
CREATE TRIGGER trg_require_sick_note
  BEFORE INSERT ON public.leaves
  FOR EACH ROW EXECUTE FUNCTION public.require_sick_note();
