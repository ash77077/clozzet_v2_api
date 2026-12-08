/**
 * Pure payroll calculation functions.
 * No NestJS dependencies — all inputs are plain data objects.
 * All money in AMD, whole numbers (Math.round everywhere).
 * All salaries/rates are NET (take-home).
 */

import { WorkCalendarOverride, HrSettingsData, countWorkingDays, countWorkingDaysInMonth, isWorkingDay } from './date.util';

export type AttendanceStatus = 'present' | 'half_day' | 'absent';

export interface AttendanceDay {
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
}

export interface AdjustmentInput {
  id: string;
  type: 'advance' | 'bonus' | 'fine';
  amount: number;
  date: string; // YYYY-MM-DD effective from — applies on first payday on or after this date
  installments: number; // 1 = all at once
  remainingAmount: number;
}

export interface EmployeePayInput {
  id: string;
  payType: 'daily_wage' | 'monthly_salary';
  rate: number; // AMD/day or AMD/month
  deductAbsences: boolean; // monthly only
  splitMode: 'percent' | 'fixed_bank';
  cashPercent?: number;
  bankPercent?: number;
  fixedBankAmount?: number;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
}

export interface PayResult {
  basis: string;
  workingDaysInPeriod: number;
  daysWorked: number; // present + 0.5*half
  earned: number;
  bonuses: number;
  fines: number;
  advances: number;
  absenceDeduction: number;
  toPay: number;
  cash: number;
  bank: number;
  carryOver: number; // amount that couldn't fit (would make toPay negative)
  adjustmentsApplied: { id: string; amountDeducted: number }[];
  warnings: string[];
}

