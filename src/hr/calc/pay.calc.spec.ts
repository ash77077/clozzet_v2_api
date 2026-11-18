import { calcPay, applySplit, EmployeePayInput, AttendanceDay, AdjustmentInput } from './pay.calc';
import { HrSettingsData, WorkCalendarOverride } from './date.util';

const settings: HrSettingsData = { defaultWorkDays: [1, 2, 3, 4, 5] };
const noOverrides: WorkCalendarOverride[] = [];

function makeEmployee(overrides: Partial<EmployeePayInput> = {}): EmployeePayInput {
  return {
    id: 'emp1',
    payType: 'daily_wage',
    rate: 12_000,
    deductAbsences: false,
    splitMode: 'percent',
    cashPercent: 50,
    bankPercent: 50,
    ...overrides,
  };
}

// November 2026 half=1: 10 working days (Mon 2,3,4,5,6,9,10,11,12,13)
// November 2026 half=2: 10 working days (Mon 16,17,18,19,20,23,24,25,26,27)

describe('daily wage — full period, all present', () => {
  it('earns rate × working days', () => {
    // No explicit attendance = all working days counted as present
    const result = calcPay(makeEmployee(), 2026, 11, 1, [], [], settings, noOverrides);
    expect(result.earned).toBe(10 * 12_000); // 120,000
    expect(result.daysWorked).toBe(10);
  });
});

describe('daily wage — with absences', () => {
  it('deducts absent days from daysWorked', () => {
    const attendance: AttendanceDay[] = [
      { date: '2026-11-02', status: 'absent' },
      { date: '2026-11-04', status: 'half_day' },
    ];
    const result = calcPay(makeEmployee(), 2026, 11, 1, attendance, [], settings, noOverrides);
    // 10 working days: 2 explicit (absent, half), 8 unmarked (present)
    // daysWorked = 0 + 0.5 + 8 = 8.5
    expect(result.daysWorked).toBe(8.5);
    expect(result.earned).toBe(Math.round(8.5 * 12_000)); // 102,000
  });
});

describe('daily wage — partial month (started mid-period)', () => {
  it('only counts working days from startDate', () => {
    const emp = makeEmployee({ startDate: '2026-11-10' });
    // Working days from 10 Nov in half=1: 10,11,12,13 = 4 days
    const result = calcPay(emp, 2026, 11, 1, [], [], settings, noOverrides);
    expect(result.workingDaysInPeriod).toBe(4);
    expect(result.earned).toBe(4 * 12_000);
  });
});

describe('daily wage — Saturday override', () => {
  it('counts Saturday as a worked day if override exists', () => {
    const overrides: WorkCalendarOverride[] = [
      { date: '2026-11-07', type: 'working_day', employeeIds: [] },
    ];
    const attendance: AttendanceDay[] = [
      { date: '2026-11-07', status: 'present' },
    ];
    const result = calcPay(makeEmployee(), 2026, 11, 1, attendance, [], settings, overrides);
    // 10 normal + 1 Saturday = 11 working days, all present
    expect(result.daysWorked).toBe(11);
  });
});

describe('monthly salary — basic', () => {
  it('earns exactly half of monthly rate when no absences', () => {
    const emp = makeEmployee({ payType: 'monthly_salary', rate: 280_000, deductAbsences: false });
    const result = calcPay(emp, 2026, 11, 1, [], [], settings, noOverrides);
    expect(result.earned).toBe(140_000); // 280,000 / 2
  });
});

describe('monthly salary — deduct absences ON', () => {
  it('deducts absence from earned', () => {
    const emp = makeEmployee({ payType: 'monthly_salary', rate: 280_000, deductAbsences: true });
    // November 2026 total working days = 21
    // 1 absent day deduction = Math.round(280,000 / 21 × 1) = 13,333
    const attendance: AttendanceDay[] = [
      { date: '2026-11-02', status: 'absent' },
    ];
    const result = calcPay(emp, 2026, 11, 1, attendance, [], settings, noOverrides);
    expect(result.absenceDeduction).toBe(13_333);
    expect(result.earned).toBe(140_000 - 13_333);
  });

  it('deducts half day as 0.5', () => {
    const emp = makeEmployee({ payType: 'monthly_salary', rate: 280_000, deductAbsences: true });
    const attendance: AttendanceDay[] = [
      { date: '2026-11-02', status: 'half_day' },
    ];
    const result = calcPay(emp, 2026, 11, 1, attendance, [], settings, noOverrides);
    // deduction = Math.round(280,000 / 21 × 0.5) = Math.round(6,666.67) = 6,667
    expect(result.absenceDeduction).toBe(6_667);
  });

  it('no deduction when deductAbsences=false', () => {
    const emp = makeEmployee({ payType: 'monthly_salary', rate: 280_000, deductAbsences: false });
    const attendance: AttendanceDay[] = [
      { date: '2026-11-02', status: 'absent' },
      { date: '2026-11-03', status: 'absent' },
    ];
    const result = calcPay(emp, 2026, 11, 1, attendance, [], settings, noOverrides);
    expect(result.absenceDeduction).toBe(0);
    expect(result.earned).toBe(140_000);
  });
});

