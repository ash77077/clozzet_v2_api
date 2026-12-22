import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { MailerService } from '@nestjs-modules/mailer';
import { randomBytes } from 'crypto';
import { Model, Types } from 'mongoose';
import { ShopSubscriber, SubscriberLang } from './schemas/shop-subscriber.schema';
import { ShopCampaign } from './schemas/shop-campaign.schema';
import { ShopProduct } from '../products/schemas/shop-product.schema';
import { ShopCategory } from '../categories/schemas/shop-category.schema';
import { CampaignDto, PreviewDto } from './dto/campaign.dto';
import { SubscribeDto } from './dto/subscribe.dto';

type Lang = SubscriberLang;
type Loc = { hy: string; en?: string; ru?: string } | undefined;

/** Pause between batches so we stay under typical SMTP rate limits. */
const BATCH_SIZE = 20;
const BATCH_PAUSE_MS = 1500;

interface EmailProduct {
  name: string;
  price: number;
  compareAtPrice?: number;
  image?: string;
  url: string;
}

@Injectable()
export class ShopNewsletterService {
  private readonly logger = new Logger(ShopNewsletterService.name);

  constructor(
    @InjectModel(ShopSubscriber.name) private readonly subscriberModel: Model<ShopSubscriber>,
    @InjectModel(ShopCampaign.name) private readonly campaignModel: Model<ShopCampaign>,
    @InjectModel(ShopProduct.name) private readonly productModel: Model<ShopProduct>,
    @InjectModel(ShopCategory.name) private readonly categoryModel: Model<ShopCategory>,
    private readonly mailer: MailerService,
    private readonly config: ConfigService,
  ) {}

  // ─── Public: subscribe / unsubscribe ─────────────────────────────────────

  async subscribe(dto: SubscribeDto): Promise<{ ok: true }> {
    const email = dto.email.trim().toLowerCase();
    const lang: Lang = dto.lang ?? 'hy';
    const existing = await this.subscriberModel.findOne({ email }).exec();
    if (existing) {
      if (existing.status !== 'active') {
        existing.status = 'active';
        existing.unsubscribedAt = undefined;
      }
      existing.lang = lang;
      await existing.save();
    } else {
      await this.subscriberModel.create({
        email,
        lang,
        source: dto.source || 'footer',
        unsubscribeToken: this.newToken(),
      });
    }
    // Same answer whether the address was new or not (no address probing).
    return { ok: true };
  }

  async unsubscribe(token: string): Promise<{ ok: true }> {
    if (!token) throw new BadRequestException('token required');
    const sub = await this.subscriberModel.findOne({ unsubscribeToken: token }).exec();
    if (sub && sub.status !== 'unsubscribed') {
      sub.status = 'unsubscribed';
      sub.unsubscribedAt = new Date();
      await sub.save();
    }
    return { ok: true };
  }

  // ─── Admin: subscribers ──────────────────────────────────────────────────

  async listSubscribers(q?: string, status?: string) {
    const filter: Record<string, unknown> = {};
    if (status === 'active' || status === 'unsubscribed') filter.status = status;
    if (q) filter.email = { $regex: this.escapeRegex(q.trim()), $options: 'i' };
    const [items, active, unsubscribed] = await Promise.all([
      this.subscriberModel
        .find(filter)
        .select('-unsubscribeToken')
        .sort({ createdAt: -1 })
        .limit(2000)
        .lean()
        .exec(),
      this.subscriberModel.countDocuments({ status: 'active' }).exec(),
      this.subscriberModel.countDocuments({ status: 'unsubscribed' }).exec(),
    ]);
    return { items, counts: { active, unsubscribed, total: active + unsubscribed } };
  }

  async addSubscriberByAdmin(email: string, lang: Lang = 'hy') {
    await this.subscribe({ email, lang, source: 'admin' });
    return { ok: true };
  }

  async removeSubscriber(id: string) {
    const res = await this.subscriberModel.findByIdAndDelete(id).exec();
    if (!res) throw new NotFoundException('Subscriber not found');
    return { ok: true };
  }

