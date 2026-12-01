import { describe, it, expect } from 'vitest';
import { overtimeHours, validateOvertime, canDecide, approvedHours, todayHarare } from '../utils/overtime';

describe('overtime', () => {
  it('counts hours, including past midnight', () => {
    expect(overtimeHours('17:00', '19:30')).toBe(2.5);
    expect(overtimeHours('20:00', '02:00')).toBe(6);
    expect(overtimeHours('08:00', '08:00')).toBe(0);
    expect(overtimeHours('17:10', '18:00')).toBe(0.83);
  });

  it('checks the form', () => {
    const ok = { workDate: '2026-12-01', startTime: '17:00', endTime: '19:00', reason: 'Print run' };
    expect(validateOvertime(ok, '2026-12-01')).toBeNull();
    expect(validateOvertime({ ...ok, workDate: '2026-12-02' }, '2026-12-01')).toMatch(/today or an earlier/);
    expect(validateOvertime({ ...ok, workDate: '2026-09-01' }, '2026-12-01')).toMatch(/60 days/);
    expect(validateOvertime({ ...ok, endTime: '17:00' }, '2026-12-01')).toMatch(/different/);
    expect(validateOvertime({ ...ok, startTime: '06:00', endTime: '23:00' }, '2026-12-01')).toMatch(/16 hours/);
    expect(validateOvertime({ ...ok, reason: '  ' }, '2026-12-01')).toMatch(/what the overtime/);
  });

  it('lets admins, HR and the line manager decide, never the employee', () => {
    const r = { employeeId: 'e1', lineManagerId: 'm1', status: 'PENDING' as const };
    expect(canDecide({ id: 'm1', role: 'EMPLOYEE' }, r)).toBe(true);
    expect(canDecide({ id: 'a1', role: 'ADMIN' }, r)).toBe(true);
    expect(canDecide({ id: 'h1', role: 'HR' }, r)).toBe(true);
    expect(canDecide({ id: 'x1', role: 'MANAGER' }, r)).toBe(false);
    expect(canDecide({ id: 'e1', role: 'ADMIN' }, r)).toBe(false);
    expect(canDecide({ id: 'a1', role: 'ADMIN' }, { ...r, status: 'APPROVED' })).toBe(false);
  });

  it('adds up approved hours only', () => {
    expect(approvedHours([
      { status: 'APPROVED', hours: 2.5 }, { status: 'PENDING', hours: 3 }, { status: 'APPROVED', hours: 1.25 },
    ])).toBe(3.75);
  });

  it('uses the Zimbabwe date', () => {
    expect(todayHarare(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-02');
  });
});
