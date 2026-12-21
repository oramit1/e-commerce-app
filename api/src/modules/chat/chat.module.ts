import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/configuration.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ProductsModule } from '../products/products.module.js';
import { ProposalsModule } from '../proposals/proposals.module.js';
import { CHAT_TIMEOUTS, type ChatTimeouts } from './chat.constants.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { CLOCK, systemClock } from './clock.js';
import { LLM_CLIENT } from './llm/llm-client.js';
import { createLlmClient } from './llm/llm-client.factory.js';
import { CATALOG_PORT } from './ports/catalog.port.js';
import {
  InProcessCatalogAdapter,
  InProcessOrdersAdapter,
  InProcessProposalsAdapter,
} from './ports/in-process.adapters.js';
import { ORDERS_PORT } from './ports/orders.port.js';
import { PROPOSALS_PORT } from './ports/proposals.port.js';
import { ChatRateLimiter } from './rate-limit/chat-rate-limiter.js';
import { ToolRegistry } from './tools/tool-registry.js';

/** The assistant. It reaches the rest of the app only through the three ports. */
@Module({
  imports: [ProductsModule, OrdersModule, ProposalsModule],
  controllers: [ChatController],
  providers: [
    ChatService,
    ToolRegistry,
    ChatRateLimiter,
    { provide: CLOCK, useValue: systemClock },
    {
      provide: CHAT_TIMEOUTS,
      inject: [ConfigService],
      useFactory: (config: ConfigService): ChatTimeouts => {
        const { callTimeoutMs, turnBudgetMs } =
          config.getOrThrow<AppConfig>(APP_CONFIG).llm;
        return { callTimeoutMs, turnBudgetMs };
      },
    },
    { provide: CATALOG_PORT, useClass: InProcessCatalogAdapter },
    { provide: ORDERS_PORT, useClass: InProcessOrdersAdapter },
    { provide: PROPOSALS_PORT, useClass: InProcessProposalsAdapter },
    {
      // Tests override this token with a scripted MockLlmClient.
      provide: LLM_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createLlmClient(config.getOrThrow<AppConfig>(APP_CONFIG).llm),
    },
  ],
})
export class ChatModule {}
