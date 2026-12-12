import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MailerService } from '@nestjs-modules/mailer';
import axios from 'axios';
import { ShopOrder } from '../shop-orders/schemas/shop-order.schema';
import { ShopSettings } from '../settings/schemas/shop-settings.schema';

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
    } catch (err) {
      this.logger.warn(
        `notifyOrderPaid failed for ${order?.orderNumber}: ${(err as Error).message}`,
      );
    }
  }

  private async sendEmail(
    to: string,
    subject: string,
    text: string,
  ): Promise<void> {
    try {
      await this.mailer.sendMail({ to, subject, text });
    } catch (err) {
      this.logger.warn(
        `Email notification to ${to} failed: ${(err as Error).message}`,
      );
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
      this.logger.warn(
        `Telegram notification to ${chatId} failed: ${(err as Error).message}`,
      );
    }
  }
}
