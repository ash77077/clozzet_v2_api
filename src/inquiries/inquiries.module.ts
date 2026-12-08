import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { InquiriesService } from './inquiries.service';
import { InquiriesController } from './inquiries.controller';
import { Inquiry, InquirySchema } from './schemas/inquiry.schema';
import { Customer, CustomerSchema } from '../customers/schemas/customer.schema';
import { Deal, DealSchema } from '../deals/schemas/deal.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { PipelineStage, PipelineStageSchema } from '../pipeline-stages/schemas/pipeline-stage.schema';
import { GlobalSettings, GlobalSettingsSchema } from '../global-settings/schemas/global-settings.schema';
import { Notification, NotificationSchema } from '../notifications/schemas/notification.schema';
import { NotificationsGateway } from '../notifications/notifications.gateway';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Inquiry.name, schema: InquirySchema },
      { name: Customer.name, schema: CustomerSchema },
      { name: Deal.name, schema: DealSchema },
      { name: User.name, schema: UserSchema },
      { name: PipelineStage.name, schema: PipelineStageSchema },
      { name: GlobalSettings.name, schema: GlobalSettingsSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  providers: [InquiriesService, NotificationsGateway],
  controllers: [InquiriesController],
  exports: [InquiriesService],
})
export class InquiriesModule {}
