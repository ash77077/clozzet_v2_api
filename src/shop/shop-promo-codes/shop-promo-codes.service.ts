import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ShopPromoCode } from './schemas/shop-promo-code.schema';
import { CreatePromoCodeDto } from './dto/create-promo-code.dto';
import { UpdatePromoCodeDto } from './dto/update-promo-code.dto';

@Injectable()
export class ShopPromoCodesService {
  constructor(
    @InjectModel(ShopPromoCode.name)
    private readonly model: Model<ShopPromoCode>,
  ) {}

  async findAll(): Promise<ShopPromoCode[]> {
    return this.model.find().sort({ createdAt: -1 }).exec();
  }

  async findOne(id: string): Promise<ShopPromoCode> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid promo-code id');
    }
    const doc = await this.model.findById(id).exec();
    if (!doc) throw new NotFoundException('Promo code not found');
    return doc;
  }

  async findByCode(code: string): Promise<ShopPromoCode | null> {
    return this.model.findOne({ code: code.toUpperCase().trim() }).exec();
  }

  async create(dto: CreatePromoCodeDto): Promise<ShopPromoCode> {
    const code = dto.code.toUpperCase().trim();
    const existing = await this.model.findOne({ code }).lean().exec();
    if (existing) {
      throw new ConflictException('Promo code already exists');
    }
    if (dto.type === 'percent' && (dto.value < 0 || dto.value > 100)) {
      throw new BadRequestException('Percent value must be 0..100');
    }
    return this.model.create({
      ...dto,
      code,
      usedCount: 0,
      appliesToCategories: (dto.appliesToCategories ?? []).map(
        (id) => new Types.ObjectId(id),
      ),
      appliesToProducts: (dto.appliesToProducts ?? []).map(
        (id) => new Types.ObjectId(id),
      ),
    });
  }

  async update(id: string, dto: UpdatePromoCodeDto): Promise<ShopPromoCode> {
    const existing = await this.findOne(id);
    const update: any = { ...dto };
    if (dto.code) update.code = dto.code.toUpperCase().trim();
    if (dto.appliesToCategories) {
      update.appliesToCategories = dto.appliesToCategories.map(
        (cid) => new Types.ObjectId(cid),
      );
    }
    if (dto.appliesToProducts) {
      update.appliesToProducts = dto.appliesToProducts.map(
        (pid) => new Types.ObjectId(pid),
      );
    }
    if (update.code && update.code !== existing.code) {
      const conflict = await this.model
        .findOne({ code: update.code, _id: { $ne: existing._id } })
        .lean()
        .exec();
      if (conflict) {
        throw new ConflictException('Promo code already exists');
      }
    }
    const updated = await this.model
      .findByIdAndUpdate(id, update, { new: true })
      .exec();
    if (!updated) throw new NotFoundException('Promo code not found');
    return updated;
  }

  async remove(id: string): Promise<{ success: true }> {
    const existing = await this.findOne(id);
    await this.model.findByIdAndDelete(existing._id).exec();
    return { success: true };
  }

  async incrementUsage(id: Types.ObjectId): Promise<void> {
    await this.model.updateOne({ _id: id }, { $inc: { usedCount: 1 } }).exec();
  }
}
