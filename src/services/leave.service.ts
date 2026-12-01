
import { BALANCE_TYPE, countsUp } from '../utils/leaveBalance';
import { supabase, isSupabaseConfigured } from './supabase';
import { apiClient, dedupe } from './api.client';
import { LeaveRequest, LeaveBalance } from '../types';
import { organizationService } from './organization.service';
import { reportingManagerId } from '../utils/reportingLine';
import { SICK_NOTE_BUCKET, checkSickNoteFile } from '../utils/sickNote';

let cachedLeaves: LeaveRequest[] | null = null;
let leaveCacheTimestamp = 0;
const LEAVE_CACHE_TTL = 2 * 60 * 1000;

const mapLeave = (r: any): LeaveRequest => ({
  id: r.id,
  employeeId: r.employee_id ? r.employee_id.toString().trim() : '',
  employeeName: r.employee_name,
  lineManagerId: r.line_manager_id ? r.line_manager_id.toString().trim() : undefined,
  appliedDate: r.applied_date,
  startDate: r.start_date,
  endDate: r.end_date,
  totalDays: r.total_days || 0,
  type: r.type,
  reason: r.reason || '',
  status: (r.status || 'PENDING_MANAGER').toString().trim().toUpperCase() as any,
  managerRemarks: r.manager_remarks || '',
  approverRemarks: r.approver_remarks || '',
  decidedBy: r.decided_by || undefined,
  decidedByName: r.decided_by_name || undefined,
  decidedAt: r.decided_at || undefined,
  organizationId: r.organization_id,
  attachmentPath: r.attachment_path || undefined,
});

