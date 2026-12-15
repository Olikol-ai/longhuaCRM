import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RECEPTION_TELEGRAM_ENTITIES } from './entities';
import { ReceptionCrmController } from './reception-crm.controller';
import { ReceptionInquiryService } from './reception-inquiry.service';
import { ReceptionTelegramController } from './reception-telegram.controller';
import { ReceptionTelegramGateway } from './reception-telegram.gateway';
import { ReceptionTelegramLifecycleService } from './reception-telegram.lifecycle';
import { ReceptionUpdateHandler } from './reception-update.handler';

@Module({
  imports: [TypeOrmModule.forFeature([...RECEPTION_TELEGRAM_ENTITIES])],
  controllers: [ReceptionTelegramController, ReceptionCrmController],
  providers: [
    ReceptionTelegramGateway,
    ReceptionInquiryService,
    ReceptionUpdateHandler,
    ReceptionTelegramLifecycleService,
  ],
  exports: [ReceptionInquiryService, ReceptionTelegramGateway],
})
export class ReceptionTelegramModule {}
