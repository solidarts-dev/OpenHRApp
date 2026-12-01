// Regression test for the frozen workday session manager (forgotten sign-outs).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

let openRows: any[] = [];
const updates: { id: string; check_out: string; remarks: string }[] = [];

vi.mock('../services/supabase', () => {
  const builder = (table: string) => {
    const state: any = { table, filters: {} as Record<string, any>, update: null };
    const b: any = {
      select: () => b,
      eq: (k: string, v: any) => { state.filters[k] = v; return b; },
      is: () => b,
      limit: async () => ({ data: openRows, error: null }),
      update: (u: any) => { state.update = u; return b; },
      single: async () => {
        if (state.update) {
          const row = openRows.find(r => r.id === state.filters.id);
          updates.push({ id: row.id, ...state.update });
          return { data: { ...row, ...state.update }, error: null };
        }
        return { data: { shift_id: 'weekday' }, error: null };
      },
    };
    return b;
  };
  return {
    isSupabaseConfigured: () => true,
    supabase: { from: builder, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) } },
  };
});
vi.mock('../services/api.client', () => ({ apiClient: { notify: vi.fn() } }));
vi.mock('../services/organization.service', () => ({ organizationService: { getConfig: async () => ({ officeEndTime: '17:00', autoSessionCloseTime: '19:00' }) } }));
vi.mock('../services/shift.service', () => {
  const weekday = { id: 'weekday', endTime: '17:00:00', autoSessionCloseTime: '19:00:00', workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], isDefault: true };
  const saturday = { id: 'sat', endTime: '13:00:00', autoSessionCloseTime: '14:00:00', workingDays: ['Saturday'], isDefault: false };
  return { shiftService: { resolveShiftForEmployee: async () => weekday, getShifts: async () => [weekday, saturday] } };
});

import { workdaySessionManager } from '../services/workday/workdaySessionManager';

const row = (id: string, date: string) => ({ id, employee_id: 'e1', date, check_in: `${date}T06:00:00Z`, check_out: null, remarks: '', status: 'PRESENT', duty_type: 'OFFICE' });
const localHM = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

describe('workday session manager: forgotten sign-outs', () => {
  beforeEach(() => { updates.length = 0; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('never closes today\'s session', async () => {
    vi.setSystemTime(new Date('2026-12-02T10:00:00'));
    openRows = [row('t', '2026-12-02')];
    const r = await workdaySessionManager.reconcileOpenSessions('e1');
    expect(r.active?.id).toBe('t');
    expect(updates).toHaveLength(0);
  });

  it('keeps yesterday open before 06:00 so its owner can sign out', async () => {
    vi.setSystemTime(new Date('2026-12-02T02:00:00'));
    openRows = [row('y', '2026-12-01')];
    const r = await workdaySessionManager.reconcileOpenSessions('e1');
    expect(r.active?.id).toBe('y');
    expect(updates).toHaveLength(0);
  });

  it('closes yesterday at the shift end (17:00) after 06:00', async () => {
    vi.setSystemTime(new Date('2026-12-02T06:00:00'));
    openRows = [row('y', '2026-12-01')];
    const r = await workdaySessionManager.reconcileOpenSessions('e1');
    expect(r.active).toBeUndefined();
    expect(updates).toHaveLength(1);
    expect(localHM(updates[0].check_out)).toBe('17:00');
    expect(updates[0].remarks).toContain('Auto-closed');
  });

  it('closes a forgotten Saturday at 13:00', async () => {
    vi.setSystemTime(new Date('2026-12-07T09:00:00'));
    openRows = [row('s', '2026-12-05')];
    await workdaySessionManager.reconcileOpenSessions('e1');
    expect(localHM(updates[0].check_out)).toBe('13:00');
  });
});
