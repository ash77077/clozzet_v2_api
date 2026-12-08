import {
  daysInMonth,
  daysInHalf,
  isWorkingDay,
  countWorkingDays,
  countWorkingDaysInMonth,
  taxDeadline,
  HrSettingsData,
  WorkCalendarOverride,
} from './date.util';

const stdSettings: HrSettingsData = { defaultWorkDays: [1, 2, 3, 4, 5] };

describe('daysInMonth', () => {
  it('returns 30 days for November', () => {
    expect(daysInMonth(2026, 11).length).toBe(30);
  });
  it('first and last day correct for November 2026', () => {
    const days = daysInMonth(2026, 11);
    expect(days[0]).toBe('2026-11-01');
    expect(days[days.length - 1]).toBe('2026-11-30');
  });
  it('returns 29 days for Feb 2024 (leap year)', () => {
    expect(daysInMonth(2024, 2).length).toBe(29);
  });
});

describe('daysInHalf', () => {
  it('half=1 returns days 1-15', () => {
    const h = daysInHalf(2026, 11, 1);
    expect(h.length).toBe(15);
    expect(h[0]).toBe('2026-11-01');
    expect(h[14]).toBe('2026-11-15');
  });
  it('half=2 returns days 16-30 for November', () => {
    const h = daysInHalf(2026, 11, 2);
    expect(h.length).toBe(15);
    expect(h[0]).toBe('2026-11-16');
    expect(h[14]).toBe('2026-11-30');
  });
});

describe('isWorkingDay', () => {
  // 2026-11-02 is a Monday
  it('Monday is a working day', () => {
    expect(isWorkingDay('2026-11-02', stdSettings, [])).toBe(true);
  });
  // 2026-11-07 is a Saturday
  it('Saturday is not a working day by default', () => {
    expect(isWorkingDay('2026-11-07', stdSettings, [])).toBe(false);
  });
  it('Saturday becomes working day via team override', () => {
    const overrides: WorkCalendarOverride[] = [
      { date: '2026-11-07', type: 'working_day', employeeIds: [] },
    ];
    expect(isWorkingDay('2026-11-07', stdSettings, overrides)).toBe(true);
  });
  it('Monday becomes day off via team override', () => {
    const overrides: WorkCalendarOverride[] = [
      { date: '2026-11-02', type: 'day_off', employeeIds: [] },
    ];
    expect(isWorkingDay('2026-11-02', stdSettings, overrides)).toBe(false);
  });
  it('employee-specific override overrides team override', () => {
    const overrides: WorkCalendarOverride[] = [
      { date: '2026-11-07', type: 'working_day', employeeIds: [] }, // team: working
      { date: '2026-11-07', type: 'day_off', employeeIds: ['emp1'] }, // emp1: off
    ];
    expect(isWorkingDay('2026-11-07', stdSettings, overrides, 'emp1')).toBe(false);
    expect(isWorkingDay('2026-11-07', stdSettings, overrides, 'emp2')).toBe(true);
  });
});

describe('countWorkingDays', () => {
  // November 2026: Mon 2,3,4,5,6,9,10,11,12,13 for first half (1-15)
  // 1 Nov = Sun, 2-6 Mon-Fri (5), 7-8 Sat-Sun, 9-13 Mon-Fri (5), 14-15 Sat-Sun = 10 working days
  it('counts 10 working days in Nov 2026 half=1', () => {
    expect(countWorkingDays(2026, 11, 1, stdSettings, [])).toBe(10);
  });

  it('counts working days partial month (started 10 Nov)', () => {
    // 10,11,12,13 Mon-Thu = 4 working days in first half starting from Nov 10
    const count = countWorkingDays(2026, 11, 1, stdSettings, [], undefined, '2026-11-10');
    expect(count).toBe(4);
  });

  it('Saturday override adds a day', () => {
    const overrides: WorkCalendarOverride[] = [
      { date: '2026-11-07', type: 'working_day', employeeIds: [] },
    ];
    expect(countWorkingDays(2026, 11, 1, stdSettings, overrides)).toBe(11);
  });
});

describe('taxDeadline', () => {
  it('November deadline is 20 December', () => {
    expect(taxDeadline(2026, 11)).toBe('2026-12-20');
  });
  it('December deadline is 20 January next year', () => {
    expect(taxDeadline(2026, 12)).toBe('2027-01-20');
  });
});
