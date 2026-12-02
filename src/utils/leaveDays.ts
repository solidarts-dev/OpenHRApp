// How many leave days a date range uses.
//
// Rules (Solid Arts):
//   * Saturday is a half day: 0.5 leave day (the Saturday shift is 08:00-13:00).
//   * Other working days count 1; days the person doesn't work (Sunday) count 0.
//   * Public holidays count 0.

const DAY_NAME_MAP: Record<string, string> = {
  MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday',
  FRI: 'Friday', SAT: 'Saturday', SUN: 'Sunday',
};
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const SATURDAY_LEAVE_DAYS = 0.5;

/** Accepts full names or 3-letter codes (MON, Tue...). */
export const normalizeWorkingDays = (days: string[] = []): string[] =>
  days.map(d => DAY_NAME_MAP[String(d).slice(0, 3).toUpperCase()] || d);

export interface LeaveDayCount {
  days: number;
  saturdays: number;      // half days counted
  daysOff: number;        // e.g. Sundays, not counted
  holidays: number;       // public holidays, not counted
  details: string;        // short explanation for the form
  invalid?: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const countLeaveDays = (
  start: string,
  end: string,
  workingDays: string[],
  holidayDates: string[] = [],
): LeaveDayCount => {
  const empty = { days: 0, saturdays: 0, daysOff: 0, holidays: 0, details: '' };
  if (!start || !end) return empty;
  // Work in UTC so the weekday never shifts with the phone's time zone.
  const cur = new Date(`${start}T00:00:00Z`);
  const stop = new Date(`${end}T00:00:00Z`);
  if (isNaN(cur.getTime()) || isNaN(stop.getTime())) return empty;
  if (cur > stop) return { ...empty, details: 'Invalid Date Range', invalid: true };

  const works = new Set(normalizeWorkingDays(workingDays));
  const holidays = new Set(holidayDates);
  let units = 0; // half-days, to avoid rounding errors
  let saturdays = 0, daysOff = 0, hols = 0;

  for (let d = cur; d <= stop; d = new Date(d.getTime() + 86_400_000)) {
    const ymd = d.toISOString().slice(0, 10);
    const day = WEEKDAYS[d.getUTCDay()];
    if (day === 'Saturday') {
      if (holidays.has(ymd)) hols++;
      else { units += SATURDAY_LEAVE_DAYS * 2; saturdays++; }
    } else if (!works.has(day)) {
      daysOff++;
    } else if (holidays.has(ymd)) {
      hols++;
    } else {
      units += 2;
    }
  }

  const parts: string[] = [];
  if (saturdays) parts.push(`${plural(saturdays, 'Saturday')} counted as half a day.`);
  if (daysOff) parts.push(`${plural(daysOff, 'day')} off excluded.`);
  if (hols) parts.push(`${plural(hols, 'holiday')} excluded.`);
  return { days: units / 2, saturdays, daysOff, holidays: hols, details: parts.join(' ') };
};
