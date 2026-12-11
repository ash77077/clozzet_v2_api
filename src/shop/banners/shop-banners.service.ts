import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { ShopBanner } from './schemas/shop-banner.schema';
import type { BannerPlacement } from './schemas/shop-banner.schema';
import { CreateBannerDto } from './dto/create-banner.dto';
import { UpdateBannerDto } from './dto/update-banner.dto';
import { resolveLocalized } from '../products/shop-products.helpers';

const SUPPORTED_LANGS = new Set(['hy', 'en', 'ru']);

@Injectable()
export class ShopBannersService {
  constructor(
    @InjectModel(ShopBanner.name) private readonly model: Model<ShopBanner>,
  ) {}

  async findPublic(placement: BannerPlacement | undefined, lang: string): Promise<any[]> {
    const normalizedLang = SUPPORTED_LANGS.has(lang) ? lang : 'hy';
    const filter: FilterQuery<ShopBanner> = { isActive: true };
    if (placement) filter.placement = placement;

    const docs = await this.model
      .find(filter)
      .sort({ sortOrder: 1, _id: 1 })
      .lean()
      .exec();

    return docs.map((b) => ({
      id: String(b._id),
      _id: b._id,
      placement: b.placement,
      title: resolveLocalized(b.title, normalizedLang),
      text: resolveLocalized(b.text, normalizedLang),
      ctaLabel: resolveLocalized(b.ctaLabel, normalizedLang),
      ctaUrl: b.ctaUrl,
      image: b.image
        ? {
            url: b.image.url,
            publicId: b.image.publicId,
            width: b.image.width,
            height: b.image.height,
            alt: resolveLocalized(b.image.alt, normalizedLang),
          }
        : undefined,
      sortOrder: b.sortOrder,
      isActive: b.isActive,
    }));
  }

  findAllAdmin(): Promise<ShopBanner[]> {
    return this.model.find().sort({ placement: 1, sortOrder: 1 }).exec();
  }

  async findById(id: string): Promise<ShopBanner> {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid banner id');
    const doc = await this.model.findById(id).exec();
    if (!doc) throw new NotFoundException('Banner not found');
    return doc;
  }

  create(dto: CreateBannerDto): Promise<ShopBanner> {
    return this.model.create({
      ...dto,
      isActive: dto.isActive ?? true,
      sortOrder: dto.sortOrder ?? 0,
    });
  }

  async update(id: string, dto: UpdateBannerDto): Promise<ShopBanner> {
    await this.findById(id);
    const updated = await this.model.findByIdAndUpdate(id, dto, { new: true }).exec();
    if (!updated) throw new NotFoundException('Banner not found');
    return updated;
  }

  async delete(id: string): Promise<{ success: true }> {
    await this.findById(id);
    await this.model.findByIdAndDelete(id).exec();
    return { success: true };
  }
}
