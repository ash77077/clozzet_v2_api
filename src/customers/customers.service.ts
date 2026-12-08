import { Injectable, NotFoundException, Inject, forwardRef } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Customer, CustomerStatus } from './schemas/customer.schema';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { ImportResult } from './dto/bulk-import-customers.dto';
import { validate } from 'class-validator';
import { plainToClass } from 'class-transformer';
import { InteractionsService } from '../interactions/interactions.service';
import { InteractionType } from '../interactions/schemas/interaction.schema';
import { User } from '../users/schemas/user.schema';
import { Deal } from '../deals/schemas/deal.schema';
import { ProductDetails } from '../product-details/schemas/product-details.schema';

/** How many months back counts as "recent" activity. */
const ACTIVE_WINDOW_MONTHS = 12;

@Injectable()
export class CustomersService {
  constructor(
    @InjectModel(Customer.name)
    private readonly customerModel: Model<Customer>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    @InjectModel(Deal.name)
    private readonly dealModel: Model<Deal>,
    @InjectModel(ProductDetails.name)
    private readonly productDetailsModel: Model<ProductDetails>,
    @Inject(forwardRef(() => InteractionsService))
    private readonly interactionsService: InteractionsService,
  ) {}

  async create(createCustomerDto: CreateCustomerDto, userId?: string, skipAutoInteraction = false): Promise<Customer> {
    const customerData = {
      ...createCustomerDto,
      createdBy: userId || null,
    };
    const customer = new this.customerModel(customerData);
    await customer.save();

    if (!skipAutoInteraction) {
      // Creating a new lead manually counts as the first interaction.
      // Pass skipFollowUpUpdate=true so it doesn't overwrite nextFollowUpAt
      // that was just saved with the customer.
      await this.interactionsService.create(
        {
          customerId: (customer as any)._id.toString(),
          type: InteractionType.CALL,
          interactionDate: createCustomerDto.lastContactedAt ?? new Date().toISOString(),
          summary: `New lead added: ${createCustomerDto.companyName}`,
          subject: 'Lead created',
        },
        userId,
        undefined,
        true,
      );
    }

    return customer;
  }

  async findAll(): Promise<any[]> {
    const customers = await this.customerModel
      .find({ isActive: true })
      .populate('createdBy', 'firstName lastName')
      .populate('assignedTo', 'firstName lastName')
      .sort({ lastContactedAt: -1 })
      .lean()
      .exec();

    // Single aggregation: earliest nextStepDate per customer among open deals
    const minStepRows = await this.dealModel.aggregate([
      {
        $match: {
          isDeleted: false,
          stageKey: { $nin: ['won', 'lost'] },
          nextStepDate: { $exists: true, $ne: null },
        },
      },
      {
        $group: {
          _id: '$customerId',
          earliestNextStepDate: { $min: '$nextStepDate' },
        },
      },
    ]);

    const stepDateMap = new Map<string, Date>(
      minStepRows.map((r: any) => [r._id.toString(), r.earliestNextStepDate as Date]),
    );

    return customers.map((c: any) => ({
      ...c,
      earliestNextStepDate: stepDateMap.get(c._id.toString()) ?? null,
    }));
  }

  async findManyByIds(ids: string[]): Promise<Pick<Customer, 'companyName'>[]> {
    if (!ids.length) return [];
    return this.customerModel
      .find({ _id: { $in: ids.map(id => new Types.ObjectId(id)) } })
      .select('companyName')
      .lean()
      .exec() as any;
  }

  async findById(id: string): Promise<Customer> {
    const customer = await this.customerModel
      .findById(id)
      .populate('createdBy', 'firstName lastName')
      .populate('assignedTo', 'firstName lastName')
      .exec();
    if (!customer) {
      throw new NotFoundException(`Customer with ID ${id} not found`);
    }
    return customer;
  }

  /**
   * Set assignedTo on a customer only if it is currently empty.
   * Called automatically when the first deal is created for a customer.
   */
  async assignIfUnassigned(
    customerId: string,
    ownerId: string,
    changedByUserId: string,
  ): Promise<void> {
    const customer = await this.customerModel.findById(customerId).select('assignedTo').exec();
    if (!customer || customer.assignedTo) return;
    await this.reassign(customerId, ownerId, changedByUserId);
  }

