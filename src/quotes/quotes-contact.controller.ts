import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { InquiriesService } from '../inquiries/inquiries.service';

/**
 * Public endpoint: POST /quotes/contact
 * Receives website "Get Free Quote" submissions.
 * No JWT guard — this is called by the public-facing website.
 */
@Controller('quotes')
export class QuotesContactController {
  constructor(private readonly inquiriesService: InquiriesService) {}

  @Post('contact')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FilesInterceptor('mockups', 5))
  async contact(
    @Body() body: Record<string, any>,
    @UploadedFiles() files: Express.Multer.File[] = [],
  ) {
    const fileNames = (files ?? []).map((f) => f.originalname);

    await this.inquiriesService.processWebsiteInquiry(
      {
        companyName: body.companyName ?? '',
        contactName: body.contactName ?? '',
        email: body.email ?? '',
        phone: body.phone,
        productType: body.productType,
        quantity: body.quantity ? Number(body.quantity) : undefined,
        message: body.message,
        files: fileNames,
      },
      fileNames,
    );

    return { success: true, message: 'Your inquiry has been received. We will contact you shortly.' };
  }
}
