import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { HrEmployee, HrEmployeeSchema } from './schemas/hr-employee.schema';
import { HrDocument, HrDocumentSchema } from './schemas/hr-document.schema';
import { WorkCalendarOverride, WorkCalendarOverrideSchema } from './schemas/work-calendar-override.schema';
import { AttendanceRecord, AttendanceRecordSchema } from './schemas/attendance-record.schema';
import { HrAdjustment, HrAdjustmentSchema } from './schemas/hr-adjustment.schema';
import { PayrollRun, PayrollRunSchema } from './schemas/payroll-run.schema';
import { PayrollLine, PayrollLineSchema } from './schemas/payroll-line.schema';
import { TaxRate, TaxRateSchema } from './schemas/tax-rate.schema';
import { HrSettings, HrSettingsSchema } from './schemas/hr-settings.schema';

import { HrService } from './services/hr.service';
import { HrController } from './controllers/hr.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: HrEmployee.name, schema: HrEmployeeSchema },
      { name: HrDocument.name, schema: HrDocumentSchema },
      { name: WorkCalendarOverride.name, schema: WorkCalendarOverrideSchema },
      { name: AttendanceRecord.name, schema: AttendanceRecordSchema },
      { name: HrAdjustment.name, schema: HrAdjustmentSchema },
      { name: PayrollRun.name, schema: PayrollRunSchema },
      { name: PayrollLine.name, schema: PayrollLineSchema },
      { name: TaxRate.name, schema: TaxRateSchema },
      { name: HrSettings.name, schema: HrSettingsSchema },
    ]),
  ],
  controllers: [HrController],
  providers: [HrService],
  exports: [HrService],
})
export class HrModule {}
