import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { uuidPipe } from '../../common/pipes/uuid.pipe.js';
import type { OrderResponse } from '../orders/dto/order.response.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import type { ProposalResponse } from './dto/proposal.response.js';
import { ProposalsService } from './proposals.service.js';

const ID_PIPE = uuidPipe('id');

/** There is no create endpoint: only the chat's propose_order tool creates proposals (F7). */
@Controller('order-proposals')
export class ProposalsController {
  constructor(private readonly proposalsService: ProposalsService) {}

  /**
   * 201 with a new order; 200 with the same order when the proposal was already confirmed (X1).
   * Customers only: admins get 403 (L1).
   */
  @Roles(UserRole.CUSTOMER)
  @Post(':id/confirm')
  async confirm(
    @Param('id', ID_PIPE) id: string,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderResponse> {
    const { order, created } = await this.proposalsService.confirm(id, user);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return order;
  }

  @Roles(UserRole.CUSTOMER)
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', ID_PIPE) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ProposalResponse> {
    return this.proposalsService.cancel(id, user);
  }
}