  async exportSubscribersCsv(): Promise<string> {
    const rows = await this.subscriberModel.find().sort({ createdAt: -1 }).lean().exec();
    const lines = ['email,lang,status,source,subscribedAt,unsubscribedAt'];
    for (const r of rows) {
      lines.push(
        [
          r.email,
          r.lang,
          r.status,
          r.source ?? '',
          r.createdAt ? new Date(r.createdAt).toISOString() : '',
          r.unsubscribedAt ? new Date(r.unsubscribedAt).toISOString() : '',
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(','),
      );
    }
    return lines.join('\n');
  }

  // ─── Admin: campaigns ────────────────────────────────────────────────────

  listCampaigns() {
    return this.campaignModel.find().sort({ createdAt: -1 }).limit(200).lean().exec();
  }

  async getCampaign(id: string) {
    const c = await this.campaignModel.findById(id).lean().exec();
    if (!c) throw new NotFoundException('Campaign not found');
    return c;
  }

  createCampaign(dto: CampaignDto) {
    return this.campaignModel.create(this.toCampaignDoc(dto));
  }

  async updateCampaign(id: string, dto: CampaignDto) {
    const c = await this.campaignModel.findById(id).exec();
    if (!c) throw new NotFoundException('Campaign not found');
    if (c.status !== 'draft') throw new ConflictException('Only drafts can be edited');
    Object.assign(c, this.toCampaignDoc(dto));
    return c.save();
  }

  async deleteCampaign(id: string) {
    const c = await this.campaignModel.findById(id).exec();
    if (!c) throw new NotFoundException('Campaign not found');
    if (c.status === 'sending') throw new ConflictException('Campaign is being sent');
    await c.deleteOne();
    return { ok: true };
  }

  /** Renders the email for the given (unsaved) content and language. */
  async preview(dto: PreviewDto): Promise<{ subject: string; html: string }> {
    const lang = dto.lang ?? 'hy';
    return this.render(this.toCampaignDoc(dto), lang, '#');
  }

  async sendTest(id: string, emails: string[], lang: Lang | 'all' = 'all') {
    const campaign = await this.getCampaign(id);
    const langs: Lang[] = lang === 'all' ? ['hy', 'en', 'ru'] : [lang];
    let sent = 0;
    const errors: string[] = [];
    for (const to of emails) {
      for (const l of langs) {
        const { subject, html } = await this.render(campaign, l, this.unsubscribeUrl(l, 'test'));
        try {
          await this.mailer.sendMail({ to, subject: `[TEST ${l.toUpperCase()}] ${subject}`, html });
          sent++;
        } catch (err) {
          errors.push(`${to}: ${(err as Error).message}`);
        }
      }
    }
    if (!sent && errors.length) throw new BadRequestException(errors.join('; '));
    return { sent, errors };
  }

  /**
   * Starts sending to every active subscriber. Returns right away; the
   * campaign's counters update while the batches go out. A draft can only be
   * sent once (status draft → sending is atomic).
   */
  async sendToAll(id: string) {
    const recipients = await this.subscriberModel.countDocuments({ status: 'active' }).exec();
    if (!recipients) throw new BadRequestException('No active subscribers');
    const campaign = await this.campaignModel
      .findOneAndUpdate(
        { _id: id, status: 'draft' },
        { $set: { status: 'sending', recipientsCount: recipients, sentCount: 0, failedCount: 0 } },
        { new: true },
      )
      .lean()
      .exec();
    if (!campaign) throw new ConflictException('Campaign not found or already sent');
    void this.runSend(campaign as unknown as ShopCampaign);
    return { queued: recipients };
  }

  private async runSend(campaign: ShopCampaign) {
    const id = campaign._id;
    let sent = 0;
    let failed = 0;
    try {
      const subs = await this.subscriberModel.find({ status: 'active' }).lean().exec();
      const cache = new Map<Lang, { subject: string; html: string }>();
      for (let i = 0; i < subs.length; i += BATCH_SIZE) {
        const batch = subs.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (s) => {
            const lang = (s.lang ?? 'hy') as Lang;
            if (!cache.has(lang)) cache.set(lang, await this.render(campaign, lang, '{{UNSUB}}'));
            const tpl = cache.get(lang)!;
            const unsub = this.unsubscribeUrl(lang, s.unsubscribeToken);
            try {
              await this.mailer.sendMail({
                to: s.email,
                subject: tpl.subject,
                html: tpl.html.split('{{UNSUB}}').join(unsub),
                headers: {
                  'List-Unsubscribe': `<${this.apiUnsubscribeUrl(s.unsubscribeToken)}>`,
                  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                },
              });
              sent++;
            } catch (err) {
              failed++;
              this.logger.warn(`Campaign ${id} → ${s.email} failed: ${(err as Error).message}`);
            }
          }),
        );
        await this.campaignModel.updateOne({ _id: id }, { $set: { sentCount: sent, failedCount: failed } }).exec();
        if (i + BATCH_SIZE < subs.length) await new Promise((r) => setTimeout(r, BATCH_PAUSE_MS));
      }
      await this.campaignModel
        .updateOne(
          { _id: id },
          { $set: { status: sent ? 'sent' : 'failed', sentAt: new Date(), sentCount: sent, failedCount: failed } },
        )
        .exec();
    } catch (err) {
      this.logger.error(`Campaign ${id} aborted: ${(err as Error).message}`);
      await this.campaignModel
        .updateOne({ _id: id }, { $set: { status: 'failed', sentCount: sent, failedCount: failed } })
        .exec();
    }
  }

  // ─── Rendering ───────────────────────────────────────────────────────────

  private async render(
    c: Pick<ShopCampaign, 'subject' | 'heading' | 'intro' | 'ctaLabel' | 'productIds'>,
    lang: Lang,
    unsubscribeUrl: string,
  ): Promise<{ subject: string; html: string }> {
    const products = await this.loadProducts(c.productIds ?? [], lang);
    const t = this.copy(lang);
    const subject = this.pick(c.subject, lang) || 'Clozzet';
    const heading = this.pick(c.heading, lang);
    const intro = this.pick(c.intro, lang);
    const cta = this.pick(c.ctaLabel, lang) || t.cta;
    const shopUrl = `${this.frontendBase()}/${lang}/shop`;

    const cards = products
      .map(
        (p) => `
      <td class="col" width="50%" valign="top" style="padding:8px">
        <a href="${this.attr(p.url)}" style="text-decoration:none;color:#111">
          <div style="background:#F1F1F2;border-radius:14px;overflow:hidden">
            ${p.image ? `<img src="${this.attr(p.image)}" alt="${this.attr(p.name)}" width="264" style="display:block;width:100%;height:auto;border:0">` : `<div style="height:200px"></div>`}
          </div>
          <p style="margin:12px 0 2px;font-size:15px;font-weight:600;color:#111">${this.esc(p.name)}</p>
          <p style="margin:0;font-size:15px;font-weight:700;color:#111">${this.money(p.price)}${
            p.compareAtPrice && p.compareAtPrice > p.price
              ? ` <span style="font-weight:400;color:#6B6B70;text-decoration:line-through;font-size:13px">${this.money(p.compareAtPrice)}</span>`
              : ''
          }</p>
        </a>
      </td>`,
      )
      .reduce<string[]>((rows, cell, i) => {
        if (i % 2 === 0) rows.push(cell);
        else rows[rows.length - 1] += cell;
        return rows;
      }, [])
      .map((row) => `<tr>${row}</tr>`)
      .join('');

    const html = `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${this.esc(subject)}</title>
<style>
  @media (max-width:600px){ .col{display:block!important;width:100%!important} .pad{padding:24px 20px!important} }
</style>
</head>
<body style="margin:0;padding:0;background:#F7F7F8;font-family:Inter,Arial,Helvetica,sans-serif;color:#111">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#F7F7F8;padding:24px 0">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:600px;background:#fff;border-radius:20px;overflow:hidden">
        <tr><td class="pad" style="padding:28px 40px;border-bottom:1px solid #E8E8EA">
          <a href="${this.attr(shopUrl)}" style="font-size:24px;font-weight:800;letter-spacing:.01em;color:#111;text-decoration:none">CLOZZET</a>
        </td></tr>
        <tr><td class="pad" style="padding:36px 40px 8px">
          ${heading ? `<h1 style="margin:0 0 14px;font-size:28px;line-height:1.2;font-weight:800;color:#111">${this.esc(heading)}</h1>` : ''}
          ${intro ? `<p style="margin:0;font-size:15px;line-height:1.65;color:#3d3d40">${this.esc(intro).replace(/\n/g, '<br>')}</p>` : ''}
        </td></tr>
        ${cards ? `<tr><td style="padding:16px 32px 8px"><table width="100%" cellpadding="0" cellspacing="0" role="presentation">${cards}</table></td></tr>` : ''}
        <tr><td class="pad" align="center" style="padding:24px 40px 40px">
          <a href="${this.attr(shopUrl)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:15px;font-weight:700;padding:16px 32px;border-radius:12px">${this.esc(cta)}</a>
        </td></tr>
        <tr><td class="pad" style="padding:24px 40px;background:#F7F7F8;border-top:1px solid #E8E8EA;font-size:12px;line-height:1.6;color:#6B6B70" align="center">
          ${this.esc(t.footer)}<br>
          <a href="${this.attr(unsubscribeUrl)}" style="color:#6B6B70;text-decoration:underline">${this.esc(t.unsubscribe)}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
    return { subject, html };
  }

  private async loadProducts(ids: Types.ObjectId[] | string[], lang: Lang): Promise<EmailProduct[]> {
    if (!ids?.length) return [];
    const docs = await this.productModel.find({ _id: { $in: ids } }).lean().exec();
    const catIds = [...new Set(docs.map((d) => String(d.categoryId)))];
    const cats = await this.categoryModel.find({ _id: { $in: catIds } }).lean().exec();
    const catSlug = new Map<string, Loc>(cats.map((c) => [String(c._id), c.slug as Loc] as [string, Loc]));
    const order = new Map<string, number>((ids as unknown[]).map((id, i) => [String(id), i] as [string, number]));
    return docs
      .sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0))
      .map((d) => {
        const color = (d.colors ?? [])[0] as any;
        const img: string | undefined = color?.images?.[0]?.url ?? color?.image?.url;
        const cs = this.pick(catSlug.get(String(d.categoryId)), lang) || 'catalog';
        const ps = this.pick(d.slug as Loc, lang);
        return {
          name: this.pick(d.name as Loc, lang),
          price: d.price,
          compareAtPrice: (d as any).compareAtPrice,
          image: img ? this.emailImage(img) : undefined,
          url: `${this.frontendBase()}/${lang}/shop/${encodeURIComponent(cs)}/${encodeURIComponent(ps)}`,
        };
      });
  }

  private copy(lang: Lang) {
    return {
      hy: {
        cta: 'Դիտել խանութը',
        footer: 'Դուք ստանում եք այս նամակը, քանի որ բաժանորդագրվել եք Clozzet-ի նորություններին։',
        unsubscribe: 'Ապաբաժանորդագրվել',
      },
      en: {
        cta: 'Visit the shop',
        footer: 'You are receiving this email because you subscribed to Clozzet news.',
        unsubscribe: 'Unsubscribe',
      },
      ru: {
        cta: 'Перейти в магазин',
        footer: 'Вы получили это письмо, потому что подписались на новости Clozzet.',
        unsubscribe: 'Отписаться',
      },
    }[lang];
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private toCampaignDoc(dto: CampaignDto) {
    return {
      subject: dto.subject,
      heading: dto.heading ?? { hy: '' },
      intro: dto.intro ?? { hy: '' },
      ctaLabel: dto.ctaLabel ?? { hy: '' },
      productIds: (dto.productIds ?? []).map((id) => new Types.ObjectId(id)),
    } as any;
  }

  private frontendBase(): string {
    return (this.config.get<string>('SHOP_FRONTEND_BASE_URL') || 'https://clozzet.am').replace(/\/+$/, '');
  }

  private unsubscribeUrl(lang: Lang, token: string): string {
    return `${this.frontendBase()}/${lang}/shop/unsubscribe?token=${encodeURIComponent(token)}`;
  }

  private apiUnsubscribeUrl(token: string): string {
    return `${this.frontendBase()}/api/shop/newsletter/unsubscribe?token=${encodeURIComponent(token)}`;
  }

  /** Smaller, email-friendly Cloudinary rendition when possible. */
  private emailImage(url: string): string {
    return url.includes('/res.cloudinary.com/') && url.includes('/upload/')
      ? url.replace('/upload/', '/upload/w_600,h_600,c_pad,b_rgb:F1F1F2,f_jpg,q_auto/')
      : url;
  }

  private pick(v: Loc, lang: Lang): string {
    if (!v) return '';
    return (v[lang] || v.hy || '').trim();
  }

  private money(n: number): string {
    return `${String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ֏`;
  }

  private esc(s: string): string {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  private attr(s: string): string {
    return this.esc(s).replace(/"/g, '&quot;');
  }

  private escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private newToken(): string {
    return randomBytes(24).toString('hex');
  }
}
