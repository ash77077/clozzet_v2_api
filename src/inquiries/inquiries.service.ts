import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Inquiry, InquiryDocument, InquiryStatus } from './schemas/inquiry.schema';
import { Customer } from '../customers/schemas/customer.schema';
import { Deal } from '../deals/schemas/deal.schema';
import { User } from '../users/schemas/user.schema';
import { PipelineStage } from '../pipeline-stages/schemas/pipeline-stage.schema';
import { GlobalSettings } from '../global-settings/schemas/global-settings.schema';
import { Notification } from '../notifications/schemas/notification.schema';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { DealNextStepType, DealSource } from '../deals/schemas/deal.schema';

function normalizeCompany(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface SubmitInquiryDto {
  companyName: string;
  contactName: string;
  email: string;
  phone?: string;
  productType?: string;
  quantity?: number;
  message?: string;
  files?: string[];
}

export interface InquiryResult {
  inquiry: InquiryDocument;
  customer: any;
  deal: any;
  isNewCustomer: boolean;
}

@Injectable()
export class InquiriesService {
  private readonly logger = new Logger(InquiriesService.name);

  constructor(
    @InjectModel(Inquiry.name) private readonly inquiryModel: Model<InquiryDocument>,
    @InjectModel(Customer.name) private readonly customerModel: Model<Customer>,
    @InjectModel(Deal.name) private readonly dealModel: Model<Deal>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(PipelineStage.name) private readonly stageModel: Model<PipelineStage>,
    @InjectModel(GlobalSettings.name) private readonly settingsModel: Model<GlobalSettings>,
    @InjectModel(Notification.name) private readonly notificationModel: Model<Notification>,
    private readonly notificationsGateway: NotificationsGateway,
  ) {}

  async findAll(): Promise<InquiryDocument[]> {
    return this.inquiryModel
      .find()
      .sort({ createdAt: -1 })
      .exec();
  }

  async findById(id: string): Promise<InquiryDocument | null> {
    return this.inquiryModel.findById(id).exec();
  }

  async markSpam(id: string): Promise<InquiryDocument | null> {
    return this.inquiryModel.findByIdAndUpdate(
      id,
      { status: InquiryStatus.SPAM },
      { new: true },
    ).exec();
  }

  /**
   * Process a website inquiry: save → find/create customer → create deal → notify admins.
   * Called from POST /quotes/contact.
   */
  async processWebsiteInquiry(
    dto: SubmitInquiryDto,
    files: string[] = [],
  ): Promise<InquiryResult> {
    // 1. Save the inquiry
    const inquiry = await this.inquiryModel.create({
      companyName: dto.companyName,
      contactName: dto.contactName,
      email: dto.email,
      phone: dto.phone,
      productType: dto.productType,
      quantity: dto.quantity ? Number(dto.quantity) : undefined,
      message: dto.message,
      files,
      source: 'website',
      status: InquiryStatus.NEW,
    });

    // 2. Find or create customer
    const { customer, isNewCustomer } = await this.findOrCreateCustomer(dto);

    // 3. Resolve pipeline stage (new_lead)
    const stage = await this.stageModel.findOne({ key: 'new_lead' }).exec();
    if (!stage) {
      this.logger.error('Pipeline stage "new_lead" not found — inquiry saved but no deal created');
      return { inquiry, customer, deal: null, isNewCustomer };
    }

    // 4. Resolve default sales owner
    const ownerId = await this.resolveDefaultOwner();
    if (!ownerId) {
      this.logger.error('No default sales user configured — inquiry saved but no deal created');
      return { inquiry, customer, deal: null, isNewCustomer };
    }

    // 5. Build deal title: "<company> - <productType>, <qty> հատ"
    const qty = dto.quantity ? `, ${dto.quantity} հատ` : '';
    const prod = dto.productType ? ` - ${dto.productType}` : '';
    const title = `${dto.companyName}${prod}${qty}`;

    // 6. Create deal
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const deal = await this.dealModel.create({
      title,
      customerId: new Types.ObjectId((customer as any)._id.toString()),
      ownerId: new Types.ObjectId(ownerId),
      stageId: (stage as any)._id,
      stageKey: stage.key,
      stageEnteredAt: new Date(),
      probability: stage.probability,
      source: DealSource.WEBSITE,
      nextStepDate: today,
      nextStepType: DealNextStepType.CALL,
      nextStepNote: `Website inquiry: ${dto.message || ''}`.trim(),
      createdBy: new Types.ObjectId(ownerId),
    });

    // 7. Mark inquiry as converted
    await this.inquiryModel.findByIdAndUpdate(inquiry._id, {
      status: InquiryStatus.CONVERTED,
      customerId: new Types.ObjectId((customer as any)._id.toString()),
      dealId: (deal as any)._id,
    });

    // 8. Auto-assign customer to deal owner if unassigned
    const freshCustomer = await this.customerModel.findById((customer as any)._id).exec();
    if (freshCustomer && !freshCustomer.assignedTo) {
      await this.customerModel.findByIdAndUpdate(
        (customer as any)._id,
        { assignedTo: new Types.ObjectId(ownerId) },
      );
    }

    // 9. Notify all admins and managers
    await this.notifyAdmins(dto, (deal as any)._id.toString(), customer);

    return { inquiry, customer, deal, isNewCustomer };
  }

  private async findOrCreateCustomer(
    dto: SubmitInquiryDto,
  ): Promise<{ customer: any; isNewCustomer: boolean }> {
    const normalizedName = normalizeCompany(dto.companyName);

    // Try exact email match first
    if (dto.email) {
      const byEmail = await this.customerModel
        .findOne({ email: dto.email, isActive: true })
        .exec();
      if (byEmail) return { customer: byEmail, isNewCustomer: false };
    }

    // Try normalized company name match
    const all = await this.customerModel
      .find({ isActive: true })
      .select('_id companyName')
      .lean()
      .exec();
    const byName = all.find(
      (c: any) => normalizeCompany(c.companyName) === normalizedName,
    );
    if (byName) {
      const full = await this.customerModel.findById(byName._id).exec();
      return { customer: full, isNewCustomer: false };
    }

    // Create new Lead
    const customer = await this.customerModel.create({
      companyName: dto.companyName,
      contactPerson: dto.contactName,
      email: dto.email,
      phone: dto.phone,
      contacts: [
        {
          contactPerson: dto.contactName,
          email: dto.email,
          phone: dto.phone,
        },
      ],
      source: 'website',
      isActive: true,
    });
    return { customer, isNewCustomer: true };
  }

  private async resolveDefaultOwner(): Promise<string | null> {
    const settings = await this.settingsModel.findOne({ key: 'global' }).exec();
    const configuredId = (settings as any)?.defaultSalesUserId;

    if (configuredId) {
      const user = await this.userModel.findById(configuredId).exec();
      if (user && user.isActive) return configuredId.toString();
    }

    // Fallback: first active admin
    const admin = await this.userModel
      .findOne({ role: 'admin', isActive: true })
      .sort({ createdAt: 1 })
      .exec();
    return admin ? (admin as any)._id.toString() : null;
  }

  private async notifyAdmins(
    dto: SubmitInquiryDto,
    dealId: string,
    customer: any,
  ): Promise<void> {
    const admins = await this.userModel
      .find({ role: { $in: ['admin', 'manager'] }, isActive: true })
      .select('_id')
      .lean()
      .exec();

    const qty = dto.quantity ? `, ${dto.quantity} հատ` : '';
    const message = `${dto.companyName} (${dto.email}) — ${dto.productType ?? ''}${qty}`;

    for (const admin of admins) {
      const notification = await this.notificationModel.create({
        userId: new Types.ObjectId((admin as any)._id.toString()),
        type: 'order_created',
        title: 'Կայքի հարցում',
        message,
        link: `/pipeline?deal=${dealId}`,
        read: false,
      });

      this.notificationsGateway.sendNotificationToUser(
        (admin as any)._id.toString(),
        (notification as any).toObject(),
      );
    }
  }
}
