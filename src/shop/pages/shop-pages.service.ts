import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ShopPage } from './schemas/shop-page.schema';
import { CreatePageDto } from './dto/create-page.dto';
import { UpdatePageDto } from './dto/update-page.dto';
import { resolveLocalized } from '../products/shop-products.helpers';

const SUPPORTED_LANGS = new Set(['hy', 'en', 'ru']);

@Injectable()
export class ShopPagesService {
  constructor(
    @InjectModel(ShopPage.name) private readonly model: Model<ShopPage>,
  ) {}

  async findBySlugPublic(slug: string, lang: string): Promise<any> {
    const normalizedLang = SUPPORTED_LANGS.has(lang) ? lang : 'hy';
    const doc = await this.model.findOne({ slug, isActive: true }).lean().exec();
    if (!doc) throw new NotFoundException('Page not found');

    return {
      id: String(doc._id),
      _id: doc._id,
      slug: doc.slug,
      title: resolveLocalized(doc.title, normalizedLang),
      body: resolveLocalized(doc.body, normalizedLang),
      isActive: doc.isActive,
    };
  }

  findAllAdmin(): Promise<ShopPage[]> {
    return this.model.find().sort({ slug: 1 }).exec();
  }

  async findById(id: string): Promise<ShopPage> {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid page id');
    const doc = await this.model.findById(id).exec();
    if (!doc) throw new NotFoundException('Page not found');
    return doc;
  }

  async create(dto: CreatePageDto): Promise<ShopPage> {
    const existing = await this.model.findOne({ slug: dto.slug }).select('_id').lean().exec();
    if (existing) throw new ConflictException('A page with this slug already exists');

    return this.model.create({
      ...dto,
      isActive: dto.isActive ?? true,
    });
  }

  async update(id: string, dto: UpdatePageDto): Promise<ShopPage> {
    const existing = await this.findById(id);
    if (dto.slug && dto.slug !== existing.slug) {
      const conflict = await this.model.findOne({ slug: dto.slug, _id: { $ne: existing._id } }).lean().exec();
      if (conflict) throw new ConflictException('A page with this slug already exists');
    }
    const updated = await this.model.findByIdAndUpdate(id, dto, { new: true }).exec();
    if (!updated) throw new NotFoundException('Page not found');
    return updated;
  }

  async delete(id: string): Promise<{ success: true }> {
    await this.findById(id);
    await this.model.findByIdAndDelete(id).exec();
    return { success: true };
  }
}
