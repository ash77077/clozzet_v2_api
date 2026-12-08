/**
 * HR seed script — run with:
 *   npx ts-node -r tsconfig-paths/register src/hr/hr-seed.script.ts
 *
 * Seeds: 6 employees, November 2026 attendance, adjustments, 1 paid run (1–15 Nov).
 */

import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import { HrEmployeeSchema, HrDepartment, HrPayType, HrSplitMode, HrEmployeeStatus } from './schemas/hr-employee.schema';
import { AttendanceRecordSchema } from './schemas/attendance-record.schema';
import { HrAdjustmentSchema } from './schemas/hr-adjustment.schema';
import { PayrollRunSchema } from './schemas/payroll-run.schema';
import { PayrollLineSchema } from './schemas/payroll-line.schema';
import { HrSettingsSchema } from './schemas/hr-settings.schema';

dotenv.config();

async function seed() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/clozzet';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const EmpModel = mongoose.model('HrEmployee', HrEmployeeSchema);
  const AttModel = mongoose.model('AttendanceRecord', AttendanceRecordSchema);
  const AdjModel = mongoose.model('HrAdjustment', HrAdjustmentSchema);
  const RunModel = mongoose.model('PayrollRun', PayrollRunSchema);
  const LineModel = mongoose.model('PayrollLine', PayrollLineSchema);
  const SettingsModel = mongoose.model('HrSettings', HrSettingsSchema);

  // Clear existing HR seed data
  await EmpModel.deleteMany({});
  await AttModel.deleteMany({});
  await AdjModel.deleteMany({});
  await RunModel.deleteMany({});
  await LineModel.deleteMany({});

  // Settings
  await SettingsModel.deleteMany({});
  await new SettingsModel({ defaultWorkDays: [1, 2, 3, 4, 5] }).save();

  // 6 employees matching Figma
  const employees = await EmpModel.insertMany([
    {
      firstName: 'Anahit', lastName: 'Petrosyan',
      phone: '+374771234567', department: HrDepartment.PRODUCTION,
      position: 'Seamstress', startDate: '2024-03-12',
      status: HrEmployeeStatus.ACTIVE, payType: HrPayType.DAILY_WAGE,
      rate: 12_000, deductAbsences: false,
      splitMode: HrSplitMode.PERCENT, cashPercent: 50, bankPercent: 50,
      bankAccount: 'AM00000000004417', tin: '12345621', fundedPensionApplies: true,
    },
    {
      firstName: 'Gayane', lastName: 'Hakobyan',
      phone: '+374771234568', department: HrDepartment.PRODUCTION,
      position: 'Seamstress', startDate: '2023-05-01',
      status: HrEmployeeStatus.ACTIVE, payType: HrPayType.DAILY_WAGE,
      rate: 12_000, deductAbsences: false,
      splitMode: HrSplitMode.PERCENT, cashPercent: 50, bankPercent: 50,
      bankAccount: 'AM00000000004418', tin: '23456732', fundedPensionApplies: true,
    },
    {
      firstName: 'Mariam', lastName: 'Grigoryan',
      phone: '+374771234569', department: HrDepartment.PRODUCTION,
      position: 'Seamstress', startDate: '2023-09-15',
      status: HrEmployeeStatus.ACTIVE, payType: HrPayType.DAILY_WAGE,
      rate: 11_000, deductAbsences: false,
      splitMode: HrSplitMode.PERCENT, cashPercent: 50, bankPercent: 50,
      bankAccount: 'AM00000000004419', fundedPensionApplies: true,
    },
    {
      firstName: 'Armen', lastName: 'Davtyan',
      phone: '+374771234570', department: HrDepartment.PRODUCTION,
      position: 'Cutter', startDate: '2022-01-10',
      status: HrEmployeeStatus.ACTIVE, payType: HrPayType.MONTHLY_SALARY,
      rate: 280_000, deductAbsences: false,
      splitMode: HrSplitMode.PERCENT, cashPercent: 50, bankPercent: 50,
      bankAccount: 'AM00000000004420', tin: '45678954', fundedPensionApplies: true,
    },
    {
      firstName: 'Nare', lastName: 'Avetisyan',
      phone: '+374771234571', department: HrDepartment.SALES,
      position: 'Sales manager', startDate: '2023-03-01',
      status: HrEmployeeStatus.ACTIVE, payType: HrPayType.MONTHLY_SALARY,
      rate: 300_000, deductAbsences: false,
      splitMode: HrSplitMode.PERCENT, cashPercent: 50, bankPercent: 50,
      bankAccount: 'AM00000000004421', tin: '56789065', fundedPensionApplies: true,
    },
    {
      firstName: 'Lusine', lastName: 'Karapetyan',
      phone: '+374771234572', department: HrDepartment.OFFICE,
      position: 'Office & accounting', startDate: '2021-06-01',
      status: HrEmployeeStatus.ACTIVE, payType: HrPayType.MONTHLY_SALARY,
      rate: 260_000, deductAbsences: false,
      splitMode: HrSplitMode.PERCENT, cashPercent: 50, bankPercent: 50,
      bankAccount: 'AM00000000004422', tin: '67890176', fundedPensionApplies: false,
    },
  ]);

  console.log('Created 6 employees');

  const [anahit, gayane, mariam, armen, nare, lusine] = employees;

  // November 2026 attendance — only mark exceptions (absent/half-day)
  const attendance = [
    // Anahit: 1 absent (Nov 4), 1 half day (Nov 10)  — based on Figma
    { employee: anahit._id, date: '2026-11-04', status: 'absent' },
    { employee: anahit._id, date: '2026-11-10', status: 'half_day' },
    // Mariam: 3 absences
    { employee: mariam._id, date: '2026-11-06', status: 'absent' },
    { employee: mariam._id, date: '2026-11-17', status: 'absent' },
    { employee: mariam._id, date: '2026-11-18', status: 'absent' },
    // Nare: 1 absence
    { employee: nare._id, date: '2026-11-11', status: 'absent' },
  ];
  await AttModel.insertMany(attendance);
  console.log('Created attendance records');

  // Adjustments
  const adjs = await AdjModel.insertMany([
    {
      employee: anahit._id, type: 'advance', amount: 20_000,
      date: '2026-11-01', installments: 1, remainingAmount: 0, // already applied in paid run
      note: 'Cash given in hand',
      addedBy: null,
    },
    {
      employee: nare._id, type: 'advance', amount: 10_000,
      date: '2026-11-10', installments: 1, remainingAmount: 10_000,
      note: 'Bank transfer',
    },
    {
      employee: mariam._id, type: 'fine', amount: 5_000,
      date: '2026-11-16', installments: 1, remainingAmount: 5_000,
      note: 'Amstersham deal',
    },
    {
      employee: armen._id, type: 'bonus', amount: 10_000,
      date: '2026-11-01', installments: 1, remainingAmount: 0, // already applied
      note: 'Rush order',
    },
    {
      employee: lusine._id, type: 'fine', amount: 5_000,
      date: '2026-11-16', installments: 3, remainingAmount: 5_000,
      note: 'Late 3 times',
    },
  ]);
  console.log('Created adjustments');

  // Paid run for 1-15 Nov (half=1) based on Figma numbers
  const run = await new RunModel({
    year: 2026, month: 11, half: 1,
    paidAt: new Date('2026-11-15'),
    totalCash: 405_500, totalBank: 405_500, totalGross: 811_000,
    locked: true,
  }).save();

  await LineModel.insertMany([
    { run: run._id, employee: anahit._id, basis: '12,000 AMD/day', workingDaysInPeriod: 10, daysWorked: 8.5, earned: 102_000, bonuses: 0, fines: 0, advances: 20_000, absenceDeduction: 0, toPay: 82_000, cash: 41_000, bank: 41_000, carryOver: 0, adjustmentsApplied: [adjs[0]._id], warnings: [] },
    { run: run._id, employee: gayane._id, basis: '12,000 AMD/day', workingDaysInPeriod: 10, daysWorked: 10, earned: 120_000, bonuses: 0, fines: 0, advances: 0, absenceDeduction: 0, toPay: 120_000, cash: 60_000, bank: 60_000, carryOver: 0, adjustmentsApplied: [], warnings: [] },
    { run: run._id, employee: mariam._id, basis: '11,000 AMD/day', workingDaysInPeriod: 10, daysWorked: 9, earned: 99_000, bonuses: 0, fines: 0, advances: 0, absenceDeduction: 0, toPay: 99_000, cash: 49_500, bank: 49_500, carryOver: 0, adjustmentsApplied: [], warnings: [] },
    { run: run._id, employee: armen._id, basis: '280,000 AMD/month', workingDaysInPeriod: 10, daysWorked: 10, earned: 140_000, bonuses: 10_000, fines: 0, advances: 0, absenceDeduction: 0, toPay: 150_000, cash: 75_000, bank: 75_000, carryOver: 0, adjustmentsApplied: [adjs[3]._id], warnings: [] },
    { run: run._id, employee: nare._id, basis: '300,000 AMD/month', workingDaysInPeriod: 10, daysWorked: 10, earned: 150_000, bonuses: 0, fines: 0, advances: 0, absenceDeduction: 0, toPay: 150_000, cash: 75_000, bank: 75_000, carryOver: 0, adjustmentsApplied: [], warnings: [] },
    { run: run._id, employee: lusine._id, basis: '260,000 AMD/month', workingDaysInPeriod: 10, daysWorked: 10, earned: 130_000, bonuses: 0, fines: 0, advances: 0, absenceDeduction: 0, toPay: 130_000, cash: 65_000, bank: 65_000, carryOver: 0, adjustmentsApplied: [], warnings: [] },
  ]);

  console.log('Created paid run for 1-15 Nov 2026');
  console.log('Seed complete ✓');
  await mongoose.disconnect();
}

seed().catch(err => { console.error(err); process.exit(1); });
