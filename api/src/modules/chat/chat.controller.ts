import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import { eventData } from './chat-events.js';
import { SSE_HEARTBEAT_MS } from './chat.constants.js';
import { ChatService } from './chat.service.js';
import { ChatRequestDto } from './dto/chat-request.dto.js';
import type { ChatResponse } from './dto/chat.response.js';
import { ChatRateLimiter } from './rate-limit/chat-rate-limiter.js';
import { SseWriter } from './sse-writer.js';

@Controller('chat')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(
    private readonly chatService: ChatService,
    private readonly rateLimiter: ChatRateLimiter,
  ) {}

  /** Customers only: admins get 403 (L1). The user always comes from the token. */
  @Roles(UserRole.CUSTOMER)
  @Post()
  @HttpCode(HttpStatus.OK)
  reply(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChatRequestDto,
  ): Promise<ChatResponse> {
    this.rateLimiter.consume(user.id);
    return this.chatService.reply(user, dto.messages);
  }

  /**
   * The same turn as server-sent events (F9). Guards, validation and the rate limit all run
   * before the first header, so 400/401/403/429 are normal JSON errors (ST3); after that, every
   * outcome is an event and the response always ends here, never in the JSON error filter.
   */
  @Roles(UserRole.CUSTOMER)
  @Post('stream')
  async stream(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    this.rateLimiter.consume(user.id); // a stream counts as one message
    const sse = new SseWriter(res, SSE_HEARTBEAT_MS);
    try {
      await this.chatService.stream(
        user,
        dto.messages,
        { emit: (event) => sse.send(event.type, eventData(event)) },
        sse.signal,
      );
    } catch (error) {
      // stream() reports its own failures as events; this only guards the already-started response.
      this.logger.error(
        'POST /chat/stream failed after the headers were sent',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      sse.end();
    }
  }
}
