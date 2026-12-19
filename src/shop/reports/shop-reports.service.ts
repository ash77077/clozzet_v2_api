import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ShopOrder } from '../shop-orders/schemas/shop-order.schema';
import { ShopProduct } from '../products/schemas/shop-product.schema';
import { ShopSettings } from '../settings/schemas/shop-settings.schema';

export type ReportPeriod = 'day' | 'week' | 'month' | 'custom';

export interface PeriodRange {
  from: Date;
  to: Date;
}

export interface ShopReportSummary {
  period: { from: string; to: string };
  totalOrders: number;
  totalRevenue: number;
  aov: number;
  mtoShare: number; // 0–1 fraction of lines that are made_to_order
  ordersThisMonth: number;
  revenueThisMonth: number;
  ordersByStatus: { status: string; count: number }[];
  revenueByDay: { date: string; revenue: number }[];
  topProducts: { productId: string; name: string; count: number; revenue: number }[];
  revenueByCategory: { categoryId: string; name: string; revenue: number }[];
  topSizes: { size: string; count: number }[];
  topColors: { colorKey: string; count: number }[];
  lowStockVariants: { productId: string; productName: string; sku: string; colorKey: string; size: string; stock: number }[];
}

function parsePeriod(period: ReportPeriod, fromStr?: string, toStr?: string): PeriodRange {
  const now = new Date();
  if (period === 'day') {
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    return { from, to: now };
  }
  if (period === 'week') {
    const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    from.setHours(0, 0, 0, 0);
    return { from, to: now };
  }
  if (period === 'month') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from, to: now };
  }
  // custom
  const from = fromStr ? new Date(fromStr) : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const to = toStr ? new Date(toStr) : now;
  if (isNaN(from.getTime()) || isNaN(to.getTime())) {
    return { from: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), to: now };
  }
  return { from, to };
}

/**
 * Revenue is considered only for orders where payment.status === 'paid'.
 */
@Injectable()
export class ShopReportsService {
  constructor(
    @InjectModel(ShopOrder.name)
    private readonly orderModel: Model<ShopOrder>,
    @InjectModel(ShopProduct.name)
    private readonly productModel: Model<ShopProduct>,
    @InjectModel(ShopSettings.name)
    private readonly settingsModel: Model<ShopSettings>,
  ) {}

