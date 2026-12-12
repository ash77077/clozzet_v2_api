import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ShopOrder } from '../shop-orders/schemas/shop-order.schema';

export interface ShopReportSummary {
  totalOrders: number;
  totalRevenue: number;
  ordersThisMonth: number;
  revenueThisMonth: number;
  ordersByStatus: { status: string; count: number }[];
  revenueByDay: { date: string; revenue: number }[];
  topProducts: {
    productId: string;
    name: string;
    count: number;
    revenue: number;
  }[];
}

/**
 * Revenue is considered only for orders where payment.status === 'paid'.
 * Counts cover every order regardless of payment state.
 */
@Injectable()
export class ShopReportsService {
  constructor(
    @InjectModel(ShopOrder.name)
    private readonly orderModel: Model<ShopOrder>,
  ) {}

  async getSummary(): Promise<ShopReportSummary> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalOrders,
      ordersThisMonth,
      revenueAgg,
      revenueThisMonthAgg,
      byStatusAgg,
      byDayAgg,
      topProductsAgg,
    ] = await Promise.all([
      this.orderModel.countDocuments({}).exec(),
      this.orderModel
        .countDocuments({ createdAt: { $gte: monthStart } })
        .exec(),
      this.orderModel
        .aggregate([
          { $match: { 'payment.status': 'paid' } },
          { $group: { _id: null, sum: { $sum: '$total' } } },
        ])
        .exec(),
      this.orderModel
        .aggregate([
          {
            $match: {
              'payment.status': 'paid',
              createdAt: { $gte: monthStart },
            },
          },
          { $group: { _id: null, sum: { $sum: '$total' } } },
        ])
        .exec(),
      this.orderModel
        .aggregate([
          { $group: { _id: '$status', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ])
        .exec(),
      this.orderModel
        .aggregate([
          {
            $match: {
              'payment.status': 'paid',
              createdAt: { $gte: thirtyDaysAgo },
            },
          },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$createdAt',
                },
              },
              revenue: { $sum: '$total' },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .exec(),
      this.orderModel
        .aggregate([
          { $match: { 'payment.status': 'paid' } },
          { $unwind: '$lines' },
          {
            $group: {
              _id: '$lines.productId',
              // Prefer the Armenian name snapshot from the order line.
              name: { $first: '$lines.productName.hy' },
              count: { $sum: '$lines.quantity' },
              revenue: {
                $sum: {
                  $multiply: ['$lines.unitPrice', '$lines.quantity'],
                },
              },
            },
          },
          { $sort: { count: -1 } },
          { $limit: 10 },
        ])
        .exec(),
    ]);

    const revenueByDayMap = new Map<string, number>();
    for (const row of byDayAgg) {
      revenueByDayMap.set(row._id, row.revenue);
    }
    const revenueByDay: { date: string; revenue: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      revenueByDay.push({ date: key, revenue: revenueByDayMap.get(key) ?? 0 });
    }

    return {
      totalOrders,
      totalRevenue: revenueAgg[0]?.sum ?? 0,
      ordersThisMonth,
      revenueThisMonth: revenueThisMonthAgg[0]?.sum ?? 0,
      ordersByStatus: byStatusAgg.map((r: any) => ({
        status: r._id,
        count: r.count,
      })),
      revenueByDay,
      topProducts: topProductsAgg.map((r: any) => ({
        productId: String(r._id ?? ''),
        name: r.name ?? '',
        count: r.count ?? 0,
        revenue: r.revenue ?? 0,
      })),
    };
  }

  /**
   * Streams every order as CSV. Very simple serialisation — no RFC 4180
   * escaping beyond basic quote doubling, which is enough for the fields we
   * export.
   */
  async *streamOrdersCsv(): AsyncGenerator<string, void, void> {
    yield 'orderNumber,status,paymentStatus,total,createdAt,customerEmail,customerName,deliveryMethod\n';

    const cursor = this.orderModel
      .find({})
      .sort({ createdAt: -1 })
      .lean()
      .cursor();

    for await (const order of cursor as any) {
      const name = [order?.contact?.firstName, order?.contact?.lastName]
        .filter(Boolean)
        .join(' ');
      const row = [
        order.orderNumber ?? '',
        order.status ?? '',
        order?.payment?.status ?? '',
        String(order.total ?? 0),
        order.createdAt instanceof Date
          ? order.createdAt.toISOString()
          : String(order.createdAt ?? ''),
        order?.contact?.email ?? '',
        name,
        order?.delivery?.method ?? '',
      ].map((v) => this.csvCell(v));
      yield row.join(',') + '\n';
    }
  }

  private csvCell(value: string): string {
    const s = String(value ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }
}
