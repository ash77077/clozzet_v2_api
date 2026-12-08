import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Deal } from './schemas/deal.schema';
import { PipelineStage } from '../pipeline-stages/schemas/pipeline-stage.schema';
import { DealStageHistoryService } from '../deal-stage-history/deal-stage-history.service';
import { CreateDealDto } from './dto/create-deal.dto';
import { UpdateDealDto } from './dto/update-deal.dto';
import { User } from '../users/schemas/user.schema';
import { CustomersService } from '../customers/customers.service';
import { Quote } from '../quotes/schemas/quote.schema';
import { LostReason } from '../lost-reasons/schemas/lost-reason.schema';

/** Stage keys that require at least one sent/accepted quote before entry. */
const QUOTE_REQUIRED_STAGES = new Set(['quote_sent', 'negotiation']);

export interface DealFilters {
  ownerId?: string;
  stageKey?: string;
  customerId?: string;
  isDeleted?: boolean;
}

export interface UpdateStageOptions {
  note?: string;
  lostReasonId?: string;
  lostComment?: string;
  /** If true (admin override) skip the "must have orderId" check on won. */
  allowEmptyOrderIds?: boolean;
  /** True when this is a reopen (won/lost → open). Admin-only. */
  isReopen?: boolean;
  /** True for internal system moves (e.g. auto-advance to quote_sent) that bypass nextStepDate check. */
  systemMove?: boolean;
}

@Injectable()
export class DealsService {
  private readonly logger = new Logger(DealsService.name);

