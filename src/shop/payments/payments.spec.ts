import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ShopOrdersService } from '../shop-orders/shop-orders.service';
import { MockPaymentProvider } from './mock-payment.provider';
import type { IPaymentProvider } from './payment-provider.interface';

/**
 * Focused payment-flow tests.
 *
 * These exercise the idempotency + guard rails added in prompt 07:
 *   1. processMockPaymentReturn called twice with paid=true — the second
 *      call must short-circuit (no double promo increment).
 *   2. reconcileOrder on an already-paid order — must not call checkStatus
 *      or mutate the order.
 *   3. processRefund on an unpaid order — must throw BadRequestException.
 *
 * The models are hand-rolled Jest mocks (same pattern as
 * shop-orders.service.spec.ts) so there is no Nest testing container.
 */

function makeConfig(overrides: Record<string, string> = {}) {
  return {
    get: jest.fn((key: string) => {
      if (key in overrides) return overrides[key];
      if (key === 'SHOP_PAYMENT_PROVIDER') return 'mock';
      if (key === 'SHOP_FRONTEND_BASE_URL') return 'http://localhost:4000';
      return undefined;
    }),
  };
}

function makeOrderDoc(partial: any = {}): any {
  const doc: any = {
    _id: new Types.ObjectId(),
    orderNumber: 'CS-2026-000001',
    status: 'payment_pending',
    accessToken: 'access-token-123',
    total: 10000,
    promoCodeId: new Types.ObjectId(),
    payment: {
      provider: 'mock',
      status: 'pending',
      transactionId: 'mock_txn_1',
      callbackToken: 'cb-token-abc',
    },
    lines: [],
    history: [],
    reservationExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
    ...partial,
    save: jest.fn(async function () {
      /* noop — mutations are already on the object */
    }),
  };
  return doc;
}

function buildService(orderDoc: any, options: {
  provider?: IPaymentProvider;
  promoUpdate?: jest.Mock;
} = {}) {
  const productModel: any = {
    updateOne: jest.fn(() => ({
      exec: async () => ({ matchedCount: 1, modifiedCount: 1 }),
    })),
  };
  const promoUpdate =
    options.promoUpdate ??
    jest.fn(() => ({ exec: async () => ({ matchedCount: 1, modifiedCount: 1 }) }));
  const promoModel: any = { updateOne: promoUpdate };
  const orderModel: any = {
    findOne: jest.fn(() => ({ exec: async () => orderDoc })),
    create: jest.fn(),
    updateOne: jest.fn(() => ({ exec: async () => ({ matchedCount: 1, modifiedCount: 1 }) })),
    find: jest.fn(() => ({
      limit: () => ({ exec: async () => [] }),
      exec: async () => [],
    })),
  };
  const counterModel: any = {};
  const settingsModel: any = {};
  const provider = options.provider ?? new MockPaymentProvider();
  const notifications: any = {
    notifyOrderPaid: jest.fn(async () => {}),
    notifyCustomerShipped: jest.fn(async () => {}),
    notifyCustomerReadyForPickup: jest.fn(async () => {}),
  };
  const fiscal: any = {
    issueReceipt: jest.fn(async () => ({ number: '', issuedAt: new Date() })),
  };
  const service = new ShopOrdersService(
    productModel,
    promoModel,
    orderModel,
    counterModel,
    settingsModel,
    provider,
    makeConfig() as any,
    notifications,
    fiscal,
  );
  return { service, productModel, promoModel, orderModel, promoUpdate, provider, notifications, fiscal };
}

describe('ShopOrdersService.processMockPaymentReturn', () => {
  it('is idempotent — second paid=true call does not re-increment promo usage', async () => {
    const order = makeOrderDoc();
    const promoUpdate = jest.fn(() => ({
      exec: async () => ({ matchedCount: 1, modifiedCount: 1 }),
    }));
    const { service, promoModel } = buildService(order, { promoUpdate });

    await service.processMockPaymentReturn(
      order.orderNumber,
      'cb-token-abc',
      true,
    );

    // First call should have flipped status to paid and incremented promo.
    expect(order.payment.status).toBe('paid');
    expect(order.status).toBe('paid');
    expect(promoModel.updateOne).toHaveBeenCalledTimes(1);

    const saveCountAfterFirst = (order.save as jest.Mock).mock.calls.length;

    // Second call with the same token — must short-circuit.
    const second = await service.processMockPaymentReturn(
      order.orderNumber,
      'cb-token-abc',
      true,
    );

    expect(second.order.payment.status).toBe('paid');
    // No new promo increment, no extra save().
    expect(promoModel.updateOne).toHaveBeenCalledTimes(1);
    expect((order.save as jest.Mock).mock.calls.length).toBe(
      saveCountAfterFirst,
    );
  });
});

describe('ShopOrdersService.reconcileOrder', () => {
  it('skips a paid order — does not call checkStatus or mutate', async () => {
    const order = makeOrderDoc({
      status: 'paid',
      payment: {
        provider: 'mock',
        status: 'paid',
        transactionId: 'mock_txn_1',
        bankOrderId: 'bank-order-xyz',
        paidAt: new Date(),
      },
    });

    const provider: IPaymentProvider = {
      createPaymentIntent: jest.fn(),
      checkStatus: jest.fn(),
      refund: jest.fn(),
    } as any;

    const { service } = buildService(order, { provider });

    await service.reconcileOrder(order);

    expect(provider.checkStatus).not.toHaveBeenCalled();
    expect(order.save).not.toHaveBeenCalled();
    expect(order.payment.status).toBe('paid');
    expect(order.status).toBe('paid');
  });
});

describe('ShopOrdersService.processRefund', () => {
  it('rejects a refund on an unpaid order with BadRequestException', async () => {
    const order = makeOrderDoc({
      status: 'payment_pending',
      payment: {
        provider: 'mock',
        status: 'pending',
        transactionId: 'mock_txn_1',
      },
    });

    const provider: IPaymentProvider = {
      createPaymentIntent: jest.fn(),
      checkStatus: jest.fn(),
      refund: jest.fn(async () => ({ success: true })),
    } as any;

    const { service } = buildService(order, { provider });

    await expect(service.processRefund(order.orderNumber)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    // Must not have called the provider either.
    expect(provider.refund).not.toHaveBeenCalled();
    expect(order.save).not.toHaveBeenCalled();
  });
});
