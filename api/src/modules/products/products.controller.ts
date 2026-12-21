import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { uuidPipe } from '../../common/pipes/uuid.pipe.js';
import type { CursorPage } from '../../common/pagination/cursor-page.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ListProductsQuery } from './dto/list-products.query.js';
import type { ProductResponse } from './dto/product.response.js';
import { StockAdjustmentDto } from './dto/stock-adjustment.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { ProductsService } from './products.service.js';

const ID_PIPE = uuidPipe('id');

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  list(
    @Query() query: ListProductsQuery,
    @CurrentUser() user: AuthUser,
  ): Promise<CursorPage<ProductResponse>> {
    return this.productsService.list(query, user);
  }

  @Get(':id')
  getById(
    @Param('id', ID_PIPE) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ProductResponse> {
    return this.productsService.getById(id, user);
  }

  @Roles(UserRole.ADMIN)
  @Post()
  create(@Body() dto: CreateProductDto): Promise<ProductResponse> {
    return this.productsService.create(dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id')
  update(
    @Param('id', ID_PIPE) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductResponse> {
    return this.productsService.update(id, dto);
  }

  @Roles(UserRole.ADMIN)
  @Post(':id/stock-adjustments')
  @HttpCode(HttpStatus.OK)
  adjustStock(
    @Param('id', ID_PIPE) id: string,
    @Body() dto: StockAdjustmentDto,
  ): Promise<ProductResponse> {
    return this.productsService.adjustStock(id, dto.delta);
  }
}
