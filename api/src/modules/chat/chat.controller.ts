import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import { ChatService } from './chat.service.js';
import { ChatRequestDto } from './dto/chat-request.dto.js';
import type { ChatResponse } from './dto/chat.response.js';
import { ChatRateLimiter } from './rate-limit/chat-rate-limiter.js';

@Controller('chat')
export class ChatController {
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
}
