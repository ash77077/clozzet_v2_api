import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ShopSettings } from './schemas/shop-settings.schema';
import { UpdateShopSettingsDto } from './dto/update-settings.dto';

const DEFAULTS = {
  key: 'global',
  deliveryPrices: { courier_yerevan: 500, haypost: 1500 },
  freeDeliveryThreshold: 15000,
  pickupAddress: {
    hy: 'Սեբաստիա 3/10, Երևան',
    en: 'Sebastia 3/10, Yerevan',
    ru: 'Себастия 3/10, Ереван',
  },
  defaultMadeToOrderDays: 14,
  lowStockThreshold: 2,
  notifications: { emails: [], telegramChatIds: [] },
  orderNumberPrefix: 'CS',
};

@Injectable()
export class ShopSettingsService {
  constructor(
    @InjectModel(ShopSettings.name) private readonly model: Model<ShopSettings>,
  ) {}

  async getSettings(): Promise<ShopSettings> {
    const existing = await this.model.findOne({ key: 'global' }).exec();
    if (existing) return existing;
    return this.model.create(DEFAULTS);
  }

  async getPublicSettings(): Promise<{
    deliveryPrices: { courier_yerevan: number; haypost: number };
    freeDeliveryThreshold?: number;
    pickupAddress: { hy: string; en?: string; ru?: string };
    defaultMadeToOrderDays: number;
  }> {
    const doc = await this.getSettings();
    return {
      deliveryPrices: doc.deliveryPrices,
      freeDeliveryThreshold: doc.freeDeliveryThreshold,
      pickupAddress: doc.pickupAddress,
      defaultMadeToOrderDays: doc.defaultMadeToOrderDays,
    };
  }

  async updateSettings(dto: UpdateShopSettingsDto): Promise<ShopSettings> {
    const updated = await this.model
      .findOneAndUpdate(
        { key: 'global' },
        { $set: dto },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      )
      .exec();
    return updated as ShopSettings;
  }
}
