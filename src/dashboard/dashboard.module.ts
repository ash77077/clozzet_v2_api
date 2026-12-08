import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { UsersModule } from '../users/users.module';
import { ProductDetailsModule } from '../product-details/product-details.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Company, CompanySchema } from '../companies/schemas/company.schema';
import { Deal, DealSchema } from '../deals/schemas/deal.schema';
import { Quote, QuoteSchema } from '../quotes/schemas/quote.schema';
import { ProductDetails, ProductDetailsSchema } from '../product-details/schemas/product-details.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Company.name, schema: CompanySchema },
      { name: Deal.name, schema: DealSchema },
      { name: Quote.name, schema: QuoteSchema },
      { name: ProductDetails.name, schema: ProductDetailsSchema },
    ]),
    UsersModule,
    ProductDetailsModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}