  constructor(
    @InjectModel(Deal.name) private readonly dealModel: Model<Deal>,
    @InjectModel(PipelineStage.name)
    private readonly pipelineStageModel: Model<PipelineStage>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Quote.name) private readonly quoteModel: Model<Quote>,
    @InjectModel(LostReason.name) private readonly lostReasonModel: Model<LostReason>,
    private readonly historyService: DealStageHistoryService,
    @Inject(forwardRef(() => CustomersService))
    private readonly customersService: CustomersService,
  ) {}

  async create(dto: CreateDealDto, userId: string): Promise<Deal> {
    const stage = await this.pipelineStageModel.findById(dto.stageId).exec();
    if (!stage) {
      throw new BadRequestException(`Invalid stageId: ${dto.stageId}`);
    }

    if (stage.type === 'open' && !dto.nextStepDate) {
      throw new BadRequestException({
        message: 'errors.pipeline.nextStepRequired',
        errorKey: 'errors.pipeline.nextStepRequired',
      });
    }

    const deal = new this.dealModel({
      title: dto.title,
      customerId: new Types.ObjectId(dto.customerId),
      contactPersonId: dto.contactPersonId && Types.ObjectId.isValid(dto.contactPersonId)
        ? new Types.ObjectId(dto.contactPersonId)
        : (dto.contactPersonId ?? null),
      ownerId: new Types.ObjectId(dto.ownerId),
      stageId: stage._id,
      stageKey: stage.key,
      stageEnteredAt: new Date(),
      probability: dto.probability ?? stage.probability,
      estimatedValue: dto.estimatedValue,
      estimatedQuantity: dto.estimatedQuantity,
      garmentTypeIds: dto.garmentTypeIds ?? [],
      expectedCloseDate: dto.expectedCloseDate
        ? new Date(dto.expectedCloseDate)
        : undefined,
      source: dto.source,
      nextStepDate: dto.nextStepDate ? new Date(dto.nextStepDate) : undefined,
      nextStepType: dto.nextStepType,
      nextStepNote: dto.nextStepNote,
      createdBy: new Types.ObjectId(userId),
    });

    await deal.save();

    // Auto-assign customer to deal owner when customer has no assignee
    await this.customersService.assignIfUnassigned(
      dto.customerId,
      dto.ownerId,
      userId,
    );

    // Initial history entry
    const user = await this.userModel.findById(userId).exec();
    const changedByName = user
      ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim()
      : undefined;

    await this.historyService.create({
      dealId: (deal as any)._id.toString(),
      fromStageId: null,
      fromStageKey: null,
      toStageId: (stage as any)._id.toString(),
      toStageKey: stage.key,
      changedBy: userId,
      changedByName,
      note: 'Deal created',
    });

    return deal;
  }

  async findAll(filters: DealFilters = {}): Promise<Deal[]> {
    const query: Record<string, any> = {
      isDeleted: filters.isDeleted ?? false,
    };
    if (filters.ownerId) query.ownerId = new Types.ObjectId(filters.ownerId);
    if (filters.stageKey) query.stageKey = filters.stageKey;
    if (filters.customerId)
      query.customerId = new Types.ObjectId(filters.customerId);

    return this.dealModel
      .find(query)
      .populate('stageId', 'nameHy nameEn key type probability order')
      .populate('customerId', 'companyName contactPerson status')
      .populate('ownerId', 'firstName lastName email')
      .sort({ updatedAt: -1 })
      .exec();
  }

  async findOne(id: string): Promise<Deal> {
    const deal = await this.dealModel
      .findById(id)
      .populate('stageId', 'nameHy nameEn key type probability order')
      .populate('customerId', 'companyName contactPerson status phone email')
      .populate('ownerId', 'firstName lastName email')
      .exec();
    if (!deal) {
      throw new NotFoundException(`Deal with id ${id} not found`);
    }
    return deal;
  }

  async update(id: string, dto: UpdateDealDto): Promise<Deal> {
    const update: Record<string, any> = { ...dto };
    if (dto.customerId) update.customerId = new Types.ObjectId(dto.customerId);
    if (dto.contactPersonId !== undefined)
      update.contactPersonId = dto.contactPersonId && Types.ObjectId.isValid(dto.contactPersonId)
        ? new Types.ObjectId(dto.contactPersonId)
        : (dto.contactPersonId ?? null);
    if (dto.ownerId) update.ownerId = new Types.ObjectId(dto.ownerId);
    if (dto.expectedCloseDate)
      update.expectedCloseDate = new Date(dto.expectedCloseDate);
    if (dto.nextStepDate) update.nextStepDate = new Date(dto.nextStepDate);

    const deal = await this.dealModel
      .findByIdAndUpdate(id, update, { new: true })
      .exec();
    if (!deal) {
      throw new NotFoundException(`Deal with id ${id} not found`);
    }
    return deal;
  }

  async updateStage(
    id: string,
    newStageId: string,
    userId: string,
    opts: UpdateStageOptions = {},
  ): Promise<Deal> {
    const deal = await this.dealModel.findById(id).exec();
    if (!deal) {
      throw new NotFoundException(`Deal with id ${id} not found`);
    }
    if (deal.isDeleted) {
      throw new BadRequestException('Cannot change stage on a deleted deal');
    }

    const newStage = await this.pipelineStageModel.findById(newStageId).exec();
    if (!newStage) {
      throw new BadRequestException(`Invalid stageId: ${newStageId}`);
    }

    const fromTerminal = deal.stageKey === 'won' || deal.stageKey === 'lost';

    // ── Reopen rule (won/lost → open) ───────────────────────────────────────
    if (fromTerminal && newStage.type === 'open') {
      if (!opts.isReopen) {
        throw new ForbiddenException({
          message: 'errors.pipeline.reopenRequiresAdmin',
          errorKey: 'errors.pipeline.reopenRequiresAdmin',
        });
      }
      if (!opts.note?.trim()) {
        throw new BadRequestException({
          message: 'errors.pipeline.reopenNoteRequired',
          errorKey: 'errors.pipeline.reopenNoteRequired',
        });
      }
    }

    // ── Prevent open → open move from terminal without reopen flag ───────────
    if (fromTerminal && !opts.isReopen && newStage.type !== 'open') {
      // Terminal → another terminal (e.g. won → lost) is handled below normally
    }

    // ── Quote required (quote_sent, negotiation) ─────────────────────────────
    if (QUOTE_REQUIRED_STAGES.has(newStage.key)) {
      const sentQuote = await this.quoteModel.findOne({
        dealId: id,
        status: { $in: ['sent', 'accepted'] },
      }).lean().exec();
      if (!sentQuote) {
        throw new BadRequestException({
          message: 'errors.pipeline.quoteRequired',
          errorKey: 'errors.pipeline.quoteRequired',
        });
      }
    }

    // ── Won rule ─────────────────────────────────────────────────────────────
    if (newStage.key === 'won' && !opts.allowEmptyOrderIds) {
      if (!deal.orderIds || deal.orderIds.length === 0) {
        throw new BadRequestException({
          message: 'errors.pipeline.orderRequired',
          errorKey: 'errors.pipeline.orderRequired',
        });
      }
    }

    // ── Lost rule ────────────────────────────────────────────────────────────
    if (newStage.key === 'lost') {
      if (!opts.lostReasonId) {
        throw new BadRequestException({
          message: 'errors.pipeline.lostReasonRequired',
          errorKey: 'errors.pipeline.lostReasonRequired',
        });
      }
      const reason = await this.lostReasonModel.findById(opts.lostReasonId).lean().exec() as any;
      if (reason?.requiresComment && !opts.lostComment?.trim()) {
        throw new BadRequestException({
          message: 'errors.pipeline.lostCommentRequired',
          errorKey: 'errors.pipeline.lostCommentRequired',
        });
      }
    }

    // ── Next step required when moving to an open stage ──────────────────────
    if (newStage.type === 'open' && !opts.isReopen && !opts.systemMove) {
      if (!deal.nextStepDate) {
        throw new BadRequestException({
          message: 'errors.pipeline.nextStepRequired',
          errorKey: 'errors.pipeline.nextStepRequired',
        });
      }
    }

    const fromStageId = deal.stageId;
    const fromStageKey = deal.stageKey;

    deal.stageId = newStage._id as Types.ObjectId;
    deal.stageKey = newStage.key;
    deal.stageEnteredAt = new Date();
    deal.probability = newStage.probability;

    if (newStage.key === 'won') {
      deal.wonAt = new Date();
    }
    if (newStage.key === 'lost') {
      deal.lostAt = new Date();
      if (opts.lostReasonId) {
        deal.lostReasonId = new Types.ObjectId(opts.lostReasonId);
      }
      if (opts.lostComment !== undefined) deal.lostComment = opts.lostComment;
    }
    if (opts.isReopen) {
      deal.wonAt = undefined;
      deal.lostAt = undefined;
      deal.lostReasonId = null;
      deal.lostComment = undefined;
    }

    await deal.save();

    const user = await this.userModel.findById(userId).exec();
    const changedByName = user
      ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim()
      : undefined;

    await this.historyService.create({
      dealId: (deal as any)._id.toString(),
      fromStageId: fromStageId ? fromStageId.toString() : null,
      fromStageKey: fromStageKey ?? null,
      toStageId: (newStage as any)._id.toString(),
      toStageKey: newStage.key,
      changedBy: userId,
      changedByName,
      note: opts.note,
    });

    // Recalculate customer status whenever a deal moves to/from a terminal stage
    if (
      newStage.key === 'won' ||
      newStage.key === 'lost' ||
      fromStageKey === 'won' ||
      fromStageKey === 'lost'
    ) {
      await this.customersService.recalculateCustomerStatus(deal.customerId.toString());
    }

    return this.findOne(id);
  }

  async markWon(id: string, orderId: string, userId: string): Promise<Deal> {
    const deal = await this.dealModel.findById(id).exec();
    if (!deal) {
      throw new NotFoundException(`Deal with id ${id} not found`);
    }
    if (!orderId) {
      throw new BadRequestException('orderId is required to mark a deal as won');
    }

    if (!deal.orderIds.includes(orderId)) {
      deal.orderIds.push(orderId);
      await deal.save();
    }

    const wonStage = await this.pipelineStageModel
      .findOne({ key: 'won' })
      .exec();
    if (!wonStage) {
      throw new BadRequestException(
        'Won stage is not seeded; cannot mark deal as won',
      );
    }

    return this.updateStage(id, (wonStage as any)._id.toString(), userId, {
      allowEmptyOrderIds: true,
      note: `Marked won with order ${orderId}`,
    });
  }

  async markLost(
    id: string,
    lostReasonId: string,
    lostComment: string | undefined,
    userId: string,
  ): Promise<Deal> {
    if (!lostReasonId) {
      throw new BadRequestException({
        message: 'errors.pipeline.lostReasonRequired',
        errorKey: 'errors.pipeline.lostReasonRequired',
      });
    }

    const lostStage = await this.pipelineStageModel
      .findOne({ key: 'lost' })
      .exec();
    if (!lostStage) {
      throw new BadRequestException(
        'Lost stage is not seeded; cannot mark deal as lost',
      );
    }

    return this.updateStage(id, (lostStage as any)._id.toString(), userId, {
      lostReasonId,
      lostComment,
      note: 'Marked lost',
    });
  }

  /**
   * Reopen a won or lost deal back to an open stage. Admin-only; note required.
   * Clears wonAt, lostAt, lostReasonId.
   */
  async reopen(id: string, stageId: string, userId: string, note: string): Promise<Deal> {
    const stage = await this.pipelineStageModel.findById(stageId).exec();
    if (!stage || stage.type !== 'open') {
      throw new BadRequestException({
        message: 'errors.pipeline.reopenInvalidStage',
        errorKey: 'errors.pipeline.reopenInvalidStage',
      });
    }
    return this.updateStage(id, stageId, userId, {
      note,
      isReopen: true,
    });
  }

  /** Add a quoteId to deal.quoteIds (idempotent). Non-throwing — caller logs errors. */
  async addQuoteId(dealId: string, quoteId: string): Promise<void> {
    if (!dealId || !quoteId) return;
    await this.dealModel
      .findByIdAndUpdate(dealId, { $addToSet: { quoteIds: quoteId } })
      .exec();
  }

  /**
   * Move deal to quote_sent if it is currently in an earlier open stage.
   * Never moves deals backward, never touches won / lost deals.
   */
  async advanceToQuoteSent(dealId: string, userId: string, quoteNumber: string): Promise<void> {
    if (!dealId) return;
    const deal = await this.dealModel.findById(dealId).exec();
    if (!deal || deal.isDeleted) return;
    // Never touch terminal stages
    if (deal.stageKey === 'won' || deal.stageKey === 'lost') return;

    const quoteSentStage = await this.pipelineStageModel
      .findOne({ key: 'quote_sent' })
      .exec();
    if (!quoteSentStage) return;

    // Also fetch the current stage to compare order numbers
    const currentStage = await this.pipelineStageModel
      .findById(deal.stageId)
      .exec();
    if (!currentStage) return;

    // Only advance — never move backward
    if ((currentStage.order ?? 0) >= (quoteSentStage.order ?? 0)) return;

    await this.updateStage(
      dealId,
      (quoteSentStage as any)._id.toString(),
      userId,
      { note: `Գնառաջարկ ${quoteNumber} ուղարկված`, systemMove: true },
    );
  }

  /**
   * Reassign all open (non-won, non-lost, non-deleted) deals for a customer
   * to a new owner. Used when the customer's assignee changes.
   */
  async reassignOpenDealsForCustomer(
    customerId: string,
    newOwnerId: string,
  ): Promise<number> {
    const result = await this.dealModel.updateMany(
      {
        customerId: new Types.ObjectId(customerId),
        isDeleted: false,
        stageKey: { $nin: ['won', 'lost'] },
      },
      { ownerId: new Types.ObjectId(newOwnerId) },
    );
    return result.modifiedCount;
  }

  async softDelete(id: string, userId: string): Promise<Deal> {
    const deal = await this.dealModel
      .findByIdAndUpdate(
        id,
        {
          isDeleted: true,
          deletedAt: new Date(),
        },
        { new: true },
      )
      .exec();
    if (!deal) {
      throw new NotFoundException(`Deal with id ${id} not found`);
    }
    this.logger.log(`Deal ${id} soft-deleted by user ${userId}`);
    return deal;
  }
}
