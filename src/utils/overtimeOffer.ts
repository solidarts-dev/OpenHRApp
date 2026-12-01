// Overtime offered when someone signs out after their shift, and the rules for
// forgotten sign-outs. Pure functions so the attendance screen and the workday
// session manager share one tested rule.

import type { Shift } from '../types';

/** Signing out at least this long after the shift end offers overtime. */
export const MIN_OVERTIME_MINUTES = 30;
/** Longest overtime offered in one go (same limit as the Overtime page). */
export const MAX_OVERTIME_MINUTES = 16 * 60;
/** A session from yesterday can still be signed out by its owner until this local time. */
export const LATE_SIGNOUT_CUTOFF = '06:00';
export const DEFAULT_SHIFT_END = '17:00';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD of a Date in the device's local time (not UTC). */
export const localYMD = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** HH:mm of a Date in the device's local time. */
export const localHM = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const toHM = (t: string | undefined | null): string | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  return m ? `${pad(Number(m[1]))}:${m[2]}` : null;
};

const weekdayOf = (ymd: string): string => WEEKDAYS[new Date(`${ymd}T12:00:00`).getDay()];

const addDays = (ymd: string, days: number): string => {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + days);
  return localYMD(d);
};

/**
 * When the working day ended for this date: the person's shift if it works that weekday,
 * otherwise a shift that does (e.g. the Saturday shift), otherwise the office end time, then 17:00.
 */
export const shiftEndFor = (
  ymd: string,
  assigned: Pick<Shift, 'endTime' | 'workingDays'> | null | undefined,
  allShifts: Pick<Shift, 'endTime' | 'workingDays' | 'isDefault'>[] = [],
  officeEndTime?: string,
): string => {
  const day = weekdayOf(ymd);
  const works = (s?: { workingDays?: string[] } | null) =>
    !!s && (!s.workingDays || s.workingDays.length === 0 || s.workingDays.includes(day));
  if (assigned && works(assigned) && toHM(assigned.endTime)) return toHM(assigned.endTime)!;
  const forDay = allShifts.filter(s => s.workingDays?.includes(day) && toHM(s.endTime));
  const pick = forDay.find(s => s.isDefault) || forDay[0];
  if (pick) return toHM(pick.endTime)!;
  if (assigned && toHM(assigned.endTime)) return toHM(assigned.endTime)!;
  return toHM(officeEndTime) || DEFAULT_SHIFT_END;
};

/** The moment the shift ended, as a local Date. */
export const shiftEndDate = (ymd: string, shiftEnd: string): Date => new Date(`${ymd}T${toHM(shiftEnd) || DEFAULT_SHIFT_END}:00`);

/**
 * True when a session dated `sessionYMD` is yesterday's and it is still before the cut-off,
 * so its owner can sign out themselves (and get the overtime).
 */
export const isLateSignOutWindow = (sessionYMD: string, now: Date = new Date()): boolean =>
  sessionYMD === addDays(localYMD(now), -1) && localHM(now) < LATE_SIGNOUT_CUTOFF;

export interface OvertimeOffer {
  workDate: string;   // the day the shift was worked
  startTime: string;  // HH:mm (shift end, or check-in on a day off)
  endTime: string;    // HH:mm (sign-out)
  minutes: number;
  nextDay: boolean;   // signed out after midnight
  dayOff?: boolean;   // worked on a day with no shift (e.g. Sunday): all of it is overtime
}

const sameDay = (a: string, b: string) => a.slice(0, 3).toUpperCase() === b.slice(0, 3).toUpperCase();

/**
 * Whether `ymd` is a normal working day: the person's shift or any shift works that weekday.
 * With no shifts set up, the organization's working days decide. Sunday is a day off at Solid Arts.
 */
export const isWorkingDay = (
  ymd: string,
  assigned: Pick<Shift, 'workingDays'> | null | undefined,
  allShifts: Pick<Shift, 'workingDays'>[] = [],
  orgWorkingDays: string[] = [],
): boolean => {
  const day = weekdayOf(ymd);
  const works = (days?: string[]) => (days || []).some(d => sameDay(d, day));
  if (assigned && works(assigned.workingDays)) return true;
  if (allShifts.some(s => works(s.workingDays))) return true;
  if (!assigned && allShifts.length === 0) return works(orgWorkingDays);
  return false;
};

/** Check-in time as local HH:mm, from an ISO timestamp or an HH:mm string. */
export const checkInHM = (checkIn: string | undefined | null): string | null => {
  if (!checkIn) return null;
  if (/T\d{2}:\d{2}/.test(checkIn)) {
    const d = new Date(checkIn);
    return isNaN(d.getTime()) ? null : localHM(d);
  }
  return toHM(checkIn);
};

/** Overtime to offer at sign-out, or null when it is under 30 minutes. */
export const overtimeOffer = (sessionYMD: string, signOutAt: Date, shiftEnd: string): OvertimeOffer | null => {
  const end = shiftEndDate(sessionYMD, shiftEnd);
  const minutes = Math.floor((signOutAt.getTime() - end.getTime()) / 60_000);
  if (!(minutes >= MIN_OVERTIME_MINUTES)) return null;
  const capped = Math.min(minutes, MAX_OVERTIME_MINUTES);
  const stop = new Date(end.getTime() + capped * 60_000);
  return {
    workDate: sessionYMD,
    startTime: localHM(end),
    endTime: localHM(stop),
    minutes: capped,
    nextDay: localYMD(stop) !== sessionYMD,
  };
};

/** Overtime for a day off (e.g. Sunday): everything from check-in to sign-out, at least 30 min. */
export const dayOffOvertimeOffer = (sessionYMD: string, checkIn: string | null | undefined, signOutAt: Date): OvertimeOffer | null => {
  const start = checkInHM(checkIn);
  if (!start) return null;
  const offer = overtimeOffer(sessionYMD, signOutAt, start);
  return offer ? { ...offer, dayOff: true } : null;
};

export const formatDuration = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
};
