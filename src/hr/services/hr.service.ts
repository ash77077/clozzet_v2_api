import {
  Injectable, NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { Model, Connection, Types } from 'mongoose';
import * as fs from 'fs';
import * as path from 'path';

import { HrEmployee, HrEmployeeStatus } from '../schemas/hr-employee.schema';
import { HrDocument, HrDocumentType } from '../schemas/hr-document.schema';
import { WorkCalendarOverride } from '../schemas/work-calendar-override.schema';
import { AttendanceRecord } from '../schemas/attendance-record.schema';
import { HrAdjustment } from '../schemas/hr-adjustment.schema';
import { PayrollRun } from '../schemas/payroll-run.schema';
import { PayrollLine } from '../schemas/payroll-line.schema';
import { TaxRate } from '../schemas/tax-rate.schema';
import { HrSettings } from '../schemas/hr-settings.schema';

import { CreateHrEmployeeDto } from '../dto/create-hr-employee.dto';
import { BulkAttendanceDto } from '../dto/create-attendance.dto';
import { CreateAdjustmentDto } from '../dto/create-adjustment.dto';
import { MarkPaidDto } from '../dto/mark-paid.dto';
import { CreateCalendarOverrideDto } from '../dto/create-calendar-override.dto';

import { calcPay, EmployeePayInput, AttendanceDay, AdjustmentInput } from '../calc/pay.calc';
import { grossUp, DEFAULT_TAX_RATES } from '../calc/tax.calc';
import {
  daysInMonth, daysInHalf, isWorkingDay,
  HrSettingsData, WorkCalendarOverride as CalcOverride,
} from '../calc/date.util';

const DOCUMENT_EXPIRY_WARNING_DAYS = 14;
const CONTRACT_REQUIRED_DOC_TYPES = [HrDocumentType.CONTRACT, HrDocumentType.PASSPORT, HrDocumentType.TIN];

@Injectable()
export class HrService {
  constructor(
    @InjectModel(HrEmployee.name) private empModel: Model<HrEmployee>,
    @InjectModel(HrDocument.name) private docModel: Model<HrDocument>,
    @InjectModel(WorkCalendarOverride.name) private calendarModel: Model<WorkCalendarOverride>,
    @InjectModel(AttendanceRecord.name) private attendanceModel: Model<AttendanceRecord>,
    @InjectModel(HrAdjustment.name) private adjustmentModel: Model<HrAdjustment>,
    @InjectModel(PayrollRun.name) private runModel: Model<PayrollRun>,
    @InjectModel(PayrollLine.name) private lineModel: Model<PayrollLine>,
    @InjectModel(TaxRate.name) private taxRateModel: Model<TaxRate>,
    @InjectModel(HrSettings.name) private settingsModel: Model<HrSettings>,
    @InjectConnection() private connection: Connection,
  ) {}

  // ─── Settings ─────────────────────────────────────────────────────────────

  async getSettings(): Promise<HrSettings> {
    let s = await this.settingsModel.findOne().exec();
    if (!s) s = await new this.settingsModel({ defaultWorkDays: [1,2,3,4,5] }).save();
    return s;
  }

  async updateSettings(update: Partial<{ defaultWorkDays: number[] }>): Promise<HrSettings> {
    const s = await this.getSettings();
    Object.assign(s, update);
    return s.save();
  }

  private async getCalcSettings(): Promise<HrSettingsData> {
    const s = await this.getSettings();
    return { defaultWorkDays: s.defaultWorkDays };
  }

  private async getCalcOverrides(year: number, month: number): Promise<CalcOverride[]> {
    const days = daysInMonth(year, month);
    const recs = await this.calendarModel.find({ date: { $in: days } }).exec();
    return recs.map(r => ({
      date: r.date,
      type: r.type,
      employeeIds: r.employeeIds.map(id => id.toString()),
    }));
  }

  // ─── Employees ────────────────────────────────────────────────────────────

  async createEmployee(dto: CreateHrEmployeeDto, userId?: string): Promise<HrEmployee> {
    return new this.empModel({ ...dto, status: HrEmployeeStatus.ACTIVE }).save();
  }

  async findAllEmployees(includeFormer = false): Promise<any[]> {
    const filter = includeFormer ? {} : { status: HrEmployeeStatus.ACTIVE };
    const employees = await this.empModel.find(filter).sort({ lastName: 1, firstName: 1 }).exec();

    const now = new Date();
    const thisMonth = now.getMonth() + 1;
    const thisYear = now.getFullYear();

    return Promise.all(employees.map(async emp => {
      const docStatus = await this.getDocumentStatus((emp._id as Types.ObjectId).toString(), now);
      const absences = await this.getAbsencesThisMonth((emp._id as Types.ObjectId).toString(), thisYear, thisMonth);
      const lastPayment = await this.getLastPayment((emp._id as Types.ObjectId).toString());
      return {
        ...emp.toObject(),
        passportNumber: this.mask(emp.passportNumber, 2),
        tin: this.mask(emp.tin, 2),
        bankAccount: this.mask(emp.bankAccount, 4),
        docStatus,
        absencesThisMonth: absences,
        lastPayment,
      };
    }));
  }

  async findEmployeeById(id: string): Promise<any> {
    const emp = await this.empModel.findById(id).exec();
    if (!emp) throw new NotFoundException('Employee not found');
    return {
      ...emp.toObject(),
      passportNumber: this.mask(emp.passportNumber, 2),
      tin: this.mask(emp.tin, 2),
      bankAccount: this.mask(emp.bankAccount, 4),
    };
  }

  async findEmployeeByIdFull(id: string): Promise<HrEmployee> {
    const emp = await this.empModel.findById(id).exec();
    if (!emp) throw new NotFoundException('Employee not found');
    return emp;
  }

  async updateEmployee(id: string, dto: Partial<CreateHrEmployeeDto>): Promise<HrEmployee> {
    const emp = await this.empModel.findByIdAndUpdate(id, dto, { new: true }).exec();
    if (!emp) throw new NotFoundException('Employee not found');
    return emp;
  }

  async setFormer(id: string, endDate: string): Promise<HrEmployee> {
    const emp = await this.empModel.findByIdAndUpdate(
      id,
      { status: HrEmployeeStatus.FORMER, endDate },
      { new: true },
    ).exec();
    if (!emp) throw new NotFoundException('Employee not found');
    return emp;
  }

  // ─── Documents ────────────────────────────────────────────────────────────

  async createDocument(
    employeeId: string,
    file: Express.Multer.File,
    type: HrDocumentType,
    validUntil?: string,
    userId?: string,
  ): Promise<HrDocument> {
    await this.findEmployeeByIdFull(employeeId); // throws if not found
    return new this.docModel({
      employee: new Types.ObjectId(employeeId),
      type,
      filename: file.originalname,
      storagePath: file.path,
      mimeType: file.mimetype,
      validUntil,
      uploadedBy: userId ? new Types.ObjectId(userId) : undefined,
    }).save();
  }

  async getDocuments(employeeId: string): Promise<HrDocument[]> {
    return this.docModel.find({ employee: new Types.ObjectId(employeeId) }).sort({ createdAt: -1 }).exec();
  }

  async streamDocument(docId: string): Promise<{ stream: fs.ReadStream; doc: HrDocument }> {
    const doc = await this.docModel.findById(docId).exec();
    if (!doc) throw new NotFoundException('Document not found');
    if (!fs.existsSync(doc.storagePath)) throw new NotFoundException('File not found on disk');
    return { stream: fs.createReadStream(doc.storagePath), doc };
  }

  async deleteDocument(docId: string): Promise<void> {
    const doc = await this.docModel.findByIdAndDelete(docId).exec();
    if (doc?.storagePath && fs.existsSync(doc.storagePath)) {
      fs.unlinkSync(doc.storagePath);
    }
  }

  // ─── Calendar ─────────────────────────────────────────────────────────────

  async getCalendar(year: number, month: number): Promise<{ days: string[]; overrides: WorkCalendarOverride[]; settings: HrSettings }> {
    const days = daysInMonth(year, month);
    const overrides = await this.calendarModel.find({ date: { $in: days } }).exec();
    const settings = await this.getSettings();
    return { days, overrides, settings };
  }

  async createCalendarOverride(dto: CreateCalendarOverrideDto): Promise<WorkCalendarOverride> {
    const existing = await this.calendarModel.findOne({ date: dto.date }).exec();
    if (existing) {
      Object.assign(existing, {
        type: dto.type,
        employeeIds: dto.employeeIds?.map(id => new Types.ObjectId(id)) ?? [],
        note: dto.note,
      });
      return existing.save();
    }
    return new this.calendarModel({
      ...dto,
      employeeIds: dto.employeeIds?.map(id => new Types.ObjectId(id)) ?? [],
    }).save();
  }

  async deleteCalendarOverride(id: string): Promise<void> {
    await this.calendarModel.findByIdAndDelete(id).exec();
  }

  // ─── Attendance ───────────────────────────────────────────────────────────

  async getAttendanceMonth(year: number, month: number): Promise<{ employees: HrEmployee[]; records: AttendanceRecord[]; lockedDates: string[] }> {
    const employees = await this.empModel.find({ status: HrEmployeeStatus.ACTIVE }).sort({ lastName: 1 }).exec();
    const days = daysInMonth(year, month);
    const records = await this.attendanceModel.find({
      date: { $in: days },
      employee: { $in: employees.map(e => e._id) },
    }).exec();

    // Find locked dates (belong to paid runs)
    const lockedDates = await this.getLockedDates(year, month);
    return { employees, records, lockedDates };
  }

  async bulkUpsertAttendance(dto: BulkAttendanceDto): Promise<void> {
    for (const rec of dto.records) {
      const { date } = rec;
      // Check if date is in a locked period
      const locked = await this.isDateLocked(date);
      if (locked) {
        throw new BadRequestException(
          `Cannot edit attendance for ${date} — this period is locked (already paid). Add a manual adjustment on the next payday instead.`
        );
      }
      await this.attendanceModel.findOneAndUpdate(
        { employee: new Types.ObjectId(rec.employeeId), date: rec.date },
        { status: rec.status, inTime: rec.inTime, outTime: rec.outTime, note: rec.note },
        { upsert: true, new: true },
      ).exec();
    }
  }

  async updateAttendanceRecord(employeeId: string, date: string, update: Partial<AttendanceRecord>): Promise<AttendanceRecord> {
    const locked = await this.isDateLocked(date);
    if (locked) {
      throw new BadRequestException(
        `Cannot edit attendance for ${date} — this period is locked (already paid).`
      );
    }
    const rec = await this.attendanceModel.findOneAndUpdate(
      { employee: new Types.ObjectId(employeeId), date },
      update,
      { upsert: true, new: true },
    ).exec();
    return rec!;
  }

  // ─── Adjustments ──────────────────────────────────────────────────────────

  async getAdjustments(employeeId?: string): Promise<HrAdjustment[]> {
    const filter: any = {};
    if (employeeId) filter.employee = new Types.ObjectId(employeeId);
    return this.adjustmentModel.find(filter).populate('employee').sort({ date: -1 }).exec();
  }

  async createAdjustment(dto: CreateAdjustmentDto, userId?: string): Promise<HrAdjustment> {
    await this.findEmployeeByIdFull(dto.employeeId);
    return new this.adjustmentModel({
      employee: new Types.ObjectId(dto.employeeId),
      type: dto.type,
      amount: dto.amount,
      date: dto.date,
      installments: dto.installments ?? 1,
      remainingAmount: dto.amount,
      note: dto.note,
      addedBy: userId ? new Types.ObjectId(userId) : undefined,
    }).save();
  }

  async deleteAdjustment(id: string): Promise<void> {
    await this.adjustmentModel.findByIdAndDelete(id).exec();
  }

  // ─── Payroll Draft ────────────────────────────────────────────────────────

  async getPayrollDraft(year: number, month: number, half: 1 | 2): Promise<any> {
    // Check if already paid
    const existingRun = await this.runModel.findOne({ year, month, half }).exec();
    if (existingRun) {
      const lines = await this.lineModel.find({ run: existingRun._id }).populate('employee').exec();
      return { locked: true, run: existingRun, lines };
    }

    const employees = await this.empModel.find({ status: HrEmployeeStatus.ACTIVE }).exec();
    const settings = await this.getCalcSettings();
    const overrides = await this.getCalcOverrides(year, month);
    const halfDays = daysInHalf(year, month, half);

    const lines = await Promise.all(employees.map(async emp => {
      const empId = (emp._id as Types.ObjectId).toString();

      // Get attendance for this half period
      const attendanceRecs = await this.attendanceModel.find({
        employee: emp._id,
        date: { $in: halfDays },
      }).exec();
      const attendanceDays: AttendanceDay[] = attendanceRecs.map(r => ({ date: r.date, status: r.status }));

      // Get active adjustments for this employee
      const adjRecs = await this.adjustmentModel.find({
        employee: emp._id,
        remainingAmount: { $gt: 0 },
      }).exec();
      const adjustments: AdjustmentInput[] = adjRecs.map(a => ({
        id: (a._id as Types.ObjectId).toString(),
        type: a.type,
        amount: a.amount,
        date: a.date,
        installments: a.installments,
        remainingAmount: a.remainingAmount,
      }));

      const payInput: EmployeePayInput = {
        id: empId,
        payType: emp.payType,
        rate: emp.rate,
        deductAbsences: emp.deductAbsences,
        splitMode: emp.splitMode,
        cashPercent: emp.cashPercent,
        bankPercent: emp.bankPercent,
        fixedBankAmount: emp.fixedBankAmount,
        startDate: emp.startDate,
        endDate: emp.endDate,
      };

      const result = calcPay(payInput, year, month, half, attendanceDays, adjustments, settings, overrides);
      return { employee: emp, ...result };
    }));

    const totalCash = lines.reduce((s, l) => s + l.cash, 0);
    const totalBank = lines.reduce((s, l) => s + l.bank, 0);
    const totalGross = lines.reduce((s, l) => s + l.toPay, 0);

    return { locked: false, year, month, half, lines, totalCash, totalBank, totalGross };
  }

  async markPaid(dto: MarkPaidDto, userId?: string): Promise<PayrollRun> {
    const { year, month, half } = dto;

    const existing = await this.runModel.findOne({ year, month, half }).exec();
    if (existing) throw new ConflictException('This period is already marked as paid');

    const draft = await this.getPayrollDraft(year, month, half);

    const session = await this.connection.startSession();
    session.startTransaction();

    try {
      const run = new this.runModel({
        year, month, half,
        paidAt: new Date(),
        paidBy: userId ? new Types.ObjectId(userId) : undefined,
        totalCash: draft.totalCash,
        totalBank: draft.totalBank,
        totalGross: draft.totalGross,
        locked: true,
      });
      await run.save({ session });

      for (const line of draft.lines) {
        await new this.lineModel({
          run: run._id,
          employee: line.employee._id,
          basis: line.basis,
          workingDaysInPeriod: line.workingDaysInPeriod,
          daysWorked: line.daysWorked,
          earned: line.earned,
          bonuses: line.bonuses,
          fines: line.fines,
          advances: line.advances,
          absenceDeduction: line.absenceDeduction,
          toPay: line.toPay,
          cash: line.cash,
          bank: line.bank,
          carryOver: line.carryOver,
          adjustmentsApplied: line.adjustmentsApplied.map((a: any) => new Types.ObjectId(a.id)),
          warnings: line.warnings,
        }).save({ session });

        // Reduce remaining amounts on applied adjustments
        for (const applied of line.adjustmentsApplied as { id: string; amountDeducted: number }[]) {
          await this.adjustmentModel.findByIdAndUpdate(
            applied.id,
            { $inc: { remainingAmount: -applied.amountDeducted } },
            { session },
          ).exec();
        }
      }

      await session.commitTransaction();
      return run;
    } catch (err) {
      await session.abortTransaction();
      throw err;
    } finally {
      session.endSession();
    }
  }

  async getPayrollRuns(): Promise<PayrollRun[]> {
    return this.runModel.find().sort({ year: -1, month: -1, half: -1 }).exec();
  }

  async getPayrollRun(runId: string): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
    const run = await this.runModel.findById(runId).exec();
    if (!run) throw new NotFoundException('Payroll run not found');
    const lines = await this.lineModel.find({ run: run._id }).populate('employee').exec();
    return { run, lines };
  }

  // ─── Taxes ────────────────────────────────────────────────────────────────

  async getTaxRates(): Promise<TaxRate> {
    let rates = await this.taxRateModel.findOne().sort({ effectiveFrom: -1 }).exec();
    if (!rates) {
      rates = await new this.taxRateModel({
        effectiveFrom: '2026-01-01',
        ...DEFAULT_TAX_RATES,
        stampDutyBands: DEFAULT_TAX_RATES.stampDutyBands.map(b => ({
          upTo: b.upTo === Infinity ? 9_999_999 : b.upTo,
          amount: b.amount,
        })),
      }).save();
    }
    return rates;
  }

  async updateTaxRates(update: Partial<TaxRate>): Promise<TaxRate> {
    const rates = await this.getTaxRates();
    Object.assign(rates, update);
    return rates.save();
  }

  async getTaxBreakdown(year: number, month: number): Promise<any[]> {
    const employees = await this.empModel.find({ status: HrEmployeeStatus.ACTIVE }).exec();
    const ratesDoc = await this.getTaxRates();
    const rates = {
      incomeTaxRate: ratesDoc.incomeTaxRate,
      pensionRate1: ratesDoc.pensionRate1,
      pensionThreshold1: ratesDoc.pensionThreshold1,
      pensionRate2: ratesDoc.pensionRate2,
      pensionFixedDeduction2: ratesDoc.pensionFixedDeduction2,
      pensionMax: ratesDoc.pensionMax,
      stampDutyBands: ratesDoc.stampDutyBands.map(b => ({ upTo: b.upTo, amount: b.amount })),
      healthInsuranceBands: ratesDoc.healthInsuranceBands.map(b => ({ upTo: b.upTo, amount: b.amount })),
    };

    return Promise.all(employees.map(async emp => {
      // Sum bank parts from both halves of the month
      let bankNet = 0;
      for (const half of [1, 2] as const) {
        const run = await this.runModel.findOne({ year, month, half }).exec();
        if (run) {
          const line = await this.lineModel.findOne({ run: run._id, employee: emp._id }).exec();
          if (line) bankNet += line.bank;
        } else {
          // Use draft for unpaid half
          const draft = await this.getPayrollDraft(year, month, half);
          const draftLine = draft.lines?.find((l: any) => l.employee._id.toString() === (emp._id as Types.ObjectId).toString());
          if (draftLine) bankNet += draftLine.bank;
        }
      }

      const breakdown = grossUp(bankNet, rates, emp.fundedPensionApplies);
      return {
        employee: { _id: emp._id, firstName: emp.firstName, lastName: emp.lastName, tin: this.mask(emp.tin, 2) },
        ...breakdown,
        isEstimate: !(await this.runModel.findOne({ year, month, half: 2 })),
      };
    }));
  }

  // ─── Dashboard ────────────────────────────────────────────────────────────

  async getDashboard(): Promise<any> {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const thisMonth = now.getMonth() + 1;
    const thisYear = now.getFullYear();
    const thisDay = now.getUTCDate();
    const currentHalf: 1 | 2 = thisDay <= 15 ? 1 : 2;

    const employees = await this.empModel.find({ status: HrEmployeeStatus.ACTIVE }).exec();
    const totalEmployees = employees.length;

    // Absent today
    const todayRecords = await this.attendanceModel.find({ date: today }).exec();
    const absentToday = todayRecords.filter(r => r.status === 'absent').length;

    // Absences this month per person
    const monthDays = daysInMonth(thisYear, thisMonth);
    const monthRecords = await this.attendanceModel.find({
      date: { $in: monthDays },
      status: { $in: ['absent', 'half_day'] },
    }).populate('employee').exec();

    const absencesByEmployee: Record<string, { name: string; count: number }> = {};
    for (const emp of employees) {
      absencesByEmployee[(emp._id as Types.ObjectId).toString()] = {
        name: `${emp.firstName} ${emp.lastName}`,
        count: 0,
      };
    }
    monthRecords.forEach(r => {
      const empId = r.employee.toString();
      if (absencesByEmployee[empId]) {
        absencesByEmployee[empId].count += r.status === 'absent' ? 1 : 0.5;
      }
    });

    // Next payday draft
    const draft = await this.getPayrollDraft(thisYear, thisMonth, currentHalf);

    // Documents to check
    const docs = await this.docModel.find().populate('employee').exec();
    const expiryWarnings: any[] = [];
    const warningDate = new Date(now);
    warningDate.setDate(warningDate.getDate() + DOCUMENT_EXPIRY_WARNING_DAYS);
    const warningStr = warningDate.toISOString().slice(0, 10);

    for (const emp of employees) {
      const empDocs = docs.filter(d => d.employee.toString() === (emp._id as Types.ObjectId).toString());
      const contract = empDocs.find(d => d.type === HrDocumentType.CONTRACT);
      if (!contract) {
        expiryWarnings.push({ employee: `${emp.firstName} ${emp.lastName}`, message: 'Contract not uploaded' });
      } else if (contract.validUntil && contract.validUntil <= warningStr) {
        expiryWarnings.push({ employee: `${emp.firstName} ${emp.lastName}`, message: `Contract expires ${contract.validUntil}` });
      }
      for (const type of [HrDocumentType.PASSPORT, HrDocumentType.TIN] as HrDocumentType[]) {
        if (!empDocs.find(d => d.type === type)) {
          expiryWarnings.push({ employee: `${emp.firstName} ${emp.lastName}`, message: `${type} not uploaded` });
        }
      }
    }

    // Recent payments
    const recentRuns = await this.runModel.find().sort({ paidAt: -1 }).limit(5).exec();

    return {
      totalEmployees,
      absentToday,
      absencesByEmployee: Object.values(absencesByEmployee),
      nextPayday: { half: currentHalf, ...draft },
      documentsToCheck: expiryWarnings,
      recentRuns,
    };
  }

  // ─── Reports ──────────────────────────────────────────────────────────────

  async getPayrollSummaryData(year: number, month: number): Promise<any[]> {
    const employees = await this.empModel.find({ status: HrEmployeeStatus.ACTIVE }).sort({ lastName: 1 }).exec();
    const rows: any[] = [];

    for (const emp of employees) {
      let paid15 = 0, paid30 = 0, cash = 0, bank = 0, absences = 0;

      for (const half of [1, 2] as const) {
        const run = await this.runModel.findOne({ year, month, half }).exec();
        if (run) {
          const line = await this.lineModel.findOne({ run: run._id, employee: emp._id }).exec();
          if (line) {
            if (half === 1) paid15 = line.toPay;
            else paid30 = line.toPay;
            cash += line.cash;
            bank += line.bank;
            absences += line.daysWorked; // will subtract below
          }
        }
      }

      rows.push({
        name: `${emp.firstName} ${emp.lastName}`,
        position: emp.position,
        department: emp.department,
        paid15, paid30,
        monthTotal: paid15 + paid30,
        cash, bank,
        absences,
      });
    }
    return rows;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private mask(value: string | undefined, showLast: number): string | undefined {
    if (!value) return undefined;
    if (value.length <= showLast) return value;
    return '•'.repeat(value.length - showLast) + value.slice(-showLast);
  }

  private async getDocumentStatus(employeeId: string, now: Date): Promise<string> {
    const docs = await this.docModel.find({ employee: new Types.ObjectId(employeeId) }).exec();
    const types = docs.map(d => d.type);
    const warningStr = new Date(now.getTime() + DOCUMENT_EXPIRY_WARNING_DAYS * 86400_000).toISOString().slice(0, 10);
    const todayStr = now.toISOString().slice(0, 10);

    if (!types.includes(HrDocumentType.TIN)) return 'TIN missing';
    if (!types.includes(HrDocumentType.PASSPORT)) return 'Passport missing';
    if (!types.includes(HrDocumentType.CONTRACT)) return 'Contract missing';

    const contract = docs.find(d => d.type === HrDocumentType.CONTRACT);
    if (contract?.validUntil && contract.validUntil <= warningStr) return 'Contract ends';

    return 'Complete';
  }

  private async getAbsencesThisMonth(employeeId: string, year: number, month: number): Promise<number> {
    const days = daysInMonth(year, month);
    const recs = await this.attendanceModel.find({
      employee: new Types.ObjectId(employeeId),
      date: { $in: days },
      status: { $in: ['absent', 'half_day'] },
    }).exec();
    return recs.reduce((s, r) => s + (r.status === 'absent' ? 1 : 0.5), 0);
  }

  private async getLastPayment(employeeId: string): Promise<number | null> {
    const runs = await this.runModel.find().sort({ year: -1, month: -1, half: -1 }).limit(5).exec();
    for (const run of runs) {
      const line = await this.lineModel.findOne({ run: run._id, employee: new Types.ObjectId(employeeId) }).exec();
      if (line) return line.toPay;
    }
    return null;
  }

  private async getLockedDates(year: number, month: number): Promise<string[]> {
    const runs = await this.runModel.find({ year, month }).exec();
    const locked: string[] = [];
    for (const run of runs) {
      const days = daysInHalf(year, month, run.half as 1 | 2);
      locked.push(...days);
    }
    return locked;
  }

  private async isDateLocked(date: string): Promise<boolean> {
    const [y, m, d] = date.split('-').map(Number);
    const half: 1 | 2 = d <= 15 ? 1 : 2;
    const run = await this.runModel.findOne({ year: y, month: m, half }).exec();
    return !!run;
  }
}