  async reassign(
    customerId: string,
    newAssigneeId: string | null,
    changedByUserId: string,
  ): Promise<Customer> {
    const customer = await this.customerModel.findById(customerId).exec();
    if (!customer) throw new NotFoundException(`Customer with ID ${customerId} not found`);

    // Resolve display names for the log
    const changedByUser = await this.userModel.findById(changedByUserId).exec();
    const changedByName = changedByUser
      ? `${changedByUser.firstName} ${changedByUser.lastName}`
      : 'Unknown';

    const fromUserId = customer.assignedTo ?? null;
    let fromUserName: string | null = null;
    if (fromUserId) {
      const fromUser = await this.userModel.findById(fromUserId).exec();
      fromUserName = fromUser ? `${fromUser.firstName} ${fromUser.lastName}` : null;
    }

    let toUserName: string | null = null;
    if (newAssigneeId) {
      const toUser = await this.userModel.findById(newAssigneeId).exec();
      toUserName = toUser ? `${toUser.firstName} ${toUser.lastName}` : null;
    }

    const logEntry = {
      changedBy: new Types.ObjectId(changedByUserId),
      changedByName,
      fromUser: fromUserId ? new Types.ObjectId(fromUserId.toString()) : null,
      fromUserName,
      toUser: newAssigneeId ? new Types.ObjectId(newAssigneeId) : null,
      toUserName,
      changedAt: new Date(),
    };

    const updated = await this.customerModel
      .findByIdAndUpdate(
        customerId,
        {
          assignedTo: newAssigneeId ? new Types.ObjectId(newAssigneeId) : null,
          $push: { assignmentLog: logEntry },
        },
        { new: true },
      )
      .populate('createdBy', 'firstName lastName')
      .populate('assignedTo', 'firstName lastName')
      .exec();

    return updated!;
  }

  async update(id: string, updateCustomerDto: UpdateCustomerDto): Promise<Customer> {
    const customer = await this.customerModel
      .findByIdAndUpdate(id, updateCustomerDto, { new: true })
      .exec();

    if (!customer) {
      throw new NotFoundException(`Customer with ID ${id} not found`);
    }

    return customer;
  }

  async remove(id: string, userId?: string, reason?: string): Promise<void> {
    const result = await this.customerModel
      .findByIdAndUpdate(id, { isActive: false, deletedBy: userId || null, deleteReason: reason || null }, { new: true })
      .exec();
    if (!result) throw new NotFoundException(`Customer with ID ${id} not found`);
  }

  async findDeleted(): Promise<Customer[]> {
    return await this.customerModel
      .find({ isActive: false })
      .populate('createdBy', 'firstName lastName')
      .populate('assignedTo', 'firstName lastName')
      .populate('deletedBy', 'firstName lastName')
      .sort({ updatedAt: -1 })
      .exec();
  }

  async restore(id: string): Promise<Customer> {
    const result = await this.customerModel
      .findByIdAndUpdate(id, { isActive: true }, { new: true })
      .exec();
    if (!result) throw new NotFoundException(`Customer with ID ${id} not found`);
    return result;
  }

  async hardDelete(id: string): Promise<void> {
    const result = await this.customerModel.findByIdAndDelete(id).exec();
    if (!result) throw new NotFoundException(`Customer with ID ${id} not found`);
  }

  async deleteDuplicatesByCompanyName(companyName: string): Promise<number> {
    // Find all customers with this company name
    const customers = await this.customerModel
      .find({ companyName: companyName, isActive: true })
      .exec();

    console.log(`[CLEANUP] Found ${customers.length} customers with name: ${companyName}`);

    // Hard delete ALL of them (we'll re-import clean data)
    const result = await this.customerModel
      .deleteMany({ companyName: companyName })
      .exec();

    console.log(`[CLEANUP] Deleted ${result.deletedCount} customers`);

    return result.deletedCount || 0;
  }

  /**
   * Recalculate and persist the computed status for a single customer.
   *
   * Rules:
   *   Active   — has a won deal within the last ACTIVE_WINDOW_MONTHS months,
   *              OR has a non-cancelled ProductDetails order within the same window.
   *   Inactive — has had a won deal or a non-cancelled order at some point,
   *              but none within the last ACTIVE_WINDOW_MONTHS months.
   *   Lead     — never had a won deal and never had a non-cancelled order.
   */
  async recalculateCustomerStatus(customerId: string): Promise<CustomerStatus> {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - ACTIVE_WINDOW_MONTHS);

