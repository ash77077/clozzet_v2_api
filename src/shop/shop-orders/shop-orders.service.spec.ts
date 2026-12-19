import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ShopOrdersService } from './shop-orders.service';
import { MockPaymentProvider } from '../payments/mock-payment.provider';

/**
 * Lightweight unit tests that don't depend on Nest's testing container.
 * We instantiate the service with handcrafted model mocks so the quote /
 * stock-reservation logic can be exercised in isolation.
 */

function makeProductModel(products: any[]) {
  const findOneLean = (query: any) => {
    const sku = query['variants.sku'];
    const found = products.find((p: any) =>
      (p.variants || []).some((v: any) => v.sku === sku),
    );
    return {
      lean: () => ({
        exec: async () => (found ? JSON.parse(JSON.stringify(found)) : null),
      }),
    };
  };
  return {
    findOne: jest.fn(findOneLean),
    updateOne: jest.fn(() => ({ exec: async () => ({ matchedCount: 1, modifiedCount: 1 }) })),
  };
}

function makeSettingsModel() {
  const doc = {
    key: 'global',
    deliveryPrices: { courier_yerevan: 500, haypost: 1500 },
    freeDeliveryThreshold: 15000,
    orderNumberPrefix: 'CS',
    defaultMadeToOrderDays: 14,
  };
  return {
    findOne: jest.fn(() => ({ exec: async () => doc })),
    create: jest.fn(),
  };
}

function makePromoModel(promo: any = null) {
  return {
    findOne: jest.fn(() => ({ lean: () => ({ exec: async () => promo }), exec: async () => promo })),
    updateOne: jest.fn(() => ({ exec: async () => ({}) })),
  };
}

function makeOrderModel() {
  return {
    create: jest.fn(async (payload: any) => ({
      ...payload,
      _id: new Types.ObjectId(),
      save: jest.fn(async () => {}),
    })),
    findOne: jest.fn(),
    find: jest.fn(() => ({
      sort: () => ({ skip: () => ({ limit: () => ({ exec: async () => [] }) }) }),
      exec: async () => [],
    })),
    countDocuments: jest.fn(() => ({ exec: async () => 0 })),
  };
}

function makeCounterModel() {
  return {
    findOneAndUpdate: jest.fn(() => ({
      exec: async () => ({ seq: 1 }),
    })),
  };
}

function build({
  products,
  promo = null,
}: {
  products: any[];
  promo?: any;
}) {
  const productModel = makeProductModel(products);
  const settingsModel = makeSettingsModel();
  const promoModel = makePromoModel(promo);
  const orderModel = makeOrderModel();
  const counterModel = makeCounterModel();
  const payment = new MockPaymentProvider();
  const config = {
    get: jest.fn((key: string) =>
      key === 'SHOP_PAYMENT_PROVIDER'
        ? 'mock'
        : key === 'SHOP_FRONTEND_BASE_URL'
          ? 'http://localhost:4000'
          : undefined,
    ),
  };

  const notifications = {
    notifyOrderPaid: jest.fn(async () => {}),
  };

  const fiscal = {
    issueReceipt: jest.fn(async () => ({ number: '', issuedAt: new Date() })),
  };

  const service = new ShopOrdersService(
    productModel as any,
    promoModel as any,
    orderModel as any,
    counterModel as any,
    settingsModel as any,
    payment,
    config as any,
    notifications as any,
    fiscal as any,
  );

  return {
    service,
    productModel,
    promoModel,
    orderModel,
    counterModel,
    payment,
    notifications,
    fiscal,
  };
}

