import { Module } from '@nestjs/common';
import { ShopMediaService } from './shop-media.service';
import { ShopMediaController } from './shop-media.controller';

@Module({
  controllers: [ShopMediaController],
  providers: [ShopMediaService],
  exports: [ShopMediaService],
})
export class ShopMediaModule {}
