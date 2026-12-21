import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import type { CursorPage } from '../../common/pagination/cursor-page.js';
import { uuidPipe } from '../../common/pipes/uuid.pipe.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import { ListOrdersQuery } from './dto/list-orders.query.js';
import type { OrderResponse } from './dto/order.response.js';
import { PlaceOrderDto } from './dto/place-order.dto.js';
import { OrdersService } from './orders.service.js';

const ID_PIPE = uuidPipe('id');

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  /** Customers only: admins get 403 (A7). The owner is always the token's user. */
  @Roles(UserRole.CUSTOMER)
  @Post()
  placeOrder(
    @CurrentUser() user: AuthUser,
    @Body() dto: PlaceOrderDto,
  ): Promise<OrderResponse> {
    return this.ordersService.placeOrder(user, dto);
  }

  @Get()
  list(
    @Query() query: ListOrdersQuery,
    @CurrentUser() user: AuthUser,
  ): Promise<CursorPage<OrderResponse>> {
    return this.ordersService.list(query, user);
  }

  @Get(':id')
  getById(
    @Param('id', ID_PIPE) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderResponse> {
    return this.ordersService.getById(id, user);
  }
}