describe('bonus applied in full', () => {
  it('adds bonus to toPay', () => {
    const adj: AdjustmentInput = {
      id: 'adj1', type: 'bonus', amount: 50_000,
      date: '2026-11-01', installments: 1, remainingAmount: 50_000,
    };
    const result = calcPay(makeEmployee(), 2026, 11, 1, [], [adj], settings, noOverrides);
    expect(result.bonuses).toBe(50_000);
    expect(result.toPay).toBe(10 * 12_000 + 50_000);
  });
});

describe('fine — single installment', () => {
  it('deducts fine from toPay', () => {
    const adj: AdjustmentInput = {
      id: 'adj1', type: 'fine', amount: 20_000,
      date: '2026-11-01', installments: 1, remainingAmount: 20_000,
    };
    const result = calcPay(makeEmployee(), 2026, 11, 1, [], [adj], settings, noOverrides);
    expect(result.fines).toBe(20_000);
    expect(result.toPay).toBe(10 * 12_000 - 20_000);
  });
});

describe('fine — installments', () => {
  it('deducts 1/N per payday', () => {
    // 3 installments of a 30,000 fine = 10,000 per payday
    const adj: AdjustmentInput = {
      id: 'adj1', type: 'fine', amount: 30_000,
      date: '2026-11-01', installments: 3, remainingAmount: 30_000,
    };
    const result = calcPay(makeEmployee(), 2026, 11, 1, [], [adj], settings, noOverrides);
    expect(result.fines).toBe(10_000);
  });
});

describe('carry-over when deduction exceeds pay', () => {
  it('carries over amount that would make toPay negative', () => {
    const emp = makeEmployee({ rate: 5_000 }); // only 50,000 for the period
    const adj: AdjustmentInput = {
      id: 'adj1', type: 'advance', amount: 80_000,
      date: '2026-11-01', installments: 1, remainingAmount: 80_000,
    };
    const result = calcPay(emp, 2026, 11, 1, [], [adj], settings, noOverrides);
    expect(result.toPay).toBe(0);
    expect(result.carryOver).toBe(30_000); // 80,000 - 50,000
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});

describe('applySplit', () => {
  const emp = makeEmployee({ splitMode: 'percent', cashPercent: 50, bankPercent: 50 });

  it('50/50 split on even amount', () => {
    const { cash, bank } = applySplit(100_000, emp);
    expect(cash).toBe(50_000);
    expect(bank).toBe(50_000);
  });

  it('50/50 split on odd amount — cash takes the remainder', () => {
    const { cash, bank } = applySplit(100_001, emp);
    expect(bank).toBe(50_001); // round(100001 × 50 / 100)
    expect(cash).toBe(100_001 - 50_001);
  });

  it('fixed bank mode — bank capped at toPay', () => {
    const fixedEmp = makeEmployee({ splitMode: 'fixed_bank', fixedBankAmount: 150_000 });
    const { cash, bank } = applySplit(100_000, fixedEmp);
    expect(bank).toBe(100_000); // capped
    expect(cash).toBe(0);
  });

  it('fixed bank mode — normal case', () => {
    const fixedEmp = makeEmployee({ splitMode: 'fixed_bank', fixedBankAmount: 150_000 });
    const { cash, bank } = applySplit(280_000, fixedEmp);
    expect(bank).toBe(150_000);
    expect(cash).toBe(130_000);
  });

  it('toPay=0 returns 0,0', () => {
    const { cash, bank } = applySplit(0, emp);
    expect(cash).toBe(0);
    expect(bank).toBe(0);
  });
});
