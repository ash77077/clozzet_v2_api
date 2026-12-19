import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import {
  ShopCustomer,
  ShopCustomerDocument,
} from './schemas/shop-customer.schema';
import { ShopOrder } from '../shop-orders/schemas/shop-order.schema';

const EMAIL_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_EMAIL_CODE_ATTEMPTS = 5;

@Injectable()
export class ShopCustomersService {
  constructor(
    @InjectModel(ShopCustomer.name)
    private readonly customerModel: Model<ShopCustomerDocument>,
    @InjectModel(ShopOrder.name)
    private readonly orderModel: Model<ShopOrder>,
  ) {}

  /**
   * Upserts a customer by email, links the given auth provider if not already
   * present, backfills guest orders with the same email, and stamps lastLoginAt.
   */
  async findOrCreateByProvider(
    provider: 'google' | 'apple' | 'email',
    providerId: string,
    email: string,
    firstName?: string,
    lastName?: string,
  ): Promise<ShopCustomerDocument> {
    const normalizedEmail = email.toLowerCase().trim();

    let customer = await this.customerModel.findOne({ email: normalizedEmail });

    if (!customer) {
      customer = new this.customerModel({
        email: normalizedEmail,
        firstName,
        lastName,
        authProviders:
          provider === 'email'
            ? []
            : [{ provider, providerId }],
      });
    } else {
      // Backfill missing name fields
      if (firstName && !customer.firstName) customer.firstName = firstName;
      if (lastName && !customer.lastName) customer.lastName = lastName;

      if (provider !== 'email') {
        const hasProvider = customer.authProviders?.some(
          (p) => p.provider === provider && p.providerId === providerId,
        );
        if (!hasProvider) {
          customer.authProviders.push({
            provider,
            providerId,
          } as any);
        }
      }
    }

    customer.lastLoginAt = new Date();
    await customer.save();

    // Link any guest orders by email to this customer.
    await this.orderModel.updateMany(
      {
        'contact.email': normalizedEmail,
        $or: [
          { customerId: { $exists: false } },
          { customerId: null },
        ],
      },
      { $set: { customerId: customer._id } },
    );

    return customer;
  }