export const leaveService = {
  clearCache() {
    cachedLeaves = null;
    leaveCacheTimestamp = 0;
  },

  async getLeaves(): Promise<LeaveRequest[]> {
    if (cachedLeaves && Date.now() - leaveCacheTimestamp < LEAVE_CACHE_TTL) return cachedLeaves;
    const orgId = apiClient.getOrganizationId();
    return dedupe(`leaves:${orgId ?? 'none'}`, async () => {
      if (!isSupabaseConfigured()) {
        console.warn('[LeaveService] Supabase not configured');
        return [];
      }
      try {
        const halfYearAgo = new Date();
        halfYearAgo.setDate(halfYearAgo.getDate() - 180);
        const since = halfYearAgo.toISOString().split('T')[0];

        let query = supabase
          .from('leaves')
          .select('*')
          .gte('applied_date', since)
          .order('applied_date', { ascending: false });

        // Always scope to the caller's organization. RLS enforces this too, but
        // the filter must not depend on role: ADMIN/HR are org-bound like everyone
        // else. Only SUPER_ADMIN (who has no organization_id) sees across orgs.
        if (orgId) query = query.eq('organization_id', orgId);

        const { data, error } = await query;
        if (error) throw error;

        console.log(`[LeaveService] Fetched ${data?.length ?? 0} leave records`);
        const result = (data ?? []).map(mapLeave);
        cachedLeaves = result;
        leaveCacheTimestamp = Date.now();
        return result;
      } catch (e: any) {
        console.error('[LeaveService] Failed to fetch leaves:', e?.message || e);
        return [];
      }
    });
  },

  /**
   * Upload a doctor's sick note before the sick leave is saved. Returns the storage path
   * to pass as attachmentPath. Files go to leave-documents/<org>/<employee>/ (migration 0060).
   */
  async uploadSickNote(file: File, employeeId: string): Promise<string> {
    const check = checkSickNoteFile(file);
    if (check) throw new Error(check);
    const orgId = apiClient.getOrganizationId();
    if (!orgId) throw new Error('Your organization could not be found. Log in again and retry.');
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80) || 'sick-note';
    const path = `${orgId}/${employeeId.trim()}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage
      .from(SICK_NOTE_BUCKET)
      .upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (error) throw new Error(`Could not upload the sick note: ${error.message}`);
    return path;
  },

  /** A link to open a doctor's note, valid for 10 minutes. */
  async getSickNoteUrl(path: string): Promise<string> {
    const { data, error } = await supabase.storage.from(SICK_NOTE_BUCKET).createSignedUrl(path, 600);
    if (error || !data?.signedUrl) throw new Error('Could not open the sick note.');
    return data.signedUrl;
  },

  async saveLeaveRequest(data: Partial<LeaveRequest>) {
    if (!isSupabaseConfigured()) return;

    // Fetch employee's department + line_manager_id for workflow routing
    let department = 'Unassigned';
    let lineManagerId: string | null = null;
    try {
      if (data.employeeId) {
        const { data: emp } = await supabase
          .from('profiles')
          .select('department, line_manager_id')
          .eq('id', data.employeeId)
          .single();
        department = emp?.department || 'Unassigned';
        lineManagerId = reportingManagerId(data.employeeId, emp?.line_manager_id);
      }
    } catch (e) { console.error('Could not fetch employee details for workflow'); }

    // Determine initial status from workflow config
    let initialStatus = 'PENDING_MANAGER';
    try {
      const workflows = await organizationService.getWorkflows();
      const deptWorkflow = workflows.find(w => w.department === department);
      if (deptWorkflow && (deptWorkflow.approverRole === 'HR' || deptWorkflow.approverRole === 'ADMIN')) {
        initialStatus = 'PENDING_HR';
      }
      if (!lineManagerId && initialStatus === 'PENDING_MANAGER') {
        initialStatus = 'PENDING_HR';
      }
    } catch (e) { console.warn('Workflow check failed, defaulting to Manager'); }

    const orgId = apiClient.getOrganizationId();
    const payload: any = {
      employee_id: data.employeeId?.trim(),
      employee_name: data.employeeName,
      line_manager_id: lineManagerId,
      type: data.type,
      start_date: data.startDate || null,
      end_date: data.endDate || null,
      total_days: Number(data.totalDays) || 0,
      reason: data.reason || '',
      status: initialStatus,
      applied_date: new Date().toISOString(),
      organization_id: orgId,
      attachment_path: data.attachmentPath || null,
    };

    const { data: inserted, error } = await supabase.from('leaves').insert(payload).select('id').single();
    if (error) {
      const msg = error.message || '';
      if (msg.includes('SICK_NOTE_REQUIRED')) throw new Error(msg.replace(/^.*SICK_NOTE_REQUIRED:\s*/, ''));
      throw new Error(`Failed to create record: ${msg}`);
    }
    leaveService.clearCache();
    apiClient.notify();

    // Fire-and-forget email notification — don't block the UI on email delivery
    if (inserted?.id) {
      supabase.functions.invoke('notify-leave-email', {
        body: { leaveId: inserted.id, orgId, action: 'SUBMITTED' },
      }).catch(e => console.warn('[LeaveService] Email notification failed (non-fatal):', e?.message || e));
    }
  },

  async updateLeaveStatus(id: string, status: string, remarks: string, role: string) {
    if (!isSupabaseConfigured()) return;
    const update: any = { status };
    if (role === 'MANAGER') {
      update.manager_remarks = remarks;
      if (status === 'APPROVED') update.status = 'PENDING_HR';
    } else if (role === 'ADMIN' || role === 'HR') {
      update.approver_remarks = remarks;
    } else {
      update.approver_remarks = remarks;
    }
    // .select() matters here. A write refused by a row-level policy is not an
    // error — PostgREST reports success having changed zero rows. Without
    // asking for the affected rows back, a reviewer acting on a record they
    // cannot touch sees a success toast and no change, which is precisely what
    // made the August 2026 rejections so hard to reason about.
    const { data: updated, error } = await supabase
      .from('leaves').update(update).eq('id', id.trim()).select('id');
    if (error) throw new Error('Access Denied');
    if (!updated || updated.length === 0) {
      throw new Error('This request could not be updated. It may belong to another organization, or it may have already been actioned.');
    }
    leaveService.clearCache();
    apiClient.notify();

    // Determine email notification action
    let emailAction: string | null = null;
    if (role === 'MANAGER') {
      emailAction = status === 'APPROVED' ? 'MANAGER_APPROVED' : 'MANAGER_REJECTED';
    } else if (role === 'ADMIN' || role === 'HR') {
      emailAction = status === 'APPROVED' ? 'HR_APPROVED' : 'HR_REJECTED';
    }

    // Fire-and-forget email notification
    if (emailAction) {
      const orgId = apiClient.getOrganizationId();
      supabase.functions.invoke('notify-leave-email', {
        body: { leaveId: id.trim(), orgId, action: emailAction },
      }).catch(e => console.warn('[LeaveService] Email notification failed (non-fatal):', e?.message || e));
    }
  },

  async adminCreateLeave(data: {
    employeeId: string;
    employeeName: string;
    type: string;
    startDate: string;
    endDate: string;
    totalDays: number;
    reason: string;
    status: string;
    remarks: string;
  }) {
    if (!isSupabaseConfigured()) return;

    let lineManagerId: string | null = null;
    try {
      const { data: emp } = await supabase
        .from('profiles')
        .select('line_manager_id')
        .eq('id', data.employeeId.trim())
        .single();
      lineManagerId = reportingManagerId(data.employeeId.trim(), emp?.line_manager_id);
    } catch (e) { /* non-fatal */ }

    const orgId = apiClient.getOrganizationId();
    const payload: any = {
      employee_id: data.employeeId.trim(),
      employee_name: data.employeeName,
      line_manager_id: lineManagerId,
      type: data.type,
      start_date: data.startDate || null,
      end_date: data.endDate || null,
      total_days: Number(data.totalDays) || 0,
      reason: data.reason || '',
      status: data.status || 'APPROVED',
      approver_remarks: data.remarks || '',
      applied_date: new Date().toISOString(),
      organization_id: orgId,
    };

    const { error } = await supabase.from('leaves').insert(payload);
    if (error) throw new Error('Failed to create leave record');
    leaveService.clearCache();
    apiClient.notify();
  },

  async adminUpdateLeave(id: string, data: {
    type?: string;
    startDate?: string;
    endDate?: string;
    totalDays?: number;
    reason?: string;
    status?: string;
    managerRemarks?: string;
    approverRemarks?: string;
  }) {
    if (!isSupabaseConfigured()) return;
    const update: any = {};
    if (data.type !== undefined)           update.type = data.type;
    if (data.startDate !== undefined)      update.start_date = data.startDate || null;
    if (data.endDate !== undefined)        update.end_date = data.endDate || null;
    if (data.totalDays !== undefined)      update.total_days = Number(data.totalDays);
    if (data.reason !== undefined)         update.reason = data.reason;
    if (data.status !== undefined)         update.status = data.status;
    if (data.managerRemarks !== undefined) update.manager_remarks = data.managerRemarks;
    if (data.approverRemarks !== undefined) update.approver_remarks = data.approverRemarks;

    const { data: updated, error } = await supabase
      .from('leaves').update(update).eq('id', id.trim()).select('id');
    if (error) throw new Error('Failed to update leave record');
    if (!updated || updated.length === 0) {
      throw new Error('This record could not be updated. It may belong to another organization.');
    }
    leaveService.clearCache();
    apiClient.notify();
  },

  async adminDeleteLeave(id: string) {
    if (!isSupabaseConfigured()) return;
    const { data: deleted, error } = await supabase
      .from('leaves').delete().eq('id', id.trim()).select('id');
    if (error) throw new Error('Failed to delete leave record');
    if (!deleted || deleted.length === 0) {
      throw new Error('This record could not be deleted. It may belong to another organization.');
    }
    leaveService.clearCache();
    apiClient.notify();
  },

  async getLeaveBalance(employeeId: string): Promise<LeaveBalance> {
    // ANNUAL comes from profiles.leave_balance (HR's real figure, kept up to date by the
    // database when annual leave is approved). Other types count the days taken this
    // calendar year, starting at 0. See src/utils/leaveBalance.ts.
    const policy = await organizationService.getLeavePolicy();
    const defaults = policy?.defaults ?? { ANNUAL: 15, SICK: 14 };
    const overrides = policy?.overrides ?? {};
    const quota = overrides[employeeId] || defaults;
    const balance: LeaveBalance = { employeeId };
    for (const type of Object.keys(quota)) {
      balance[type] = countsUp(type) ? 0 : (quota[type] as number);
    }
    if (!isSupabaseConfigured()) return balance;
    try {
      const id = employeeId.trim();
      const yearStart = `${new Date().getFullYear()}-01-01`;
      const [{ data: prof }, { data, error }] = await Promise.all([
        supabase.from('profiles').select('leave_balance').eq('id', id).maybeSingle(),
        supabase.from('leaves').select('type, total_days, start_date').eq('employee_id', id).eq('status', 'APPROVED'),
      ]);
      if (error) throw error;
      const hrBalance = prof?.leave_balance;
      const useHrBalance = hrBalance !== null && hrBalance !== undefined;
      if (useHrBalance) balance[BALANCE_TYPE] = Number(hrBalance);
      (data ?? []).forEach(r => {
        const type = (r.type as string) || '';
        const days = Number(r.total_days) || 0;
        if (countsUp(type)) {
          if ((r.start_date || '') >= yearStart) {
            balance[type] = (Number(balance[type]) || 0) + days;
          }
        } else if (!useHrBalance && typeof balance[type] === 'number') {
          // No HR figure for this person yet: fall back to allowance minus approved days.
          balance[type] = (balance[type] as number) - days;
        }
      });
      for (const k of Object.keys(balance)) {
        if (k !== 'employeeId') balance[k] = Math.round(Number(balance[k]) * 100) / 100;
      }
      return balance;
    } catch (e) { return balance; }
  },
};
