import {
  Body, Controller, Delete, Get, Logger, Param, Patch, Post,
  Query, Res, UploadedFile, UseGuards, UseInterceptors, Req, BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import type { Response, Request } from 'express';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles, Role } from '../../common/decorators/roles.decorator';
import { HrService } from '../services/hr.service';

import { CreateHrEmployeeDto } from '../dto/create-hr-employee.dto';
import { BulkAttendanceDto, AttendanceEntryDto } from '../dto/create-attendance.dto';
import { CreateAdjustmentDto } from '../dto/create-adjustment.dto';
import { MarkPaidDto } from '../dto/mark-paid.dto';
import { CreateCalendarOverrideDto } from '../dto/create-calendar-override.dto';
import { HrDocumentType } from '../schemas/hr-document.schema';

const docStorage = diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = join(process.cwd(), 'uploads', 'hr-docs');
    if (!existsSync(uploadPath)) mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `hr-${unique}${extname(file.originalname)}`);
  },
});

@Controller('hr')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class HrController {
  private readonly logger = new Logger(HrController.name);

  constructor(private readonly hr: HrService) {}

  // ─── Dashboard ─────────────────────────────────────────────────────────────

  @Get('dashboard')
  getDashboard() { return this.hr.getDashboard(); }

  // ─── Employees ─────────────────────────────────────────────────────────────

  @Get('employees')
  findAll(@Query('includeFormer') includeFormer?: string) {
    return this.hr.findAllEmployees(includeFormer === 'true');
  }

  @Post('employees')
  createEmployee(@Body() dto: CreateHrEmployeeDto, @Req() req: any) {
    return this.hr.createEmployee(dto, req.user?.userId);
  }

  @Get('employees/:id')
  findOne(@Param('id') id: string) { return this.hr.findEmployeeById(id); }

  @Patch('employees/:id')
  update(@Param('id') id: string, @Body() dto: Partial<CreateHrEmployeeDto>) {
    return this.hr.updateEmployee(id, dto);
  }

  @Patch('employees/:id/status')
  setFormer(@Param('id') id: string, @Body() body: { endDate: string }) {
    return this.hr.setFormer(id, body.endDate);
  }

  // ─── Employee Documents ─────────────────────────────────────────────────────

  @Post('employees/:id/documents')
  @UseInterceptors(FileInterceptor('file', {
    storage: docStorage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
      if (allowed.includes(file.mimetype)) return cb(null, true);
      cb(new BadRequestException('Only PDF, JPG or PNG files are allowed'), false);
    },
  }))
  uploadDocument(
    @Param('id') employeeId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('type') type: HrDocumentType,
    @Body('validUntil') validUntil: string,
    @Req() req: any,
  ) {
    if (!file) throw new BadRequestException('No file received');
    if (!Object.values(HrDocumentType).includes(type)) throw new BadRequestException('Unknown document type');
    return this.hr.createDocument(employeeId, file, type, validUntil || undefined, req.user?.userId);
  }

  @Get('employees/:id/documents')
  getDocuments(@Param('id') id: string) { return this.hr.getDocuments(id); }

  @Get('documents/:docId/file')
  async streamFile(@Param('docId') docId: string, @Res() res: Response) {
    const { stream, doc } = await this.hr.streamDocument(docId);
    res.setHeader('Content-Type', doc.mimeType);
    const ascii = doc.filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(doc.filename)}`);
    stream.pipe(res);
  }

  @Delete('documents/:docId')
  deleteDocument(@Param('docId') docId: string) { return this.hr.deleteDocument(docId); }

  // ─── Calendar ───────────────────────────────────────────────────────────────

  @Get('calendar/:year/:month')
  getCalendar(@Param('year') year: string, @Param('month') month: string) {
    return this.hr.getCalendar(Number(year), Number(month));
  }

  @Post('calendar/overrides')
  createOverride(@Body() dto: CreateCalendarOverrideDto) { return this.hr.createCalendarOverride(dto); }

  @Delete('calendar/overrides/:id')
  deleteOverride(@Param('id') id: string) { return this.hr.deleteCalendarOverride(id); }

  // ─── Attendance ─────────────────────────────────────────────────────────────

  @Get('attendance/:year/:month')
  getAttendance(@Param('year') year: string, @Param('month') month: string) {
    return this.hr.getAttendanceMonth(Number(year), Number(month));
  }

  @Post('attendance/bulk')
  bulkAttendance(@Body() dto: BulkAttendanceDto) { return this.hr.bulkUpsertAttendance(dto); }

  @Patch('attendance/:employeeId/:date')
  updateAttendance(
    @Param('employeeId') employeeId: string,
    @Param('date') date: string,
    @Body() body: Partial<AttendanceEntryDto>,
  ) {
    return this.hr.updateAttendanceRecord(employeeId, date, body as any);
  }

  // ─── Adjustments ────────────────────────────────────────────────────────────

  @Get('adjustments')
  getAdjustments(@Query('employeeId') employeeId?: string) { return this.hr.getAdjustments(employeeId); }

  @Post('adjustments')
  createAdjustment(@Body() dto: CreateAdjustmentDto, @Req() req: any) {
    return this.hr.createAdjustment(dto, req.user?.userId);
  }

  @Delete('adjustments/:id')
  deleteAdjustment(@Param('id') id: string) { return this.hr.deleteAdjustment(id); }

  // ─── Payroll ────────────────────────────────────────────────────────────────

  @Get('payroll/draft/:year/:month/:half')
  getPayrollDraft(
    @Param('year') year: string,
    @Param('month') month: string,
    @Param('half') half: string,
  ) {
    return this.hr.getPayrollDraft(Number(year), Number(month), Number(half) as 1 | 2);
  }

  @Post('payroll/mark-paid')
  markPaid(@Body() dto: MarkPaidDto, @Req() req: any) {
    return this.hr.markPaid(dto, req.user?.userId);
  }

  @Get('payroll/runs')
  getRuns() { return this.hr.getPayrollRuns(); }

  @Get('payroll/runs/:runId')
  getRun(@Param('runId') runId: string) { return this.hr.getPayrollRun(runId); }

  // ─── Taxes ──────────────────────────────────────────────────────────────────

  @Get('taxes/:year/:month')
  getTaxBreakdown(@Param('year') year: string, @Param('month') month: string) {
    return this.hr.getTaxBreakdown(Number(year), Number(month));
  }

  @Get('taxes/rates')
  getTaxRates() { return this.hr.getTaxRates(); }

  @Patch('taxes/rates')
  updateTaxRates(@Body() body: any) { return this.hr.updateTaxRates(body); }

  // ─── Reports ────────────────────────────────────────────────────────────────

  @Get('reports/payroll-summary')
  getPayrollSummary(@Query('year') year: string, @Query('month') month: string) {
    return this.hr.getPayrollSummaryData(Number(year), Number(month));
  }

  @Get('reports/preview')
  getReportPreview(@Query('key') key: string, @Query('year') year: string, @Query('month') month: string) {
    return this.hr.getReportPreview(key, Number(year), Number(month));
  }

  @Get('reports/download')
  async downloadReport(
    @Query('key') key: string,
    @Query('format') format: string,
    @Query('year') year: string,
    @Query('month') month: string,
    @Res() res: Response,
  ) {
    try {
      const buffer = await this.hr.generateReport(key, format, Number(year), Number(month));
      const isCsv = format === 'csv';
      const ext = isCsv ? 'csv' : 'xlsx';
      const mime = isCsv
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      res.set({
        'Content-Type': mime,
        'Content-Disposition': `attachment; filename="${key}-${year}-${month}.${ext}"`,
        'Content-Length': buffer.length,
      });
      res.send(buffer);
    } catch (e: any) {
      this.logger.error(`Report error [${key}]: ${e?.message ?? e}`, e?.stack);
      res.status(e?.status ?? 500).json({ message: e?.message ?? 'Report generation failed' });
    }
  }

  // ─── Settings ───────────────────────────────────────────────────────────────

  @Get('settings')
  getSettings() { return this.hr.getSettings(); }

  @Patch('settings')
  updateSettings(@Body() body: any) { return this.hr.updateSettings(body); }
}