  async findById(id: string): Promise<ShopCustomerDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.customerModel.findById(id);
  }

  async updateProfile(
    id: string,
    dto: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      marketingOptIn?: boolean;
    },
  ): Promise<ShopCustomerDocument> {
    const customer = await this.customerModel.findById(id);
    if (!customer) throw new NotFoundException('Customer not found');

    if (dto.firstName !== undefined) customer.firstName = dto.firstName;
    if (dto.lastName !== undefined) customer.lastName = dto.lastName;
    if (dto.phone !== undefined) customer.phone = dto.phone;
    if (dto.marketingOptIn !== undefined) {
      customer.marketingOptIn = dto.marketingOptIn;
    }
    await customer.save();
    return customer;
  }

  async addAddress(
    id: string,
    addr: {
      region?: string;
      city?: string;
      street?: string;
      isDefault?: boolean;
    },
  ): Promise<ShopCustomerDocument> {
    const customer = await this.customerModel.findById(id);
    if (!customer) throw new NotFoundException('Customer not found');

    if (addr.isDefault) {
      customer.addresses.forEach((a) => {
        a.isDefault = false;
      });
    }

    customer.addresses.push({
      region: addr.region,
      city: addr.city,
      street: addr.street,
      isDefault: !!addr.isDefault,
    } as any);

    await customer.save();
    return customer;
  }

  async updateAddress(
    id: string,
    addrId: string,
    patch: Partial<{
      region: string;
      city: string;
      street: string;
      isDefault: boolean;
    }>,
  ): Promise<ShopCustomerDocument> {
    const customer = await this.customerModel.findById(id);
    if (!customer) throw new NotFoundException('Customer not found');

    const target = customer.addresses.find(
      (a: any) => a._id?.toString() === addrId,
    );
    if (!target) throw new NotFoundException('Address not found');

    if (patch.isDefault) {
      customer.addresses.forEach((a: any) => {
        if (a._id?.toString() !== addrId) a.isDefault = false;
      });
    }

    if (patch.region !== undefined) target.region = patch.region;
    if (patch.city !== undefined) target.city = patch.city;
    if (patch.street !== undefined) target.street = patch.street;
    if (patch.isDefault !== undefined) target.isDefault = patch.isDefault;

    await customer.save();
    return customer;
  }

  async removeAddress(
    id: string,
    addrId: string,
  ): Promise<ShopCustomerDocument> {
    const customer = await this.customerModel.findById(id);
    if (!customer) throw new NotFoundException('Customer not found');

    const before = customer.addresses.length;
    customer.addresses = customer.addresses.filter(
      (a: any) => a._id?.toString() !== addrId,
    ) as any;
    if (customer.addresses.length === before) {
      throw new NotFoundException('Address not found');
    }

    await customer.save();
    return customer;
  }

  /**
   * Hash the 6-digit code with bcrypt (10 rounds), set 10-minute expiry,
   * reset attempts. Upserts a customer row by email.
   */
  async setEmailCode(email: string, code: string): Promise<void> {
    const normalizedEmail = email.toLowerCase().trim();
    const hash = await bcrypt.hash(code, 10);
    const expiresAt = new Date(Date.now() + EMAIL_CODE_TTL_MS);

    await this.customerModel.updateOne(
      { email: normalizedEmail },
      {
        $set: {
          emailCodeHash: hash,
          emailCodeExpiresAt: expiresAt,
          emailCodeAttempts: 0,
        },
        $setOnInsert: {
          email: normalizedEmail,
          authProviders: [],
          addresses: [],
          marketingOptIn: false,
        },
      },
      { upsert: true },
    );
  }

  /**
   * Verifies the 6-digit code. Increments attempts on failure (locks after 5).
   * On success clears the code fields and returns the customer.
   */
  async verifyEmailCode(
    email: string,
    code: string,
  ): Promise<ShopCustomerDocument> {
    const normalizedEmail = email.toLowerCase().trim();
    const customer = await this.customerModel.findOne({
      email: normalizedEmail,
    });
    if (!customer || !customer.emailCodeHash || !customer.emailCodeExpiresAt) {
      throw new UnauthorizedException('Invalid or expired code');
    }

    if (customer.emailCodeExpiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Invalid or expired code');
    }

    if ((customer.emailCodeAttempts ?? 0) >= MAX_EMAIL_CODE_ATTEMPTS) {
      throw new UnauthorizedException(
        'Too many failed attempts. Request a new code.',
      );
    }

    const match = await bcrypt.compare(code, customer.emailCodeHash);
    if (!match) {
      customer.emailCodeAttempts = (customer.emailCodeAttempts ?? 0) + 1;
      await customer.save();
      if (customer.emailCodeAttempts >= MAX_EMAIL_CODE_ATTEMPTS) {
        throw new UnauthorizedException(
          'Too many failed attempts. Request a new code.',
        );
      }
      throw new UnauthorizedException('Invalid or expired code');
    }

    customer.emailCodeHash = undefined;
    customer.emailCodeExpiresAt = undefined;
    customer.emailCodeAttempts = 0;
    await customer.save();
    return customer;
  }

  async getOrders(customerId: string): Promise<any[]> {
    if (!Types.ObjectId.isValid(customerId)) {
      throw new BadRequestException('Invalid customer id');
    }
    return this.orderModel
      .find({ customerId: new Types.ObjectId(customerId) })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
  }

  // -------------------------------------------------------------------
  // Admin — list and detail
  // -------------------------------------------------------------------
  /**
   * Paginated admin list. Search matches email, firstName, lastName or phone.
   */
  async findAllAdmin(query: {
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: ShopCustomerDocument[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));

    const filter: any = {};
    if (query.search && query.search.trim()) {
      const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(safe, 'i');
      filter.$or = [
        { email: rx },
        { firstName: rx },
        { lastName: rx },
        { phone: rx },
      ];
    }

    const [items, total] = await Promise.all([
      this.customerModel
        .find(filter)
        .select('-emailCodeHash -emailCodeExpiresAt -emailCodeAttempts')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.customerModel.countDocuments(filter).exec(),
    ]);

    return { items, total, page, limit };
  }

  /**
   * Admin detail — customer + their last 20 orders (as lean plain objects).
   */
  async findOneAdmin(id: string): Promise<{
    customer: ShopCustomerDocument;
    orders: any[];
  }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Customer not found');
    }
    const customer = await this.customerModel
      .findById(id)
      .select('-emailCodeHash -emailCodeExpiresAt -emailCodeAttempts')
      .exec();
    if (!customer) throw new NotFoundException('Customer not found');

    const orders = await this.orderModel
      .find({ customerId: customer._id })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean()
      .exec();

    return { customer, orders };
  }
}
