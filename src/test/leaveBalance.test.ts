import { describe, it, expect } from 'vitest';
import { countsUp, cardLabel, formatDays } from '../utils/leaveBalance';

describe('leave balance cards', () => {
  it('annual shows days available, others count up', () => {
    expect(countsUp('ANNUAL')).toBe(false);
    expect(countsUp('SICK')).toBe(true);
    expect(countsUp('CASUAL')).toBe(true);
    expect(cardLabel('ANNUAL')).toBe('Days available');
    expect(cardLabel('SICK')).toBe('Taken this year');
  });
  it('formats days', () => {
    expect(formatDays(26)).toBe('26');
    expect(formatDays('6.90')).toBe('6.9');
    expect(formatDays(-3.3)).toBe('-3.3');
    expect(formatDays(undefined)).toBe('0');
  });
});
