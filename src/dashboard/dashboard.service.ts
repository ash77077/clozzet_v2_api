import {Injectable} from '@nestjs/common';
import {InjectModel} from '@nestjs/mongoose';
import {Model} from 'mongoose';
import {User, UserDocument} from '../users/schemas/user.schema';
import {Company, CompanyDocument} from '../companies/schemas/company.schema';
import {ProductDetailsService} from '../product-details/product-details.service';
import {Deal} from '../deals/schemas/deal.schema';
import {Quote} from '../quotes/schemas/quote.schema';
import {ProductDetails} from '../product-details/schemas/product-details.schema';

export interface DashboardStats {
  totalUsers: number;
  totalCompanies: number;
  totalOrders: number;
  totalRevenue: number;
  activeUsers: number;
  recentRegistrations: number;
  monthlyGrowth: number;
  completedOrders: number;
}

export interface UserDashboardData {
  user: any;
  recentOrders: any[];
  totalOrders: number;
  totalSpent: number;
  pendingOrders: number;
  stats: {
    thisMonth: {
      orders: number;
      spent: number;
    };
    lastMonth: {
      orders: number;
      spent: number;
    };
  };
}

export interface AdminDashboardData {
  stats: DashboardStats;
  recentUsers: any[];
  recentCompanies: any[];
  recentOrders: any[];
  topCompanies: any[];
  userActivity: any[];
  monthlyOrderData: any[];
}

