import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MailerService } from '@nestjs-modules/mailer';
import axios from 'axios';
import { ShopOrder } from '../shop-orders/schemas/shop-order.schema';
import { ShopSettings } from '../settings/schemas/shop-settings.schema';

type Lang = 'hy' | 'en' | 'ru';

/**
 * Fire-and-forget notifications for order lifecycle events. All transport
 * failures are logged and swallowed — a notification error must never break
 * an order status update.
 */
@Injectable()
export class ShopNotificationsService {
  private readonly logger = new Logger(ShopNotificationsService.name);

  constructor(
    private readonly mailer: MailerService,
    private readonly config: ConfigService,
    @InjectModel(ShopSettings.name)
    private readonly settingsModel: Model<ShopSettings>,
  ) {}

  // ─── Staff notifications ──────────────────────────────────────────────────

  async notifyOrderPaid(order: ShopOrder): Promise<void> {
    try {
      const settings = await this.settingsModel.findOne({ key: 'global' }).lean().exec();
      const emails = settings?.notifications?.emails ?? [];
      const chatIds = settings?.notifications?.telegramChatIds ?? [];

      const firstName = order?.contact?.firstName ?? '';
      const lastName = order?.contact?.lastName ?? '';
      const email = order?.contact?.email ?? '';
      const total = typeof order?.total === 'number' ? order.total : 0;

      const subject = `New order paid: ${order.orderNumber}`;
      const body =
        `Order ${order.orderNumber} has been paid. ` +
        `Total: ${total} AMD. ` +
        `Customer: ${firstName} ${lastName} (${email}).`;

      await Promise.allSettled([
        ...emails.map((to) => this.sendEmail(to, subject, body)),
        ...chatIds.map((chatId) => this.sendTelegram(chatId, body)),
      ]);

      // Also send confirmation to the customer.
      await this.notifyCustomerPaid(order);
    } catch (err) {
      this.logger.warn(
        `notifyOrderPaid failed for ${order?.orderNumber}: ${(err as Error).message}`,
      );
    }
  }

  // ─── Customer notifications ───────────────────────────────────────────────

  async notifyCustomerPaid(order: ShopOrder): Promise<void> {
    const to = order?.contact?.email;
    if (!to) return;
    const lang = this.normalizeLang((order as any).lang);
    const { subject, html } = this.buildPaidEmail(order, lang);
    await this.sendEmail(to, subject, undefined, html);
  }

  async notifyCustomerShipped(order: ShopOrder): Promise<void> {
    const to = order?.contact?.email;
    if (!to) return;
    const lang = this.normalizeLang((order as any).lang);
    const { subject, html } = this.buildShippedEmail(order, lang);
    await this.sendEmail(to, subject, undefined, html);
  }

  async notifyCustomerReadyForPickup(order: ShopOrder): Promise<void> {
    const to = order?.contact?.email;
    if (!to) return;
    const lang = this.normalizeLang((order as any).lang);
    const { subject, html } = this.buildReadyForPickupEmail(order, lang);
    await this.sendEmail(to, subject, undefined, html);
  }

  // ─── Email templates ──────────────────────────────────────────────────────

  private buildPaidEmail(order: ShopOrder, lang: Lang): { subject: string; html: string } {
    const strings: Record<Lang, { subject: string; heading: string; intro: string; itemsHeader: string; total: string; footer: string }> = {
      hy: {
        subject: `Ձեր պատվերը հաստատված է — ${order.orderNumber}`,
        heading: 'Շնորհակալություն Ձեր պատվերի համար!',
        intro: `Մենք ստացանք Ձեր պատվերը <strong>${order.orderNumber}</strong>: Ձեր ապրանքները պատրաստ կլինեն շուտով:`,
        itemsHeader: 'Ապրանքներ',
        total: 'Ընդամենը',
        footer: 'Ողջույններով,<br>Clozzet թիմը',
      },
      en: {
        subject: `Your order is confirmed — ${order.orderNumber}`,
        heading: 'Thank you for your order!',
        intro: `We received your order <strong>${order.orderNumber}</strong>. Your items will be ready soon.`,
        itemsHeader: 'Items',
        total: 'Total',
        footer: 'Best regards,<br>The Clozzet Team',
      },
      ru: {
        subject: `Ваш заказ подтверждён — ${order.orderNumber}`,
        heading: 'Спасибо за ваш заказ!',
        intro: `Мы получили ваш заказ <strong>${order.orderNumber}</strong>. Ваши товары скоро будут готовы.`,
        itemsHeader: 'Товары',
        total: 'Итого',
        footer: 'С уважением,<br>Команда Clozzet',
      },
    };
    const t = strings[lang];
    return { subject: t.subject, html: this.wrapTemplate(t.heading, `<p>${t.intro}</p>${this.buildLinesTable(order, t.itemsHeader, t.total)}<p>${t.footer}</p>`) };
  }

