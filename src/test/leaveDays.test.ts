import { describe, it, expect } from 'vitest';
import { countLeaveDays } from '../utils/leaveDays';

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

describe('leave days', () => {
  // 2026-12-07 is a Monday; 2026-12-12 Saturday; 2026-12-13 Sunday.
  it('counts a Saturday as half a day', () => {
    expect(countLeaveDays('2026-12-12', '2026-12-12', weekdays).days).toBe(0.5);
    expect(countLeaveDays('2026-12-12', '2026-12-12', [...weekdays, 'Saturday']).days).toBe(0.5);
  });

  it('counts Monday to Saturday as 5.5 and skips Sunday', () => {
    const r = countLeaveDays('2026-12-07', '2026-12-13', weekdays);
    expect(r.days).toBe(5.5);
    expect(r.saturdays).toBe(1);
    expect(r.daysOff).toBe(1);
    expect(r.details).toBe('1 Saturday counted as half a day. 1 day off excluded.');
  });

  it('two weeks Monday to Friday = 10 + 0.5', () => {
    expect(countLeaveDays('2026-12-07', '2026-12-18', weekdays).days).toBe(10.5);
  });

  it('skips public holidays, including on a Saturday', () => {
    const r = countLeaveDays('2026-12-21', '2026-12-26', weekdays, ['2026-12-25', '2026-12-26']);
    // Mon-Thu = 4, Fri 25th holiday, Sat 26th holiday
    expect(r.days).toBe(4);
    expect(r.holidays).toBe(2);
  });

  it('accepts 3-letter working days and rejects reversed ranges', () => {
    expect(countLeaveDays('2026-12-07', '2026-12-08', ['MON', 'TUE']).days).toBe(2);
    expect(countLeaveDays('2026-12-08', '2026-12-07', weekdays).invalid).toBe(true);
  });
});
