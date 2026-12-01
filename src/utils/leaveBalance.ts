// How each leave type is shown on the balance cards.
//
// ANNUAL: the real balance HR keeps in profiles.leave_balance (entered in Supabase).
//   Approved annual leave is taken off that balance by the database (migration 0059).
// Every other type (CASUAL, SICK, …): days taken this calendar year, counting up
//   from 0 as leave is approved. There is no allowance to run out of.

export const BALANCE_TYPE = 'ANNUAL';

/** True when the card shows days taken (counting up) rather than days left. */
export const countsUp = (type: string): boolean => type.toUpperCase() !== BALANCE_TYPE;

export const cardLabel = (type: string): string =>
  countsUp(type) ? 'Taken this year' : 'Days available';

/** Round to at most 2 decimals and drop trailing zeros (26.00 → 26, 6.90 → 6.9). */
export const formatDays = (n: number | string | undefined | null): string => {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 100) / 100);
};
