import { describe, it, expect } from 'vitest';
import { overtimeOffer, shiftEndFor, isLateSignOutWindow, formatDuration } from '../utils/overtimeOffer';

const weekday = { endTime: '17:00:00', workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], isDefault: true };
const saturday = { endTime: '13:00:00', workingDays: ['Saturday'], isDefault: false };
const shifts = [weekday, saturday];
const at = (s: string) => new Date(s); // local time (no Z)

describe('overtime offered at sign-out', () => {
  it('needs at least 30 minutes past the shift end', () => {
    expect(overtimeOffer('2026-12-01', at('2026-12-01T17:20:00'), '17:00')).toBeNull();
    expect(overtimeOffer('2026-12-01', at('2026-12-01T16:00:00'), '17:00')).toBeNull();
    const o = overtimeOffer('2026-12-01', at('2026-12-01T17:30:00'), '17:00');
    expect(o).toMatchObject({ workDate: '2026-12-01', startTime: '17:00', endTime: '17:30', minutes: 30, nextDay: false });
  });

  it('counts a sign-out after midnight on the day worked', () => {
    const o = overtimeOffer('2026-12-01', at('2026-12-02T02:00:00'), '17:00');
    expect(o).toMatchObject({ workDate: '2026-12-01', startTime: '17:00', endTime: '02:00', minutes: 540, nextDay: true });
    expect(formatDuration(o!.minutes)).toBe('9 h');
  });

  it('starts Saturday overtime at 13:00', () => {
    // 2026-12-05 is a Saturday.
    expect(shiftEndFor('2026-12-05', weekday, shifts, '17:00')).toBe('13:00');
    const o = overtimeOffer('2026-12-05', at('2026-12-05T15:00:00'), shiftEndFor('2026-12-05', weekday, shifts));
    expect(o?.minutes).toBe(120);
    expect(o?.startTime).toBe('13:00');
  });

  it('uses the weekday shift end, then the office end, then 17:00', () => {
    expect(shiftEndFor('2026-12-01', weekday, shifts)).toBe('17:00');
    expect(shiftEndFor('2026-12-06', null, [], '16:30')).toBe('16:30'); // Sunday, no shift
    expect(shiftEndFor('2026-12-06', null, [])).toBe('17:00');
  });

  it('caps the offer at 16 hours', () => {
    expect(overtimeOffer('2026-12-01', at('2026-12-02T12:00:00'), '17:00')?.minutes).toBe(16 * 60);
  });

  it('lets yesterday be signed out until 06:00', () => {
    expect(isLateSignOutWindow('2026-12-01', at('2026-12-02T02:00:00'))).toBe(true);
    expect(isLateSignOutWindow('2026-12-01', at('2026-12-02T05:59:00'))).toBe(true);
    expect(isLateSignOutWindow('2026-12-01', at('2026-12-02T06:00:00'))).toBe(false);
    expect(isLateSignOutWindow('2026-11-30', at('2026-12-02T02:00:00'))).toBe(false);
    expect(isLateSignOutWindow('2026-12-02', at('2026-12-02T02:00:00'))).toBe(false);
  });
});
