import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ProposalsController } from './proposals.controller.js';
import { ProposalsService } from './proposals.service.js';

@Module({
  imports: [OrdersModule],
  controllers: [ProposalsController],
  providers: [ProposalsService],
  // The chat module's propose_order tool (F7) creates proposals through this service.
  exports: [ProposalsService],
})
export class ProposalsModule {}
