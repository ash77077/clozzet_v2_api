import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ShopCategory } from './schemas/shop-category.schema';
import { ShopProduct } from '../products/schemas/shop-product.schema';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { generateSlug, resolveLocalized } from '../products/shop-products.helpers';

type LocalizedString = { hy: string; en?: string; ru?: string };

@Injectable()
export class ShopCategoriesService {
  constructor(
    @InjectModel(ShopCategory.name)
    private readonly categoryModel: Model<ShopCategory>,
    @InjectModel(ShopProduct.name)
    private readonly productModel: Model<ShopProduct>,
  ) {}

  async findAllPublic(lang: string): Promise<any[]> {
    const docs = await this.categoryModel
      .find({ isActive: true })
      .sort({ sortOrder: 1, _id: 1 })
      .lean()
      .exec();

    return docs.map((doc) => this.localizeCategory(doc, lang));
  }

  async findAllAdmin(): Promise<ShopCategory[]> {
    return this.categoryModel.find().sort({ sortOrder: 1, _id: 1 }).exec();
  }

  async findById(id: string): Promise<ShopCategory> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid category id');
    }
    const doc = await this.categoryModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Category not found');
    return doc;
  }

  async create(dto: CreateCategoryDto): Promise<ShopCategory> {
    const slug = this.ensureSlugs(dto.slug, dto.name);
    await this.assertSlugUnique(slug);

    const created = await this.categoryModel.create({
      ...dto,
      slug,
      sortOrder: dto.sortOrder ?? (await this.nextSortOrder()),
      isActive: dto.isActive ?? true,
    });

    return created;
  }

  async update(id: string, dto: UpdateCategoryDto): Promise<ShopCategory> {
    const existing = await this.findById(id);

    const slug = dto.slug
      ? this.ensureSlugs(dto.slug, dto.name ?? existing.name)
      : existing.slug;

    if (dto.slug) {
      await this.assertSlugUnique(slug, id);
    }

    const updated = await this.categoryModel
      .findByIdAndUpdate(id, { ...dto, slug }, { new: true })
      .exec();

    if (!updated) throw new NotFoundException('Category not found');
    return updated;
  }

  async delete(id: string): Promise<{ success: true }> {
    const existing = await this.findById(id);

    const productCount = await this.productModel
      .countDocuments({ categoryId: existing._id })
      .exec();

    if (productCount > 0) {
      throw new ConflictException(
        `Cannot delete category: ${productCount} product(s) still reference it`,
      );
    }

    await this.categoryModel.findByIdAndDelete(id).exec();
    return { success: true };
  }

  async reorder(ids: string[]): Promise<{ success: true }> {
    const ops = ids.map((id, index) => ({
      updateOne: {
        filter: { _id: new Types.ObjectId(id) },
        update: { $set: { sortOrder: index } },
      },
    }));

    if (ops.length === 0) return { success: true };
    await this.categoryModel.bulkWrite(ops);
    return { success: true };
  }

  // ---------- helpers ----------

  private async nextSortOrder(): Promise<number> {
    const last = await this.categoryModel
      .findOne()
      .sort({ sortOrder: -1 })
      .select('sortOrder')
      .lean()
      .exec();
    return last ? (last.sortOrder ?? 0) + 1 : 0;
  }

  private ensureSlugs(
    slug: LocalizedString | undefined,
    name: LocalizedString,
  ): LocalizedString {
    const hy = slug?.hy?.trim() || generateSlug(name.hy);
    const en = slug?.en?.trim() || (name.en ? generateSlug(name.en) : undefined);
    const ru = slug?.ru?.trim() || (name.ru ? generateSlug(name.ru) : undefined);
    const result: LocalizedString = { hy };
    if (en) result.en = en;
    if (ru) result.ru = ru;
    return result;
  }

  private async assertSlugUnique(slug: LocalizedString, excludeId?: string): Promise<void> {
    const or: any[] = [{ 'slug.hy': slug.hy }];
    if (slug.en) or.push({ 'slug.en': slug.en });
    if (slug.ru) or.push({ 'slug.ru': slug.ru });

    const query: any = { $or: or };
    if (excludeId) query._id = { $ne: new Types.ObjectId(excludeId) };

    const conflict = await this.categoryModel.findOne(query).select('_id').lean().exec();
    if (conflict) {
      throw new ConflictException('A category with one of these slugs already exists');
    }
  }

  private localizeCategory(doc: any, lang: string): any {
    return {
      _id: doc._id,
      id: String(doc._id),
      name: resolveLocalized(doc.name, lang),
      slug: resolveLocalized(doc.slug, lang),
      description: resolveLocalized(doc.description, lang),
      heroImage: doc.heroImage
        ? {
            ...doc.heroImage,
            alt: resolveLocalized(doc.heroImage.alt, lang),
          }
        : undefined,
      sortOrder: doc.sortOrder,
      isActive: doc.isActive,
      seo: doc.seo
        ? {
            title: resolveLocalized(doc.seo.title, lang),
            description: resolveLocalized(doc.seo.description, lang),
          }
        : undefined,
    };
  }
}
