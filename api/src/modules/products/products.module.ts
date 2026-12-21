import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService],
  // The chat assistant's catalog adapter searches through this service.
  exports: [ProductsService],
})
export class ProductsModule {}