  private buildShippedEmail(order: ShopOrder, lang: Lang): { subject: string; html: string } {
    const strings: Record<Lang, { subject: string; heading: string; body: string; footer: string }> = {
      hy: {
        subject: `Ձեր պատվերն ուղարկված է — ${order.orderNumber}`,
        heading: 'Ձեր պատվերն ուղարկված է!',
        body: `Ձեր պատվերը <strong>${order.orderNumber}</strong> ուղարկված է: Հետևեք ձեր առաքումին:`,
        footer: 'Ողջույններով,<br>Clozzet թիմը',
      },
      en: {
        subject: `Your order has shipped — ${order.orderNumber}`,
        heading: 'Your order is on its way!',
        body: `Your order <strong>${order.orderNumber}</strong> has been shipped. Track your delivery for updates.`,
        footer: 'Best regards,<br>The Clozzet Team',
      },
      ru: {
        subject: `Ваш заказ отправлен — ${order.orderNumber}`,
        heading: 'Ваш заказ в пути!',
        body: `Ваш заказ <strong>${order.orderNumber}</strong> отправлен. Следите за доставкой.`,
        footer: 'С уважением,<br>Команда Clozzet',
      },
    };
    const t = strings[lang];
    return { subject: t.subject, html: this.wrapTemplate(t.heading, `<p>${t.body}</p><p>${t.footer}</p>`) };
  }

  private buildReadyForPickupEmail(order: ShopOrder, lang: Lang): { subject: string; html: string } {
    const strings: Record<Lang, { subject: string; heading: string; body: string; footer: string }> = {
      hy: {
        subject: `Ձեր պատվերը պատրաստ է — ${order.orderNumber}`,
        heading: 'Ձեր պատվերը կարող եք վերցնել!',
        body: `Ձեր պատվերը <strong>${order.orderNumber}</strong> պատրաստ է: Կարող եք կատարել ինքնավերցում արհեստանոցից:`,
        footer: 'Ողջույններով,<br>Clozzet թիմը',
      },
      en: {
        subject: `Your order is ready for pickup — ${order.orderNumber}`,
        heading: 'Your order is ready!',
        body: `Your order <strong>${order.orderNumber}</strong> is ready for pickup at our workshop.`,
        footer: 'Best regards,<br>The Clozzet Team',
      },
      ru: {
        subject: `Ваш заказ готов к выдаче — ${order.orderNumber}`,
        heading: 'Ваш заказ готов!',
        body: `Ваш заказ <strong>${order.orderNumber}</strong> готов к самовывозу из нашей мастерской.`,
        footer: 'С уважением,<br>Команда Clozzet',
      },
    };
    const t = strings[lang];
    return { subject: t.subject, html: this.wrapTemplate(t.heading, `<p>${t.body}</p><p>${t.footer}</p>`) };
  }

  private buildLinesTable(order: ShopOrder, itemsHeader: string, totalLabel: string): string {
    const rows = (order.lines ?? []).map((line) => {
      const name = (line.productName as any)?.hy ?? line.sku;
      const color = (line.colorName as any)?.hy ?? '';
      return `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #eee">${name}${color ? ` — ${color}` : ''} (${line.size})</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center">×${line.quantity}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${(line.unitPrice * line.quantity).toLocaleString()} ֏</td>
      </tr>`;
    }).join('');

    return `<table style="width:100%;border-collapse:collapse;margin:16px 0">
      <thead><tr>
        <th colspan="2" style="text-align:left;padding:6px 8px;border-bottom:2px solid #222;font-size:13px">${itemsHeader}</th>
        <th style="text-align:right;padding:6px 8px;border-bottom:2px solid #222;font-size:13px"></th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr>
        <td colspan="2" style="padding:8px;font-weight:700">${totalLabel}</td>
        <td style="padding:8px;font-weight:700;text-align:right">${(order.total ?? 0).toLocaleString()} ֏</td>
      </tr></tfoot>
    </table>`;
  }

  private wrapTemplate(heading: string, body: string): string {
    return `<!DOCTYPE html>
<html lang="hy">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#222">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:32px 0">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;overflow:hidden;max-width:600px;width:100%">
        <tr><td style="background:#111;padding:24px 32px">
          <span style="color:#fff;font-size:22px;font-weight:700;letter-spacing:0.04em">CLOZZET</span>
        </td></tr>
        <tr><td style="padding:32px">
          <h2 style="margin:0 0 16px;font-size:20px;font-weight:700">${heading}</h2>
          ${body}
        </td></tr>
        <tr><td style="background:#f5f5f5;padding:16px 32px;font-size:12px;color:#888;text-align:center">
          © ${new Date().getFullYear()} Clozzet · clozzet.am
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  }

  // ─── Transport helpers ────────────────────────────────────────────────────

  private async sendEmail(
    to: string,
    subject: string,
    text?: string,
    html?: string,
  ): Promise<void> {
    try {
      await this.mailer.sendMail({ to, subject, ...(html ? { html } : { text }) });
    } catch (err) {
      this.logger.warn(`Email to ${to} failed: ${(err as Error).message}`);
    }
  }

  private async sendTelegram(chatId: string, text: string): Promise<void> {
    const token = this.config.get<string>('shopNotifications.telegramBotToken');
    if (!token) {
      this.logger.debug('Telegram token not configured; skipping');
      return;
    }
    try {
      await axios.post(
        `https://api.telegram.org/bot${token}/sendMessage`,
        { chat_id: chatId, text },
        { timeout: 5000 },
      );
    } catch (err) {
      this.logger.warn(`Telegram to ${chatId} failed: ${(err as Error).message}`);
    }
  }

  private normalizeLang(lang?: string): Lang {
    if (lang === 'en' || lang === 'ru') return lang;
    return 'hy';
  }
}