export interface SalesSummary {
  pipeline: {
    openValue: number;
    openWeightedValue: number;
    openCount: number;
  };
  dealsWonThisMonth: {
    count: number;
    value: number;
  };
  winRate90d: number; // 0–100
  overdueDeals: {
    count: number;
  };
  ordersUnpaid: {
    count: number;
    remainingSum: number;
  };
  quotesSentWaiting: {
    count: number;
  };
  orderStatusCounts: {
    pending: number;
    waiting_for_info: number;
    in_progress: number;
    printing: number;
    quality_check: number;
    packaging: number;
    done: number;
    on_hold: number;
    cancelled: number;
  };
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Company.name) private companyModel: Model<CompanyDocument>,
    @InjectModel(Deal.name) private dealModel: Model<Deal>,
    @InjectModel(Quote.name) private quoteModel: Model<Quote>,
    @InjectModel(ProductDetails.name) private productDetailsModel: Model<ProductDetails>,
    private productDetailsService: ProductDetailsService,
  ) {}

  async getDashboardStats(): Promise<DashboardStats> {
    const [
      totalUsers,
      totalCompanies,
      totalOrders,
      activeUsers,
      recentRegistrations,
    ] = await Promise.all([
      this.userModel.countDocuments({ isActive: true }),
      this.companyModel.countDocuments({ isActive: true }),
      this.productDetailsService.findAll().then(orders => orders.length),
      this.userModel.countDocuments({ 
        isActive: true,
        lastLogin: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
      }),
      this.userModel.countDocuments({
        createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
      }),
    ]);

    // Get product details statistics
    const productStats = await this.productDetailsService.getStatistics();
    
    // Calculate monthly growth (mock calculation for now)
    const lastMonthUsers = await this.userModel.countDocuments({
      createdAt: { 
        $gte: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
        $lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      }
    });
    
    const monthlyGrowth = lastMonthUsers > 0 
      ? ((recentRegistrations - lastMonthUsers) / lastMonthUsers) * 100 
      : 0;

    return {
      totalUsers,
      totalCompanies,
      totalOrders: productStats.totalOrders,
      totalRevenue: productStats.totalQuantity * 25, // Estimated revenue
      activeUsers,
      recentRegistrations,
      monthlyGrowth: Math.round(monthlyGrowth * 100) / 100,
      completedOrders: totalOrders,
    };
  }

  async getRecentUsers(limit: number = 5): Promise<any[]> {
    const users = await this.userModel
      .find({ isActive: true })
      .populate('company')
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('-password -emailVerificationToken -passwordResetToken')
      .exec();

    return users.map(user => ({
      id: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      phone: user.phone,
      company: user.company,
      createdAt: user.createdAt,
      isActive: user.isActive,
    }));
  }

  async getRecentCompanies(limit: number = 5): Promise<any[]> {
    return this.companyModel
      .find({ isActive: true })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
  }

  async getTopCompanies(limit: number = 5): Promise<any[]> {
    // Get companies with their order counts
    const companies = await this.companyModel.find({ isActive: true }).exec();
    
    // For now, return companies sorted by creation date
    // TODO: Add actual order counting when Order schema is implemented.
    return companies
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map(company => ({
        ...company.toObject(),
        orderCount: Math.floor(Math.random() * 20) + 1, // Mock data for now
        totalValue: Math.floor(Math.random() * 50000) + 5000, // Mock data for now
      }));
  }

  async getUserActivity(): Promise<any[]> {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    
    const activeUsers = await this.userModel.aggregate([
      {
        $match: {
          isActive: true,
          createdAt: { $gte: thirtyDaysAgo }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" }
          },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { _id: 1 }
      },
      {
        $limit: 30
      }
    ]);

    return activeUsers.map(item => ({
      date: item._id,
      registrations: item.count,
    }));
  }

  async getMonthlyOrderData(): Promise<any[]> {
    // Mock monthly data for now
    // TODO: Implement real order tracking when Order schema is available
    const months = ['Nov', 'Dec', 'Jan'];
    return months.map(month => ({
      month,
      orders: Math.floor(Math.random() * 20) + 5,
      revenue: Math.floor(Math.random() * 30000) + 10000,
    }));
  }

  async getAdminDashboardData(): Promise<AdminDashboardData> {
    const [
      stats,
      recentUsers,
      recentCompanies,
      topCompanies,
      userActivity,
      monthlyOrderData,
    ] = await Promise.all([
      this.getDashboardStats(),
      this.getRecentUsers(5),
      this.getRecentCompanies(3),
      this.getTopCompanies(5),
      this.getUserActivity(),
      this.getMonthlyOrderData(),
    ]);

    // Get recent product details as orders
    const recentOrders = await this.productDetailsService.findAll();

    return {
      stats,
      recentUsers,
      recentCompanies,
      recentOrders: recentOrders.slice(0, 5).map(order => ({
        id: (order as any)._id,
        orderNumber: order.orderNumber,
        clientName: order.clientName,
        salesPerson: order.salesPerson,
        quantity: order.quantity,
        priority: order.priority,
        clothType: order.clothType,
        createdAt: (order as any).createdAt,
        deadline: order.deadline,
      })),
      topCompanies,
      userActivity,
      monthlyOrderData,
    };
  }

  async getUserDashboardData(userId: string): Promise<UserDashboardData> {
    const user = await this.userModel
      .findById(userId)
      .populate('company')
      .select('-password -emailVerificationToken -passwordResetToken')
      .exec();

    if (!user) {
      throw new Error('User not found');
    }

    // For now, return mock user-specific data
    // TODO: Implement real user order tracking
    return {
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        phone: user.phone,
        company: user.company,
        createdAt: user.createdAt,
        isActive: user.isActive,
      },
      recentOrders: [], // TODO: Get user's actual orders
      totalOrders: 0,
      totalSpent: 0,
      pendingOrders: 0,
      stats: {
        thisMonth: {
          orders: 0,
          spent: 0,
        },
        lastMonth: {
          orders: 0,
          spent: 0,
        },
      },
    };
  }

  async getSalesSummary(): Promise<SalesSummary> {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd   = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    const d90ago     = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

    // ── Open pipeline ──────────────────────────────────────────────────────────
    const openDealsAgg = await this.dealModel.aggregate([
      { $match: { isDeleted: false, stageKey: { $nin: ['won', 'lost'] } } },
      { $group: {
        _id: null,
        openCount:         { $sum: 1 },
        openValue:         { $sum: { $ifNull: ['$estimatedValue', 0] } },
        openWeightedValue: { $sum: { $multiply: [
          { $ifNull: ['$estimatedValue', 0] },
          { $divide: [{ $ifNull: ['$probability', 0] }, 100] },
        ] } },
      } },
    ]);
    const openPipeline = openDealsAgg[0] ?? { openCount: 0, openValue: 0, openWeightedValue: 0 };

    // ── Won this month ─────────────────────────────────────────────────────────
    const wonAgg = await this.dealModel.aggregate([
      { $match: { isDeleted: false, stageKey: 'won', wonAt: { $gte: monthStart, $lte: monthEnd } } },
      { $group: {
        _id: null,
        count: { $sum: 1 },
        value: { $sum: { $ifNull: ['$estimatedValue', 0] } },
      } },
    ]);
    const wonThisMonth = wonAgg[0] ?? { count: 0, value: 0 };

    // ── Win rate last 90 days ──────────────────────────────────────────────────
    const closedAgg = await this.dealModel.aggregate([
      {
        $match: {
          isDeleted: false,
          stageKey: { $in: ['won', 'lost'] },
          $or: [
            { wonAt:  { $gte: d90ago } },
            { lostAt: { $gte: d90ago } },
          ],
        },
      },
      { $group: {
        _id: '$stageKey',
        count: { $sum: 1 },
      } },
    ]);
    const closedMap: Record<string, number> = {};
    for (const row of closedAgg) closedMap[row._id] = row.count;
    const wonCount  = closedMap['won']  ?? 0;
    const lostCount = closedMap['lost'] ?? 0;
    const totalClosed = wonCount + lostCount;
    const winRate90d = totalClosed > 0 ? Math.round((wonCount / totalClosed) * 100) : 0;

    // ── Open deals with overdue next step ─────────────────────────────────────
    const overdueCount = await this.dealModel.countDocuments({
      isDeleted: false,
      stageKey: { $nin: ['won', 'lost'] },
      nextStepDate: { $lt: now },
    });

    // ── Delivered but not fully paid orders ───────────────────────────────────
    const unpaidAgg = await this.productDetailsModel.aggregate([
      {
        $match: {
          manufacturingStatus: 'done',
          paymentStatus: { $in: ['not_paid', 'deposit', 'partial'] },
        },
      },
      { $group: {
        _id: null,
        count: { $sum: 1 },
        totalExpected: { $sum: { $ifNull: ['$expectedRevenue', 0] } },
        totalPaid:     { $sum: { $ifNull: ['$paidAmount', 0] } },
      } },
    ]);
    const unpaid = unpaidAgg[0] ?? { count: 0, totalExpected: 0, totalPaid: 0 };
    const remainingSum = Math.max(0, unpaid.totalExpected - unpaid.totalPaid);

    // ── Quotes sent and waiting (status = 'sent') ─────────────────────────────
    const sentQuotesCount = await this.quoteModel.countDocuments({ status: 'sent' });

    // ── Order status counts ────────────────────────────────────────────────────
    const statusAgg = await this.productDetailsModel.aggregate([
      { $group: { _id: '$manufacturingStatus', count: { $sum: 1 } } },
    ]);
    const sc: Record<string, number> = {};
    for (const row of statusAgg) sc[row._id ?? 'unknown'] = row.count;

    return {
      pipeline: {
        openValue:         Math.round(openPipeline.openValue),
        openWeightedValue: Math.round(openPipeline.openWeightedValue),
        openCount:         openPipeline.openCount,
      },
      dealsWonThisMonth: {
        count: wonThisMonth.count,
        value: Math.round(wonThisMonth.value),
      },
      winRate90d,
      overdueDeals: { count: overdueCount },
      ordersUnpaid: { count: unpaid.count, remainingSum: Math.round(remainingSum) },
      quotesSentWaiting: { count: sentQuotesCount },
      orderStatusCounts: {
        pending:          sc['pending']          ?? 0,
        waiting_for_info: sc['waiting_for_info'] ?? 0,
        in_progress:      sc['in_progress']      ?? 0,
        printing:         sc['printing']         ?? 0,
        quality_check:    sc['quality_check']    ?? 0,
        packaging:        sc['packaging']        ?? 0,
        done:             sc['done']             ?? 0,
        on_hold:          sc['on_hold']          ?? 0,
        cancelled:        sc['cancelled']        ?? 0,
      },
    };
  }

  async getAllUsers(): Promise<any[]> {
    const users = await this.userModel
      .find({ isActive: true })
      .populate('company')
      .select('-password -emailVerificationToken -passwordResetToken')
      .sort({ createdAt: -1 })
      .exec();

    return users.map(user => ({
      id: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      phone: user.phone,
      company: user.company,
      createdAt: user.createdAt,
      lastLogin: user.updatedAt, // Using updatedAt as proxy for lastLogin
      isActive: user.isActive,
    }));
  }

  async getAllCompanies(): Promise<any[]> {
    const companies = await this.companyModel
      .find({ isActive: true })
      .sort({ createdAt: -1 })
      .exec();

    // Calculate mock statistics for each company
    return companies.map(company => ({
      ...company.toObject(),
      totalEmployees: Math.floor(Math.random() * 500) + 10,
      totalOrders: Math.floor(Math.random() * 50) + 1,
      totalOrderValue: Math.floor(Math.random() * 100000) + 5000,
    }));
  }
}