/** First payday date string in a half-period (15th or last day of month) */
function paydayDate(year: number, month: number, half: 1 | 2): string {
  if (half === 1) {
    return `${year}-${String(month).padStart(2, '0')}-15`;
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/** Adjustments that activate on this half-period payday */
function adjustmentsForPeriod(
  adjustments: AdjustmentInput[],
  year: number,
  month: number,
  half: 1 | 2,
): AdjustmentInput[] {
  const payday = paydayDate(year, month, half);
  return adjustments.filter(a => a.remainingAmount > 0 && a.date <= payday);
}

/**
 * Apply cash/bank split to a net amount.
 * Returns whole-number cash and bank, bank = round(toPay × bank% / 100),
 * cash = toPay - bank (takes the rounding remainder).
 */
export function applySplit(
  toPay: number,
  employee: Pick<EmployeePayInput, 'splitMode' | 'cashPercent' | 'bankPercent' | 'fixedBankAmount'>,
): { cash: number; bank: number } {
  if (toPay <= 0) return { cash: 0, bank: 0 };

  if (employee.splitMode === 'fixed_bank') {
    const bank = Math.min(employee.fixedBankAmount ?? 0, toPay);
    return { bank, cash: toPay - bank };
  }

  // percent mode
  const bankPct = employee.bankPercent ?? 50;
  const bank = Math.round((toPay * bankPct) / 100);
  return { bank, cash: toPay - bank };
}

/**
 * Calculate one employee's pay for one half-period.
 */
export function calcPay(
  employee: EmployeePayInput,
  year: number,
  month: number,
  half: 1 | 2,
  attendanceDays: AttendanceDay[], // only days within this half-period
  allAdjustments: AdjustmentInput[],
  settings: HrSettingsData,
  overrides: WorkCalendarOverride[],
): PayResult {
  const warnings: string[] = [];

  // --- Working days in period (clamped by employment dates) ---
  const workingDaysInPeriod = countWorkingDays(
    year, month, half, settings, overrides,
    employee.id, employee.startDate, employee.endDate,
  );

  // --- Days worked = present + 0.5 × half_day (also include working day overrides on "off" days) ---
  // Only count days within employment window
  const attendanceMap = new Map(attendanceDays.map(a => [a.date, a.status]));

  let daysWorked = 0;
  // Count days that are working days or status was explicitly set
  attendanceDays.forEach(a => {
    if (employee.startDate && a.date < employee.startDate) return;
    if (employee.endDate && a.date > employee.endDate) return;
    if (a.status === 'present') daysWorked += 1;
    else if (a.status === 'half_day') daysWorked += 0.5;
    // absent counts 0
  });

  // Count unmarked working days as Present
  const { daysInHalf } = require('./date.util') as typeof import('./date.util');
  const halfDays = daysInHalf(year, month, half);
  halfDays.forEach(date => {
    if (employee.startDate && date < employee.startDate) return;
    if (employee.endDate && date > employee.endDate) return;
    if (attendanceMap.has(date)) return; // already counted
    if (isWorkingDay(date, settings, overrides, employee.id)) {
      daysWorked += 1; // unmarked working day = present
    }
  });

  // --- Earned ---
  let earned = 0;
  let basis = '';
  let absenceDeduction = 0;

  if (employee.payType === 'daily_wage') {
    earned = Math.round(daysWorked * employee.rate);
    basis = `${employee.rate.toLocaleString("en-US")} AMD / day`;
  } else {
    // Monthly salary: half = rate / 2 per payday
    const halfSalary = Math.round(employee.rate / 2);

    // Prorate if employed only part of the period
    if (workingDaysInPeriod > 0 && workingDaysInPeriod < countWorkingDays(year, month, half, settings, overrides)) {
      // partial month: earned = rate / totalWorkingDaysInMonth * daysWorked
      const totalWorkingDaysInMonth = countWorkingDaysInMonth(year, month, settings, overrides);
      earned = totalWorkingDaysInMonth > 0
        ? Math.round((employee.rate / totalWorkingDaysInMonth) * daysWorked)
        : halfSalary;
    } else {
      earned = halfSalary;
    }

    // Absence deduction (monthly only, if enabled)
    // Rate uses full calendar working days (not clamped by employment window)
    if (employee.deductAbsences) {
      const totalWorkingDaysInMonth = countWorkingDaysInMonth(
        year, month, settings, overrides, employee.id,
      );
      // Count absences and half-days in this period from attendance
      let absences = 0;
      let halfDaysCount = 0;
      attendanceDays.forEach(a => {
        if (employee.startDate && a.date < employee.startDate) return;
        if (employee.endDate && a.date > employee.endDate) return;
        if (a.status === 'absent') absences++;
        else if (a.status === 'half_day') halfDaysCount++;
      });
      const deductDays = absences + 0.5 * halfDaysCount;
      if (deductDays > 0 && totalWorkingDaysInMonth > 0) {
        absenceDeduction = Math.round((employee.rate / totalWorkingDaysInMonth) * deductDays);
        earned = Math.max(0, earned - absenceDeduction);
      }
    }
    basis = `${employee.rate.toLocaleString("en-US")} AMD / month`;
  }

  // --- Adjustments for this payday ---
  const periodAdjustments = adjustmentsForPeriod(allAdjustments, year, month, half);

  let bonuses = 0;
  let fines = 0;
  let advances = 0;
  const adjustmentsApplied: { id: string; amountDeducted: number }[] = [];

  periodAdjustments.forEach(adj => {
    if (adj.type === 'bonus') {
      bonuses += adj.amount; // bonuses always applied in full
      adjustmentsApplied.push({ id: adj.id, amountDeducted: adj.amount });
    }
  });

  // toPay before deductions
  let toPay = earned + bonuses;
  let carryOver = 0;

  // Apply fines and advances — carry over if would go negative
  periodAdjustments
    .filter(adj => adj.type !== 'bonus')
    .forEach(adj => {
      const installmentAmount = Math.ceil(adj.remainingAmount / adj.installments);
      const deductable = Math.min(installmentAmount, adj.remainingAmount);

      if (toPay - deductable < 0) {
        // Can deduct partially or not at all
        if (toPay > 0) {
          const partial = toPay;
          carryOver += deductable - partial;
          if (adj.type === 'fine') fines += partial;
          else advances += partial;
          toPay = 0;
          adjustmentsApplied.push({ id: adj.id, amountDeducted: partial });
          warnings.push(`${adj.type} of ${adj.remainingAmount} AMD couldn't be fully deducted — ${deductable - partial} AMD carried to next payday`);
        } else {
          carryOver += deductable;
          warnings.push(`${adj.type} of ${adj.remainingAmount} AMD deferred to next payday (insufficient pay)`);
        }
      } else {
        if (adj.type === 'fine') fines += deductable;
        else advances += deductable;
        toPay -= deductable;
        adjustmentsApplied.push({ id: adj.id, amountDeducted: deductable });
      }
    });

  toPay = Math.max(0, toPay);

  const { cash, bank } = applySplit(toPay, employee);

  return {
    basis,
    workingDaysInPeriod,
    daysWorked,
    earned,
    bonuses,
    fines,
    advances,
    absenceDeduction,
    toPay,
    cash,
    bank,
    carryOver,
    adjustmentsApplied,
    warnings,
  };
}