describe('ShopOrdersService.quoteCart', () => {
  it('returns a line-level sold_out error for a sold-out variant', async () => {
    const productId = new Types.ObjectId();
    const products = [
      {
        _id: productId,
        status: 'active',
        name: { hy: 'Item', en: 'Item' },
        price: 10000,
        variants: [
          {
            sku: 'TSH-ITEM-WHI-M',
            colorKey: 'white',
            size: 'M',
            stock: 0,
            whenOutOfStock: 'sold_out',
            isActive: true,
          },
        ],
        colors: [{ key: 'white', name: { hy: 'Սպիտակ', en: 'White' }, hex: '#fff', images: [] }],
      },
    ];
    const { service } = build({ products });

    const res = await service.quoteCart({
      lines: [{ sku: 'TSH-ITEM-WHI-M', quantity: 1 }],
      deliveryMethod: 'courier_yerevan',
      lang: 'hy',
    });

    expect(res.lines).toHaveLength(1);
    expect(res.lines[0].error).toBe('sold_out');
    expect(res.lines[0].sku).toBe('TSH-ITEM-WHI-M');
    expect(res.subtotal).toBe(0);
  });

  it('applies a percent promo code and reduces the total correctly', async () => {
    const productId = new Types.ObjectId();
    const products = [
      {
        _id: productId,
        status: 'active',
        name: { hy: 'Item' },
        price: 10000,
        variants: [
          {
            sku: 'SKU-OK',
            colorKey: 'white',
            size: 'M',
            stock: 5,
            whenOutOfStock: 'sold_out',
            isActive: true,
          },
        ],
        colors: [{ key: 'white', name: { hy: 'Սպիտակ' }, hex: '#fff', images: [] }],
      },
    ];
    const promo = {
      _id: new Types.ObjectId(),
      code: 'SAVE10',
      type: 'percent',
      value: 10,
      usedCount: 0,
      isActive: true,
      appliesToCategories: [],
      appliesToProducts: [],
    };
    const { service } = build({ products, promo });

    const res = await service.quoteCart({
      lines: [{ sku: 'SKU-OK', quantity: 2 }],
      promoCode: 'save10',
      deliveryMethod: 'courier_yerevan',
      lang: 'hy',
    });

    // subtotal: 2 * 10000 = 20000
    // free-delivery threshold (15000) => deliveryPrice = 0
    // discount: 10% of 20000 = 2000
    // total: 20000 + 0 - 2000 = 18000
    expect(res.subtotal).toBe(20000);
    expect(res.deliveryPrice).toBe(0);
    expect(res.discountAmount).toBe(2000);
    expect(res.total).toBe(18000);
    expect(res.promoError).toBeUndefined();
  });
});

describe('ShopOrdersService.createOrder', () => {
  it('compensates previous decrements and throws when a later line loses the stock race', async () => {
    const pA = new Types.ObjectId();
    const pB = new Types.ObjectId();
    const products = [
      {
        _id: pA,
        status: 'active',
        name: { hy: 'A' },
        price: 10000,
        variants: [
          { sku: 'A-1', colorKey: 'w', size: 'M', stock: 5, whenOutOfStock: 'sold_out', isActive: true },
        ],
        colors: [{ key: 'w', name: { hy: 'White' }, hex: '#fff', images: [] }],
      },
      {
        _id: pB,
        status: 'active',
        name: { hy: 'B' },
        price: 5000,
        variants: [
          { sku: 'B-1', colorKey: 'w', size: 'M', stock: 5, whenOutOfStock: 'sold_out', isActive: true },
        ],
        colors: [{ key: 'w', name: { hy: 'White' }, hex: '#fff', images: [] }],
      },
    ];

    const { service, productModel } = build({ products });

    // First updateOne succeeds (line A reserved), second fails (race), then a
    // compensating updateOne is expected on A to restore the stock.
    let call = 0;
    (productModel.updateOne as jest.Mock).mockImplementation(() => {
      call++;
      if (call === 1) {
        return { exec: async () => ({ matchedCount: 1, modifiedCount: 1 }) };
      }
      if (call === 2) {
        // Stock race: no matching variant with enough stock
        return { exec: async () => ({ matchedCount: 0, modifiedCount: 0 }) };
      }
      // compensation call
      return { exec: async () => ({ matchedCount: 1, modifiedCount: 1 }) };
    });

    await expect(
      service.createOrder({
        lines: [
          { sku: 'A-1', quantity: 1 },
          { sku: 'B-1', quantity: 1 },
        ],
        contact: {
          firstName: 'A',
          lastName: 'B',
          phone: '+37410123456',
          email: 'a@b.c',
        },
        delivery: { method: 'pickup' },
        lang: 'hy',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Compensating $inc back on A must have been called (call #3).
    expect(call).toBeGreaterThanOrEqual(3);
  });
});