  async getSummary(
    period: ReportPeriod = 'month',
    fromStr?: string,
    toStr?: string,
  ): Promise<ShopReportSummary> {
    const range = parsePeriod(period, fromStr, toStr);
    const { from, to } = range;
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    const paidMatch = { 'payment.status': 'paid', createdAt: { $gte: from, $lte: to } };
    const allMatch = { createdAt: { $gte: from, $lte: to } };

    // Build day-by-day labels for revenue chart
    const dayCount = Math.min(90, Math.ceil((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000)) + 1);
    const dateGroupFormat = dayCount <= 90 ? '%Y-%m-%d' : '%Y-%m';

    const settings = await this.settingsModel.findOne({ key: 'global' }).lean().exec();
    const lowStockThreshold: number = (settings as any)?.lowStockThreshold ?? 2;

    const [
      totalOrders,
      ordersThisMonth,
      revenueAgg,
      revenueThisMonthAgg,
      byStatusAgg,
      byDayAgg,
      topProductsAgg,
      byCategoryAgg,
      topSizesAgg,
      topColorsAgg,
      mtoAgg,
      lowStockDocs,
    ] = await Promise.all([
      this.orderModel.countDocuments(allMatch).exec(),
      this.orderModel.countDocuments({ createdAt: { $gte: monthStart } }).exec(),
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $group: { _id: null, sum: { $sum: '$total' }, count: { $sum: 1 } } },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: { 'payment.status': 'paid', createdAt: { $gte: monthStart } } },
        { $group: { _id: null, sum: { $sum: '$total' } } },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: allMatch },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $group: {
          _id: { $dateToString: { format: dateGroupFormat, date: '$createdAt' } },
          revenue: { $sum: '$total' },
        }},
        { $sort: { _id: 1 } },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $unwind: '$lines' },
        { $group: {
          _id: '$lines.productId',
          name: { $first: '$lines.productName.hy' },
          count: { $sum: '$lines.quantity' },
          revenue: { $sum: { $multiply: ['$lines.unitPrice', '$lines.quantity'] } },
        }},
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $unwind: '$lines' },
        { $group: {
          _id: '$lines.colorKey',
          // grab category from first product encountered — best-effort
          name: { $first: '$lines.colorName.hy' },
          revenue: { $sum: { $multiply: ['$lines.unitPrice', '$lines.quantity'] } },
        }},
        { $sort: { revenue: -1 } },
        { $limit: 10 },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $unwind: '$lines' },
        { $group: { _id: '$lines.size', count: { $sum: '$lines.quantity' } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]).exec(),
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $unwind: '$lines' },
        { $group: { _id: '$lines.colorKey', count: { $sum: '$lines.quantity' } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]).exec(),
      // MTO share: count made_to_order lines vs total lines in paid orders
      this.orderModel.aggregate([
        { $match: paidMatch },
        { $unwind: '$lines' },
        { $group: {
          _id: '$lines.fulfilment',
          count: { $sum: 1 },
        }},
      ]).exec(),
      // Low-stock active variants
      this.productModel.aggregate([
        { $match: { status: 'active' } },
        { $unwind: '$variants' },
        { $match: { 'variants.isActive': true, 'variants.stock': { $gt: 0, $lte: lowStockThreshold } } },
        { $project: {
          productId: '$_id',
          productName: '$name.hy',
          sku: '$variants.sku',
          colorKey: '$variants.colorKey',
          size: '$variants.size',
          stock: '$variants.stock',
        }},
        { $sort: { stock: 1 } },
        { $limit: 50 },
      ]).exec(),
    ]);

    // Revenue by category — requires joining with product data
    // We use a separate aggregate with $lookup on products to get categoryId
    const byCategoryWithLookup = await this.orderModel.aggregate([
      { $match: paidMatch },
      { $unwind: '$lines' },
      { $lookup: {
        from: 'shop_products',
        localField: 'lines.productId',
        foreignField: '_id',
        as: 'product',
        pipeline: [{ $project: { categoryId: 1 } }],
      }},
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      { $group: {
        _id: '$product.categoryId',
        revenue: { $sum: { $multiply: ['$lines.unitPrice', '$lines.quantity'] } },
      }},
      { $lookup: {
        from: 'shop_categories',
        localField: '_id',
        foreignField: '_id',
        as: 'cat',
        pipeline: [{ $project: { name: 1 } }],
      }},
      { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
    ]).exec();

    // Build date range for chart
    const revenueByDayMap = new Map<string, number>();
    for (const row of byDayAgg) revenueByDayMap.set(row._id, row.revenue);
    const revenueByDay: { date: string; revenue: number }[] = [];
    for (let i = dayCount - 1; i >= 0; i--) {
      const d = new Date(to.getTime() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      revenueByDay.push({ date: key, revenue: revenueByDayMap.get(key) ?? 0 });
    }

    const totalRevenue = revenueAgg[0]?.sum ?? 0;
    const paidCount = revenueAgg[0]?.count ?? 0;
    const aov = paidCount > 0 ? Math.round(totalRevenue / paidCount) : 0;

    const mtoCount = mtoAgg.find((r: any) => r._id === 'made_to_order')?.count ?? 0;
    const totalLines = mtoAgg.reduce((s: number, r: any) => s + r.count, 0);
    const mtoShare = totalLines > 0 ? Math.round((mtoCount / totalLines) * 100) / 100 : 0;

    return {
      period: { from: from.toISOString(), to: to.toISOString() },
      totalOrders,
      totalRevenue,
      aov,
      mtoShare,
      ordersThisMonth,
      revenueThisMonth: revenueThisMonthAgg[0]?.sum ?? 0,
      ordersByStatus: byStatusAgg.map((r: any) => ({ status: r._id, count: r.count })),
      revenueByDay,
      topProducts: topProductsAgg.map((r: any) => ({
        productId: String(r._id ?? ''),
        name: r.name ?? '',
        count: r.count ?? 0,
        revenue: r.revenue ?? 0,
      })),
      revenueByCategory: byCategoryWithLookup.map((r: any) => ({
        categoryId: String(r._id ?? ''),
        name: r.cat?.name?.hy ?? r.cat?.name?.en ?? '—',
        revenue: r.revenue ?? 0,
      })),
      topSizes: topSizesAgg.map((r: any) => ({ size: r._id ?? '', count: r.count ?? 0 })),
      topColors: topColorsAgg.map((r: any) => ({ colorKey: r._id ?? '', count: r.count ?? 0 })),
      lowStockVariants: lowStockDocs.map((r: any) => ({
        productId: String(r.productId ?? ''),
        productName: r.productName ?? '',
        sku: r.sku ?? '',
        colorKey: r.colorKey ?? '',
        size: r.size ?? '',
        stock: r.stock ?? 0,
      })),
    };
  }

  // ─── CSV generators ───────────────────────────────────────────────────────

  async *streamOrdersCsv(period?: ReportPeriod, fromStr?: string, toStr?: string): AsyncGenerator<string, void, void> {
    yield 'orderNumber,status,paymentStatus,total,createdAt,customerEmail,customerName,deliveryMethod\n';
    const filter: any = {};
    if (period) {
      const range = parsePeriod(period, fromStr, toStr);
      filter.createdAt = { $gte: range.from, $lte: range.to };
    }
    const cursor = this.orderModel.find(filter).sort({ createdAt: -1 }).lean().cursor();
    for await (const order of cursor as any) {
      const name = [order?.contact?.firstName, order?.contact?.lastName].filter(Boolean).join(' ');
      const row = [
        order.orderNumber ?? '', order.status ?? '',
        order?.payment?.status ?? '', String(order.total ?? 0),
        order.createdAt instanceof Date ? order.createdAt.toISOString() : String(order.createdAt ?? ''),
        order?.contact?.email ?? '', name, order?.delivery?.method ?? '',
      ].map(this.csvCell);
      yield row.join(',') + '\n';
    }
  }

  async *streamLowStockCsv(threshold?: number): AsyncGenerator<string, void, void> {
    yield 'productName,sku,colorKey,size,stock\n';
    const settings = await this.settingsModel.findOne({ key: 'global' }).lean().exec();
    const lowStockThreshold = threshold ?? (settings as any)?.lowStockThreshold ?? 2;
    const docs = await this.productModel.aggregate([
      { $match: { status: 'active' } },
      { $unwind: '$variants' },
      { $match: { 'variants.isActive': true, 'variants.stock': { $gt: 0, $lte: lowStockThreshold } } },
      { $project: { productName: '$name.hy', sku: '$variants.sku', colorKey: '$variants.colorKey', size: '$variants.size', stock: '$variants.stock' } },
      { $sort: { stock: 1 } },
    ]).exec();
    for (const r of docs) {
      yield [r.productName ?? '', r.sku ?? '', r.colorKey ?? '', r.size ?? '', String(r.stock ?? 0)].map(this.csvCell).join(',') + '\n';
    }
  }

  private csvCell(value: string): string {
    const s = String(value ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }
}
