import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { ShopProduct } from './schemas/shop-product.schema';
import { ShopCategory } from '../categories/schemas/shop-category.schema';
import { CreateProductDto, ProductVariantDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import {
  computeAvailability,
  generateSku,
  generateSlug,
  resolveLocalized,
} from './shop-products.helpers';

type LocalizedString = { hy: string; en?: string; ru?: string };

export interface FindPublicQuery {
  lang: string;
  category?: string;
  size?: string;
  color?: string;
  availability?: 'in_stock' | 'made_to_order' | 'sold_out';
  minPrice?: number;
  maxPrice?: number;
  sort?: 'newest' | 'price_asc' | 'price_desc';
  page?: number;
  limit?: number;
  search?: string;
  isNew?: boolean;
}

const PUBLIC_DEFAULT_LIMIT = 24;
const PUBLIC_MAX_LIMIT = 60;
const SUPPORTED_LANGS = new Set(['hy', 'en', 'ru']);

@Injectable()
export class ShopProductsService {
  constructor(
    @InjectModel(ShopProduct.name)
    private readonly productModel: Model<ShopProduct>,
    @InjectModel(ShopCategory.name)
    private readonly categoryModel: Model<ShopCategory>,
  ) {}

  // ------------------- Public -------------------

  async findPublic(query: FindPublicQuery): Promise<{
    items: any[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const lang = SUPPORTED_LANGS.has(query.lang) ? query.lang : 'hy';
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(
      PUBLIC_MAX_LIMIT,
      Math.max(1, Number(query.limit) || PUBLIC_DEFAULT_LIMIT),
    );

    const filter: FilterQuery<ShopProduct> = { status: 'active' };

    if (query.category) {
      const cat = await this.resolveCategoryId(query.category);
      if (!cat) {
        return { items: [], total: 0, page, limit, totalPages: 0 };
      }
      filter.categoryId = cat;
    }

    if (query.size) filter.sizes = query.size;
    if (query.color) filter['colors.key'] = query.color;

    if (query.isNew) filter.isNew = true;

    // Free-text search across localised `name` fields. We use a case-
    // insensitive regex so partial matches work; a full text index would be
    // the next step if this becomes a hot path.
    if (query.search && query.search.trim()) {
      const escaped = query.search
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [
        { 'name.hy': rx },
        { 'name.en': rx },
        { 'name.ru': rx },
        { tags: rx },
      ];
    }

    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      filter.price = {};
      if (query.minPrice !== undefined) filter.price.$gte = Number(query.minPrice);
      if (query.maxPrice !== undefined) filter.price.$lte = Number(query.maxPrice);
    }

    // Availability pre-filter at the variant level. For 'in_stock' we require
    // at least one active variant with stock > 0. For other states, we match
    // via the whenOutOfStock + stock=0 combination.
    if (query.availability === 'in_stock') {
      filter.variants = {
        $elemMatch: { isActive: true, stock: { $gt: 0 } },
      };
    } else if (query.availability === 'made_to_order') {
      filter.variants = {
        $elemMatch: { isActive: true, stock: 0, whenOutOfStock: 'made_to_order' },
      };
    } else if (query.availability === 'sold_out') {
      // All active variants have stock=0 and whenOutOfStock='sold_out'.
      filter.$nor = [
        { variants: { $elemMatch: { isActive: true, stock: { $gt: 0 } } } },
        {
          variants: {
            $elemMatch: { isActive: true, stock: 0, whenOutOfStock: 'made_to_order' },
          },
        },
      ];
    }

    const sort: Record<string, 1 | -1> =
      query.sort === 'price_asc'
        ? { price: 1, _id: 1 }
        : query.sort === 'price_desc'
          ? { price: -1, _id: 1 }
          : { createdAt: -1, _id: -1 };

    const [docs, total] = await Promise.all([
      this.productModel
        .find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.productModel.countDocuments(filter).exec(),
    ]);

    // Pre-fetch the referenced categories so each card can link to its
    // *own* category slug (needed by the home-page "new arrivals" grid
    // where products cross categories).
    const productCategoryIds = Array.from(
      new Set(docs.map((d) => String(d.categoryId)).filter(Boolean)),
    );
    const productCategories = productCategoryIds.length
      ? await this.categoryModel
          .find({ _id: { $in: productCategoryIds } })
          .lean()
          .exec()
      : [];
    const catSlugById = new Map<string, any>(
      productCategories.map((c) => [String(c._id), c.slug]),
    );

    const items = docs.map((doc) => {
      const card = this.localizeProductCard(doc, lang);
      const catSlug = catSlugById.get(String(doc.categoryId));
      if (catSlug) {
        card.categorySlug = resolveLocalized(catSlug, lang);
      }
      return card;
    });

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findBySlugPublic(slug: string, lang: string): Promise<any> {
    const normalizedLang = SUPPORTED_LANGS.has(lang) ? lang : 'hy';

    const doc = await this.productModel
      .findOne({
        status: 'active',
        $or: [{ 'slug.hy': slug }, { 'slug.en': slug }, { 'slug.ru': slug }],
      })
      .lean()
      .exec();

    if (!doc) throw new NotFoundException('Product not found');

    const related = doc.relatedProductIds?.length
      ? await this.productModel
          .find({
            _id: { $in: doc.relatedProductIds, $ne: doc._id },
            status: 'active',
          })
          .limit(4)
          .lean()
          .exec()
      : [];

    const category = await this.categoryModel
      .findById(doc.categoryId)
      .lean()
      .exec();

    // Pre-fetch categories for related products so the storefront card can
    // route to the correct category slug without an N+1 round trip.
    const relatedCategoryIds = Array.from(
      new Set(related.map((r) => String(r.categoryId)).filter(Boolean)),
    );
    const relatedCategories = relatedCategoryIds.length
      ? await this.categoryModel.find({ _id: { $in: relatedCategoryIds } }).lean().exec()
      : [];
    const catById = new Map<string, any>(
      relatedCategories.map((c) => [String(c._id), c]),
    );

    return {
      ...this.localizeProductDetail(doc, normalizedLang),
      category: category
        ? {
            _id: String(category._id),
            name: category.name,
            slug: category.slug,
          }
        : undefined,
      relatedProducts: related.map((r) => {
        const cat = catById.get(String(r.categoryId));
        return {
          ...this.relatedProductCard(r),
          categorySlug: cat?.slug,
        };
      }),
      // kept for backwards compatibility with the pre-storefront shape
      related: related.map((r) => this.localizeProductCard(r, normalizedLang)),
    };
  }

  // Related products are rendered through the storefront's product card
  // component, which expects localised objects (not pre-resolved strings).
  private relatedProductCard(doc: any): any {
    const variants = Array.isArray(doc.variants) ? doc.variants : [];
    const hasStock = variants.some((v: any) => v.isActive && v.stock > 0);
    const minPrice = doc.price;

    return {
      id: String(doc._id),
      _id: doc._id,
      name: doc.name,
      slug: doc.slug,
      categoryId: doc.categoryId,
      price: doc.price,
      compareAtPrice: doc.compareAtPrice,
      status: doc.status,
      isNew: doc.isNew,
      minPrice,
      hasStock,
      madeToOrderDays: doc.madeToOrderDays,
      colors: (doc.colors ?? []).map((c: any) => ({
        key: c.key,
        name: c.name,
        hex: c.hex,
        images: (c.images ?? []).map((img: any) => ({
          url: img.url,
          publicId: img.publicId,
          width: img.width,
          height: img.height,
          alt: img.alt,
        })),
      })),
      sizes: doc.sizes ?? [],
      variants: variants.map((v: any) => ({
        sku: v.sku,
        colorKey: v.colorKey,
        size: v.size,
        stock: v.stock,
        whenOutOfStock: v.whenOutOfStock,
        isActive: v.isActive,
        availability: computeAvailability(v.stock, v.whenOutOfStock),
      })),
    };
  }

  // ------------------- Admin -------------------

  async findAllAdmin(query: {
    search?: string;
    status?: string;
    category?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: ShopProduct[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));

    const filter: FilterQuery<ShopProduct> = {};
    if (query.status) filter.status = query.status;
    if (query.category && Types.ObjectId.isValid(query.category)) {
      filter.categoryId = new Types.ObjectId(query.category);
    }
    if (query.search) {
      const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(safe, 'i');
      filter.$or = [
        { 'name.hy': rx },
        { 'name.en': rx },
        { 'name.ru': rx },
        { 'slug.hy': rx },
        { 'slug.en': rx },
        { 'variants.sku': rx },
      ];
    }

    const [items, total] = await Promise.all([
      this.productModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.productModel.countDocuments(filter).exec(),
    ]);

    return { items, total, page, limit };
  }

  async findById(id: string): Promise<ShopProduct> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid product id');
    }
    const doc = await this.productModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Product not found');
    return doc;
  }

  async create(dto: CreateProductDto): Promise<ShopProduct> {
    await this.assertCategoryExists(dto.categoryId);

    const slug = this.ensureSlugs(dto.slug, dto.name);
    await this.assertSlugUnique(slug);

    const category = await this.categoryModel.findById(dto.categoryId).lean().exec();
    if (!category) throw new BadRequestException('Category not found');

    const variants = this.ensureVariants(
      dto.variants ?? this.generateVariantsMatrix(dto),
      category.slug?.en || category.slug?.hy || 'cat',
      slug.en || slug.hy,
    );

    await this.assertVariantSkusUnique(variants.map((v) => v.sku));

    const created = await this.productModel.create({
      name: dto.name,
      slug,
      description: dto.description,
      composition: dto.composition,
      care: dto.care,
      categoryId: new Types.ObjectId(dto.categoryId),
      price: dto.price,
      compareAtPrice: dto.compareAtPrice,
      status: dto.status ?? 'draft',
      isNew: dto.isNew ?? false,
      sortOrder: dto.sortOrder ?? 0,
      tags: dto.tags ?? [],
      colors: dto.colors.map((c) => ({ ...c, images: c.images ?? [] })),
      sizes: dto.sizes,
      variants,
      madeToOrderDays: dto.madeToOrderDays ?? 14,
      relatedProductIds: (dto.relatedProductIds ?? []).map((id) => new Types.ObjectId(id)),
      seo: dto.seo,
    });

    return created;
  }

  async update(id: string, dto: UpdateProductDto): Promise<ShopProduct> {
    const existing = await this.findById(id);

    if (dto.categoryId) {
      await this.assertCategoryExists(dto.categoryId);
    }

    const slug = dto.slug
      ? this.ensureSlugs(dto.slug, dto.name ?? existing.name)
      : existing.slug;

    if (dto.slug) {
      await this.assertSlugUnique(slug, id);
    }

    const update: any = { ...dto, slug };

    if (dto.variants) {
      const categoryId = dto.categoryId || String(existing.categoryId);
      const category = await this.categoryModel.findById(categoryId).lean().exec();
      const catSlug = category?.slug?.en || category?.slug?.hy || 'cat';
      const prodSlug = slug.en || slug.hy;
      const variants = this.ensureVariants(dto.variants, catSlug, prodSlug);
      await this.assertVariantSkusUnique(
        variants.map((v) => v.sku),
        id,
      );
      update.variants = variants;
    }

    if (dto.categoryId) update.categoryId = new Types.ObjectId(dto.categoryId);
    if (dto.relatedProductIds) {
      update.relatedProductIds = dto.relatedProductIds.map((rid) => new Types.ObjectId(rid));
    }
    if (dto.colors) {
      update.colors = dto.colors.map((c) => ({ ...c, images: c.images ?? [] }));
    }

    const updated = await this.productModel
      .findByIdAndUpdate(id, update, { new: true })
      .exec();
    if (!updated) throw new NotFoundException('Product not found');
    return updated;
  }

  async duplicate(id: string): Promise<ShopProduct> {
    const src = await this.findById(id);

    const baseName: LocalizedString = {
      hy: `Copy of ${src.name?.hy ?? ''}`.trim(),
    };
    if (src.name?.en) baseName.en = `Copy of ${src.name.en}`;
    if (src.name?.ru) baseName.ru = `Copy of ${src.name.ru}`;

    const slug = this.ensureSlugs(undefined, baseName);
    const uniqueSlug = await this.makeSlugUnique(slug);

    const category = await this.categoryModel.findById(src.categoryId).lean().exec();
    const catSlug = category?.slug?.en || category?.slug?.hy || 'cat';
    const prodSlug = uniqueSlug.en || uniqueSlug.hy;

    const newVariants = src.variants.map((v) => ({
      sku: generateSku(catSlug, prodSlug, v.colorKey, v.size),
      colorKey: v.colorKey,
      size: v.size,
      stock: 0,
      whenOutOfStock: v.whenOutOfStock,
      isActive: v.isActive,
    }));

    const created = await this.productModel.create({
      name: baseName,
      slug: uniqueSlug,
      description: src.description,
      composition: src.composition,
      care: src.care,
      categoryId: src.categoryId,
      price: src.price,
      compareAtPrice: src.compareAtPrice,
      status: 'draft',
      isNew: false,
      sortOrder: 0,
      tags: [...(src.tags ?? [])],
      colors: src.colors.map((c) => ({
        key: c.key,
        name: c.name,
        hex: c.hex,
        images: [...(c.images ?? [])],
      })),
      sizes: [...src.sizes],
      variants: newVariants,
      madeToOrderDays: src.madeToOrderDays,
      relatedProductIds: [],
      seo: src.seo,
    });

    return created;
  }

  async bulkUpdateStatus(
    ids: string[],
    status: 'draft' | 'active' | 'hidden',
  ): Promise<{ modifiedCount: number }> {
    const objectIds = ids.map((id) => new Types.ObjectId(id));
    const result = await this.productModel
      .updateMany({ _id: { $in: objectIds } }, { $set: { status } })
      .exec();
    return { modifiedCount: result.modifiedCount };
  }

  async bulkUpdateStock(
    updates: { sku: string; stock: number }[],
  ): Promise<{ modifiedCount: number; notFoundSkus: string[] }> {
    let modified = 0;
    const notFound: string[] = [];

    for (const { sku, stock } of updates) {
      const result = await this.productModel
        .updateOne(
          { 'variants.sku': sku },
          { $set: { 'variants.$.stock': stock } },
        )
        .exec();
      if (result.matchedCount === 0) notFound.push(sku);
      else modified += result.modifiedCount;
    }

    return { modifiedCount: modified, notFoundSkus: notFound };
  }

  async delete(id: string): Promise<{ success: true }> {
    const existing = await this.findById(id);
    await this.productModel.findByIdAndDelete(existing._id).exec();
    return { success: true };
  }

  // ---------------- helpers ----------------

  private async assertCategoryExists(categoryId: string): Promise<void> {
    if (!Types.ObjectId.isValid(categoryId)) {
      throw new BadRequestException('Invalid categoryId');
    }
    const exists = await this.categoryModel.findById(categoryId).select('_id').lean().exec();
    if (!exists) throw new BadRequestException('Category not found');
  }

  private async resolveCategoryId(category: string): Promise<Types.ObjectId | null> {
    if (Types.ObjectId.isValid(category)) {
      return new Types.ObjectId(category);
    }
    const doc = await this.categoryModel
      .findOne({
        $or: [
          { 'slug.hy': category },
          { 'slug.en': category },
          { 'slug.ru': category },
        ],
      })
      .select('_id')
      .lean()
      .exec();
    return doc ? (doc._id as Types.ObjectId) : null;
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

    const conflict = await this.productModel.findOne(query).select('_id').lean().exec();
    if (conflict) {
      throw new ConflictException('A product with one of these slugs already exists');
    }
  }

  private async makeSlugUnique(slug: LocalizedString): Promise<LocalizedString> {
    let attempt = 1;
    let candidate: LocalizedString = { ...slug };
    // Simple suffix loop to avoid collisions during duplicate().
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const or: any[] = [{ 'slug.hy': candidate.hy }];
      if (candidate.en) or.push({ 'slug.en': candidate.en });
      if (candidate.ru) or.push({ 'slug.ru': candidate.ru });
      const hit = await this.productModel.findOne({ $or: or }).select('_id').lean().exec();
      if (!hit) return candidate;
      attempt++;
      candidate = {
        hy: `${slug.hy}-${attempt}`,
        ...(slug.en ? { en: `${slug.en}-${attempt}` } : {}),
        ...(slug.ru ? { ru: `${slug.ru}-${attempt}` } : {}),
      };
      if (attempt > 50) {
        throw new ConflictException('Could not generate unique slug for duplicate');
      }
    }
  }

  private generateVariantsMatrix(dto: CreateProductDto): ProductVariantDto[] {
    const result: ProductVariantDto[] = [];
    for (const color of dto.colors) {
      for (const size of dto.sizes) {
        result.push({
          colorKey: color.key,
          size,
          stock: 0,
          whenOutOfStock: 'sold_out',
          isActive: true,
        });
      }
    }
    return result;
  }

  private ensureVariants(
    variants: ProductVariantDto[],
    catSlug: string,
    prodSlug: string,
  ): any[] {
    const seen = new Set<string>();
    return variants.map((v) => {
      const sku = v.sku?.trim() || generateSku(catSlug, prodSlug, v.colorKey, v.size);
      if (seen.has(sku)) {
        throw new ConflictException(`Duplicate SKU in request: ${sku}`);
      }
      seen.add(sku);
      return {
        sku,
        colorKey: v.colorKey,
        size: v.size,
        stock: v.stock ?? 0,
        whenOutOfStock: v.whenOutOfStock ?? 'sold_out',
        isActive: v.isActive ?? true,
      };
    });
  }

  private async assertVariantSkusUnique(
    skus: string[],
    excludeId?: string,
  ): Promise<void> {
    if (skus.length === 0) return;
    const query: any = { 'variants.sku': { $in: skus } };
    if (excludeId) query._id = { $ne: new Types.ObjectId(excludeId) };

    const conflict = await this.productModel.findOne(query).select('_id variants.sku').lean().exec();
    if (conflict) {
      throw new ConflictException('One or more variant SKUs already exist on another product');
    }
  }

  private localizeProductCard(doc: any, lang: string): any {
    const variants = Array.isArray(doc.variants) ? doc.variants : [];
    const hasStock = variants.some((v: any) => v.isActive && v.stock > 0);
    const activePrices = [doc.price];
    const minPrice = Math.min(...activePrices.filter((p: any) => typeof p === 'number'));

    const firstColor = Array.isArray(doc.colors) ? doc.colors[0] : undefined;
    const previewImage = firstColor?.images?.[0];

    return {
      id: String(doc._id),
      _id: doc._id,
      name: resolveLocalized(doc.name, lang),
      slug: resolveLocalized(doc.slug, lang),
      price: doc.price,
      compareAtPrice: doc.compareAtPrice,
      minPrice,
      hasStock,
      isNew: doc.isNew,
      status: doc.status,
      categoryId: doc.categoryId,
      madeToOrderDays: doc.madeToOrderDays,
      colors: (doc.colors ?? []).map((c: any) => ({
        key: c.key,
        name: resolveLocalized(c.name, lang),
        hex: c.hex,
        image: c.images?.[0]
          ? {
              url: c.images[0].url,
              publicId: c.images[0].publicId,
              width: c.images[0].width,
              height: c.images[0].height,
              alt: resolveLocalized(c.images[0].alt, lang),
            }
          : undefined,
      })),
      sizes: doc.sizes ?? [],
      previewImage: previewImage
        ? {
            url: previewImage.url,
            publicId: previewImage.publicId,
            width: previewImage.width,
            height: previewImage.height,
            alt: resolveLocalized(previewImage.alt, lang),
          }
        : undefined,
    };
  }

  private localizeProductDetail(doc: any, lang: string): any {
    const variants = (doc.variants ?? []).map((v: any) => ({
      sku: v.sku,
      colorKey: v.colorKey,
      size: v.size,
      stock: v.stock,
      whenOutOfStock: v.whenOutOfStock,
      isActive: v.isActive,
      availability: computeAvailability(v.stock, v.whenOutOfStock),
    }));

    const hasStock = variants.some((v: any) => v.isActive && v.stock > 0);
    const minPrice = doc.price;

    // NOTE: the storefront product page needs the raw localised objects for
    // hreflang alternates, canonical URLs and category-slug validation.
    return {
      id: String(doc._id),
      _id: doc._id,
      name: doc.name,
      slug: doc.slug,
      description: doc.description,
      composition: doc.composition,
      care: doc.care,
      categoryId: doc.categoryId,
      price: doc.price,
      compareAtPrice: doc.compareAtPrice,
      minPrice,
      hasStock,
      status: doc.status,
      isNew: doc.isNew,
      tags: doc.tags ?? [],
      madeToOrderDays: doc.madeToOrderDays,
      colors: (doc.colors ?? []).map((c: any) => ({
        key: c.key,
        name: c.name,
        hex: c.hex,
        images: (c.images ?? []).map((img: any) => ({
          url: img.url,
          publicId: img.publicId,
          width: img.width,
          height: img.height,
          alt: img.alt,
        })),
      })),
      sizes: doc.sizes ?? [],
      variants,
      seo: doc.seo,
    };
  }
}