    // Check won deals
    const deals = await this.dealModel
      .find({ customerId: new Types.ObjectId(customerId), isDeleted: false, stageKey: 'won' })
      .select('wonAt')
      .lean()
      .exec();

    const hasWonEver = deals.length > 0;
    const recentWon = deals.some(d => d.wonAt && d.wonAt >= cutoff);

    // Check non-cancelled ProductDetails orders linked to this customer
    const orders = (await this.productDetailsModel
      .find({ customerId, status: { $ne: 'cancelled' } })
      .select('createdAt')
      .lean()
      .exec()) as Array<{ createdAt?: Date }>;

    const hasOrderEver = orders.length > 0;
    const recentOrder = orders.some(o => o.createdAt && new Date(o.createdAt) >= cutoff);

    const everHadActivity = hasWonEver || hasOrderEver;
    const isRecentlyActive = recentWon || recentOrder;

    let newStatus: CustomerStatus;
    if (isRecentlyActive) {
      newStatus = CustomerStatus.ACTIVE;
    } else if (everHadActivity) {
      newStatus = CustomerStatus.INACTIVE;
    } else {
      newStatus = CustomerStatus.LEAD;
    }

    await this.customerModel.findByIdAndUpdate(customerId, { status: newStatus });
    return newStatus;
  }

  async findByStatus(status: CustomerStatus): Promise<Customer[]> {
    return await this.customerModel
      .find({ status, isActive: true })
      .populate('createdBy', 'firstName lastName')
      .populate('assignedTo', 'firstName lastName')
      .sort({ lastContactedAt: -1 })
      .exec();
  }

  async findNeedingFollowUp(): Promise<Customer[]> {
    const today = new Date();
    return await this.customerModel
      .find({
        isActive: true,
        nextFollowUpAt: { $lte: today },
      })
      .populate('createdBy', 'firstName lastName')
      .populate('assignedTo', 'firstName lastName')
      .sort({ nextFollowUpAt: 1 })
      .exec();
  }

  async updateLastContacted(id: string): Promise<Customer> {
    const customer = await this.customerModel
      .findByIdAndUpdate(
        id,
        { lastContactedAt: new Date() },
        { new: true },
      )
      .exec();

    if (!customer) {
      throw new NotFoundException(`Customer with ID ${id} not found`);
    }

    return customer;
  }

  async validateBulkImport(customersData: any[]): Promise<ImportResult> {
    const result: ImportResult = {
      total: customersData.length,
      success: 0,
      failed: 0,
      errors: [],
      importedCustomers: [],
    };

    for (let i = 0; i < customersData.length; i++) {
      const rowData = customersData[i];
      const rowNumber = i + 2; // +2 because Excel rows start at 1 and first row is header

      try {
        // Convert plain object to DTO class instance
        const dto = plainToClass(CreateCustomerDto, rowData);

        // Validate the DTO
        const validationErrors = await validate(dto);

        if (validationErrors.length > 0) {
          const errorMessages = validationErrors.map(error =>
            Object.values(error.constraints || {}).join(', ')
          );

          result.failed++;
          result.errors.push({
            row: rowNumber,
            data: rowData,
            errors: errorMessages,
          });
          continue;
        }

        // Check for duplicate email (skip check for empty emails)
        if (dto.email) {
          const existingCustomer = await this.customerModel.findOne({
            email: dto.email,
            isActive: true
          }).exec();

          if (existingCustomer) {
            result.failed++;
            result.errors.push({
              row: rowNumber,
              data: rowData,
              errors: [`Customer with email ${dto.email} already exists`],
            });
            continue;
          }
        }

        // Validation passed
        result.success++;
      } catch (error) {
        result.failed++;
        result.errors.push({
          row: rowNumber,
          data: rowData,
          errors: [error.message || 'Unknown error occurred'],
        });
      }
    }

    return result;
  }

  async bulkImport(customersData: any[], userId?: string): Promise<ImportResult> {
    const result: ImportResult = {
      total: customersData.length,
      success: 0,
      failed: 0,
      errors: [],
      importedCustomers: [],
    };

    for (let i = 0; i < customersData.length; i++) {
      const rowData = customersData[i];
      const rowNumber = i + 2; // +2 because Excel rows start at 1 and first row is header

      try {
        // Convert plain object to DTO class instance
        const dto = plainToClass(CreateCustomerDto, rowData);

        // Validate the DTO
        const validationErrors = await validate(dto);

        if (validationErrors.length > 0) {
          const errorMessages = validationErrors.map(error =>
            Object.values(error.constraints || {}).join(', ')
          );

          result.failed++;
          result.errors.push({
            row: rowNumber,
            data: rowData,
            errors: errorMessages,
          });
          continue;
        }

        // Check for duplicate email (skip check for empty emails)
        if (dto.email) {
          const existingCustomer = await this.customerModel.findOne({
            email: dto.email,
            isActive: true
          }).exec();

          if (existingCustomer) {
            result.failed++;
            result.errors.push({
              row: rowNumber,
              data: rowData,
              errors: [`Customer with email ${dto.email} already exists`],
            });
            continue;
          }
        }

        // Create the customer with userId — skip auto-interaction since we create them from import notes below
        const customer = await this.create(dto, userId, true);
        result.success++;
        result.importedCustomers.push(customer);

        // Create interactions from parsed conversations if any
        const conversations = rowData._conversations;
        if (conversations && Array.isArray(conversations) && conversations.length > 0) {
          const customerId = (customer as any)._id.toString();
          console.log(`[IMPORT] Customer: ${customer.companyName}`);
          console.log(`[IMPORT]   - First note saved to Notes field`);
          console.log(`[IMPORT]   - Creating ${conversations.length} additional interactions for Interaction History`);

          let successCount = 0;
          for (let i = 0; i < conversations.length; i++) {
            const conversation = conversations[i];
            try {
              // Auto-detect interaction type from Armenian/English text
              const summary = conversation.summary?.toLowerCase() || '';
              let interactionType = InteractionType.CALL; // Default

              // Check for LinkedIn mentions (English and Armenian)
              if (summary.includes('linkedin') ||
                  summary.includes('լինքդ') ||
                  summary.includes('լինք') ||
                  summary.includes('նամակ') ||
                  summary.includes('հաղորդագրություն')) {
                interactionType = InteractionType.LINKEDIN;
              }
              // Check for WhatsApp
              else if (summary.includes('whatsapp') || summary.includes('վոթսափ')) {
                interactionType = InteractionType.WHATSAPP;
              }
              // Check for email
              else if (summary.includes('email') || summary.includes('էլ') || summary.includes('նամակ')) {
                interactionType = InteractionType.EMAIL;
              }
              // Check for in-person meeting
              else if (summary.includes('meeting') || summary.includes('հանդիպում') || summary.includes('այց')) {
                interactionType = InteractionType.IN_PERSON;
              }

              const interactionData = {
                customerId: customerId,
                type: interactionType,
                interactionDate: conversation.date || new Date().toISOString(),
                summary: conversation.summary,
                subject: 'imported from excel',
                createdByName: 'Toma Babayan'
              };

              console.log(`[IMPORT]   Interaction ${i + 1}: Type=${interactionType}, Date=${conversation.date ? new Date(conversation.date).toLocaleDateString() : 'No date'}, Summary="${conversation.summary?.substring(0, 50)}..."`);

              // Use userId if provided, otherwise pass undefined (will use system user)
              await this.interactionsService.create(interactionData, userId || undefined);
              successCount++;
            } catch (error) {
              console.error(`[IMPORT]   ✗ Failed to create interaction ${i + 1}:`, error.message);
              // Continue with other interactions even if one fails
            }
          }

          console.log(`[IMPORT] ✓ Successfully created ${successCount}/${conversations.length} interactions for: ${customer.companyName}`);
        } else if (conversations && Array.isArray(conversations) && conversations.length === 0) {
          console.log(`[IMPORT] Customer: ${customer.companyName} - Only first note saved (no additional interactions)`);
        } else {
          console.log(`[IMPORT] Customer: ${customer.companyName} - Only note saved (no interaction history)`);
        }
      } catch (error) {
        result.failed++;
        result.errors.push({
          row: rowNumber,
          data: rowData,
          errors: [error.message || 'Unknown error occurred'],
        });
      }
    }

    return result;
  }
}
