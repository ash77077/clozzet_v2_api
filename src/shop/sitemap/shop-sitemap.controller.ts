import { Controller, Get, Header, Res } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Response } from 'express';
import { Model } from 'mongoose';

import { ShopCategory } from '../categories/schemas/shop-category.schema';
import { ShopProduct } from '../products/schemas/shop-product.schema';
import { ShopPage } from '../pages/schemas/shop-page.schema';

const BASE_URL = 'https://clozzet.am';
const LANGS = ['hy', 'en', 'ru'] as const;
type Lang = (typeof LANGS)[number];

/** Public corporate pages ('' = the Shop / Corporate split landing page). */
const CORPORATE_PATHS = [
  '/',
  '/corporate',
  '/about',
  '/services',
  '/services/bulk-orders',
  '/services/design',
  '/services/embroidery',
  '/services/printing',
  '/portfolio',
  '/contact',
  '/privacy',
  '/terms',
  '/cookies',
];

interface UrlEntry {
  /** Fully qualified canonical URL for the primary (Armenian) language. */
  loc: string;
  /** ISO 8601 last-modified timestamp. */
  lastmod?: string;
  /** Per-language alternates. Keys are IETF language tags. */
  alternates: Partial<Record<Lang, string>>;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pickLocalizedSlug(
  slug: { hy?: string; en?: string; ru?: string } | undefined,
  lang: Lang,
): string {
  if (!slug) return '';
  return (slug as any)[lang] || slug.hy || '';
}

@Controller('sitemap.xml')
export class ShopSitemapController {
  constructor(
    @InjectModel(ShopCategory.name)
    private readonly categoryModel: Model<ShopCategory>,
    @InjectModel(ShopProduct.name)
    private readonly productModel: Model<ShopProduct>,
    @InjectModel(ShopPage.name)
    private readonly pageModel: Model<ShopPage>,
  ) {}

  @Get()
  @Header('Content-Type', 'application/xml; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=3600')
  async getSitemap(@Res() res: Response): Promise<void> {
    const entries: UrlEntry[] = [];

    // 0. Corporate site + the split landing page. nginx sends /sitemap.xml to
    //    this API, so these must be listed here too (single-language URLs).
    for (const path of CORPORATE_PATHS) {
      entries.push({ loc: `${BASE_URL}${path}`, alternates: {} });
    }

    // 1. Shop home — one entry (hy primary, alternates for en/ru + x-default)
    entries.push({
      loc: `${BASE_URL}/hy/shop`,
      alternates: {
        hy: `${BASE_URL}/hy/shop`,
        en: `${BASE_URL}/en/shop`,
        ru: `${BASE_URL}/ru/shop`,
      },
    });

    // 2. Active categories
    const categories = await this.categoryModel
      .find({ isActive: true })
      .select('slug updatedAt')
      .lean()
      .exec();
    for (const cat of categories) {
      const hySlug = pickLocalizedSlug(cat.slug as any, 'hy');
      if (!hySlug) continue;
      entries.push({
        loc: `${BASE_URL}/hy/shop/${hySlug}`,
        lastmod: (cat as any).updatedAt
          ? new Date((cat as any).updatedAt).toISOString()
          : undefined,
        alternates: {
          hy: `${BASE_URL}/hy/shop/${hySlug}`,
          en: `${BASE_URL}/en/shop/${pickLocalizedSlug(cat.slug as any, 'en')}`,
          ru: `${BASE_URL}/ru/shop/${pickLocalizedSlug(cat.slug as any, 'ru')}`,
        },
      });
    }

    // 3. Active products (need the parent category slug for the URL)
    const products = await this.productModel
      .find({ status: 'active' })
      .select('slug categoryId updatedAt')
      .lean()
      .exec();
    const catById = new Map<string, any>();
    for (const cat of categories) {
      catById.set(String((cat as any)._id), cat);
    }
    for (const p of products) {
      const parent = catById.get(String((p as any).categoryId));
      if (!parent) continue;
      const hyCat = pickLocalizedSlug(parent.slug, 'hy');
      const hySlug = pickLocalizedSlug(p.slug as any, 'hy');
      if (!hyCat || !hySlug) continue;
      entries.push({
        loc: `${BASE_URL}/hy/shop/${hyCat}/${hySlug}`,
        lastmod: (p as any).updatedAt
          ? new Date((p as any).updatedAt).toISOString()
          : undefined,
        alternates: {
          hy: `${BASE_URL}/hy/shop/${hyCat}/${hySlug}`,
          en: `${BASE_URL}/en/shop/${pickLocalizedSlug(parent.slug, 'en')}/${pickLocalizedSlug(p.slug as any, 'en')}`,
          ru: `${BASE_URL}/ru/shop/${pickLocalizedSlug(parent.slug, 'ru')}/${pickLocalizedSlug(p.slug as any, 'ru')}`,
        },
      });
    }

    // 4. Active content pages
    const pages = await this.pageModel
      .find({ isActive: true })
      .select('slug updatedAt')
      .lean()
      .exec();
    for (const page of pages) {
      const slug = (page as any).slug;
      if (!slug) continue;
      entries.push({
        loc: `${BASE_URL}/hy/shop/page/${slug}`,
        lastmod: (page as any).updatedAt
          ? new Date((page as any).updatedAt).toISOString()
          : undefined,
        alternates: {
          hy: `${BASE_URL}/hy/shop/page/${slug}`,
          en: `${BASE_URL}/en/shop/page/${slug}`,
          ru: `${BASE_URL}/ru/shop/page/${slug}`,
        },
      });
    }

    const xml = this.serialize(entries);
    res.send(xml);
  }

  private serialize(entries: UrlEntry[]): string {
    const lines: string[] = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    );

    for (const entry of entries) {
      lines.push('  <url>');
      lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
      if (entry.lastmod) {
        lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
      }
      for (const lang of LANGS) {
        const href = entry.alternates[lang];
        if (!href) continue;
        lines.push(
          `    <xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(href)}" />`,
        );
      }
      // x-default always points to the Armenian URL (shop entries only).
      if (entry.alternates.hy) {
        lines.push(
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(entry.alternates.hy)}" />`,
        );
      }
      lines.push('  </url>');
    }

    lines.push('</urlset>');
    return lines.join('\n');
  }
}
