// Overtime rules shared by the Overtime page and its tests (database rules: migration 0061).

export type OvertimeStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface OvertimeRequest {
  id: string;
  organizationId: string;
  employeeId: string;
  employeeName: string;
  lineManagerId?: string;
  workDate: string;   // YYYY-MM-DD
  startTime: string;  // HH:mm
  endTime: string;    // HH:mm
  hours: number;
  reason: string;
  status: OvertimeStatus;
  remarks?: string;
  decidedByName?: string;
  decidedAt?: string;
  created: string;
}

const toMinutes = (t: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

/**
 * Hours between start and end, rounded to 2 decimals. An end earlier than the start means
 * the overtime ran past midnight (e.g. 20:00 to 02:00 = 6 h). Same time = 0.
 */
export const overtimeHours = (start: string, end: string): number => {
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a === null || b === null || a === b) return 0;
  const mins = b > a ? b - a : 24 * 60 - a + b;
  return Math.round((mins / 60) * 100) / 100;
};

export const formatHours = (h: number): string => {
  const v = Math.round((Number(h) || 0) * 100) / 100;
  return `${v} h`;
};

/** Today in Zimbabwe (the database uses the same day boundary). */
export const todayHarare = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Harare' }).format(now);

/** An error message for the form, or null when it can be sent. */
export const validateOvertime = (
  v: { workDate: string; startTime: string; endTime: string; reason: string },
  today: string = todayHarare(),
): string | null => {
  if (!v.workDate) return 'Choose the date you worked the overtime.';
  if (v.workDate > today) return 'Overtime can only be logged for today or an earlier day.';
  const oldest = new Date(`${today}T00:00:00Z`);
  oldest.setUTCDate(oldest.getUTCDate() - 60);
  if (v.workDate < oldest.toISOString().slice(0, 10)) return "Overtime older than 60 days can't be logged. Ask HR.";
  if (!v.startTime || !v.endTime) return 'Enter the start and end time.';
  const h = overtimeHours(v.startTime, v.endTime);
  if (h <= 0) return 'The end time must be different from the start time.';
  if (h > 16) return 'That is more than 16 hours. Check the start and end time.';
  if (!v.reason.trim()) return 'Say what the overtime was for.';
  return null;
};

/** Admins, HR and the employee's line manager decide; never on your own request. */
export const canDecide = (
  viewer: { id: string; role: string },
  r: Pick<OvertimeRequest, 'employeeId' | 'lineManagerId' | 'status'>,
): boolean => {
  if (r.status !== 'PENDING' || r.employeeId === viewer.id) return false;
  return viewer.role === 'ADMIN' || viewer.role === 'HR' || r.lineManagerId === viewer.id;
};

/** Total approved hours. */
export const approvedHours = (rows: Pick<OvertimeRequest, 'status' | 'hours'>[]): number =>
  Math.round(rows.filter(r => r.status === 'APPROVED').reduce((s, r) => s + (Number(r.hours) || 0), 0) * 100) / 100;
