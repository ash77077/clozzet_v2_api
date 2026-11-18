/**
 * Pure date utilities for HR payroll calculations.
 * All dates are YYYY-MM-DD strings. No timezone shifts — always UTC midnight.
 */

export interface WorkCalendarOverride {
  date: string; // YYYY-MM-DD
  type: 'working_day' | 'day_off';
  employeeIds: string[]; // empty = whole team
}

export interface HrSettingsData {
  defaultWorkDays: number[]; // 0=Sun, 1=Mon … 6=Sat
}

const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5]; // Mon–Fri

/** Parse YYYY-MM-DD → UTC Date */
export function parseDate(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

/** Format UTC Date → YYYY-MM-DD */
export function formatDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** All calendar dates in [year, month] as YYYY-MM-DD strings */
export function daysInMonth(year: number, month: number): string[] {
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const result: string[] = [];
  for (let d = 1; d <= count; d++) {
    result.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return result;
}

/** Dates for one half of a month (half=1 → 1-15, half=2 → 16-last) */
export function daysInHalf(year: number, month: number, half: 1 | 2): string[] {
  const all = daysInMonth(year, month);
  return half === 1 ? all.filter(d => Number(d.slice(8)) <= 15) : all.filter(d => Number(d.slice(8)) > 15);
}

/**
 * Is this calendar date a working day, given settings + overrides for a specific employee?
 * Override for a specific employee takes precedence over team override.
 */
export function isWorkingDay(
  date: string,
  settings: HrSettingsData,
  overrides: WorkCalendarOverride[],
  employeeId?: string,
): boolean {
  const workDays = settings?.defaultWorkDays ?? DEFAULT_WORK_DAYS;
  const dow = parseDate(date).getUTCDay();

  // Find most specific override: employee-specific first, then team-wide
  const empOverride = employeeId
    ? overrides.find(o => o.date === date && o.employeeIds.includes(employeeId))
    : undefined;
  const teamOverride = overrides.find(o => o.date === date && o.employeeIds.length === 0);
  const override = empOverride ?? teamOverride;

  if (override) {
    return override.type === 'working_day';
  }
  return workDays.includes(dow);
}

/**
 * Count working days in a half-period for an employee, optionally
 * clamped by startDate / endDate (for partial-month employment).
 */
export function countWorkingDays(
  year: number,
  month: number,
  half: 1 | 2,
  settings: HrSettingsData,
  overrides: WorkCalendarOverride[],
  employeeId?: string,
  startDate?: string,
  endDate?: string,
): number {
  const days = daysInHalf(year, month, half);
  return days.filter(d => {
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return isWorkingDay(d, settings, overrides, employeeId);
  }).length;
}

/**
 * Count working days in the entire month (used for monthly salary proration).
 */
export function countWorkingDaysInMonth(
  year: number,
  month: number,
  settings: HrSettingsData,
  overrides: WorkCalendarOverride[],
  employeeId?: string,
  startDate?: string,
  endDate?: string,
): number {
  return (
    countWorkingDays(year, month, 1, settings, overrides, employeeId, startDate, endDate) +
    countWorkingDays(year, month, 2, settings, overrides, employeeId, startDate, endDate)
  );
}

/** Tax payment deadline = 20th of the month following [year, month] */
export function taxDeadline(year: number, month: number): string {
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-20`;
}
