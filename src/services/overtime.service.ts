import { supabase, isSupabaseConfigured } from './supabase';
import { apiClient } from './api.client';
import type { OvertimeRequest, OvertimeStatus } from '../utils/overtime';
import { overtimeHours } from '../utils/overtime';

const mapRow = (r: any): OvertimeRequest => ({
  id: r.id,
  organizationId: r.organization_id,
  employeeId: r.employee_id,
  employeeName: r.employee_name || '',
  lineManagerId: r.line_manager_id || undefined,
  workDate: r.work_date,
  startTime: (r.start_time || '').slice(0, 5),
  endTime: (r.end_time || '').slice(0, 5),
  hours: Number(r.hours) || 0,
  reason: r.reason || '',
  status: r.status as OvertimeStatus,
  remarks: r.remarks || undefined,
  decidedByName: r.decided_by_name || undefined,
  decidedAt: r.decided_at || undefined,
  created: r.created,
});

/** Turn a database refusal into the sentence written in migration 0061. */
const cleanError = (e: any): Error => {
  const msg = e?.message || String(e || 'Something went wrong.');
  const m = /OVERTIME_(?:INVALID|DENIED):\s*(.*)$/.exec(msg);
  return new Error(m ? m[1] : msg);
};

export const overtimeService = {
  /** Everything this person may see: their own, their team's, or (Admin/HR) everyone's. */
  async list(): Promise<OvertimeRequest[]> {
    if (!isSupabaseConfigured()) return [];
    let q = supabase.from('overtime').select('*').order('work_date', { ascending: false }).order('created', { ascending: false }).limit(500);
    const orgId = apiClient.getOrganizationId();
    if (orgId) q = q.eq('organization_id', orgId);
    const { data, error } = await q;
    if (error) throw cleanError(error);
    return (data ?? []).map(mapRow);
  },

  async create(v: { employeeId: string; employeeName: string; workDate: string; startTime: string; endTime: string; reason: string }) {
    const orgId = apiClient.getOrganizationId();
    if (!orgId) throw new Error('Your organization could not be found. Log in again and retry.');
    const { error } = await supabase.from('overtime').insert({
      organization_id: orgId,
      employee_id: v.employeeId,
      employee_name: v.employeeName,
      work_date: v.workDate,
      start_time: v.startTime,
      end_time: v.endTime,
      hours: overtimeHours(v.startTime, v.endTime),
      reason: v.reason.trim(),
    });
    if (error) throw cleanError(error);
    apiClient.notify();
  },

  async decide(id: string, status: 'APPROVED' | 'REJECTED', remarks: string) {
    const { data, error } = await supabase.from('overtime')
      .update({ status, remarks: remarks.trim() || null })
      .eq('id', id)
      .select('id');
    if (error) throw cleanError(error);
    if (!data?.length) throw new Error("You can't decide this request.");
    apiClient.notify();
  },

  async cancel(id: string) {
    const { data, error } = await supabase.from('overtime').update({ status: 'CANCELLED' }).eq('id', id).select('id');
    if (error) throw cleanError(error);
    if (!data?.length) throw new Error("This request can't be cancelled.");
    apiClient.notify();
  },
};
