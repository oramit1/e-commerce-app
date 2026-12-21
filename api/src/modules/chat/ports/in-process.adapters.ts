import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../common/auth/auth-user.js';
import { NotFoundError } from '../../../common/errors/app-error.js';
import type { OrderResponse } from '../../orders/dto/order.response.js';
import type { OrderLineInput } from '../../orders/order-items.js';
import {
  OrdersService,
  type OrderSummary,
} from '../../orders/orders.service.js';
import type { ProductResponse } from '../../products/dto/product.response.js';
import { ProductsService } from '../../products/products.service.js';
import type { ProposalResponse } from '../../proposals/dto/proposal.response.js';
import { ProposalsService } from '../../proposals/proposals.service.js';
import { ASSISTANT_TIME_ZONE, MAX_SEARCH_RESULTS } from '../chat.constants.js';
import type { CatalogPort, CatalogProduct } from './catalog.port.js';
import type { OrderListOptions, OrdersPort } from './orders.port.js';
import type { ProposalsPort } from './proposals.port.js';

/**
 * Adapters that call the existing services in-process. Swapping these for HTTP clients is all it
 * would take to move the chat module into its own service (architecture §5.1).
 */
@Injectable()
export class InProcessCatalogAdapter implements CatalogPort {
  constructor(private readonly products: ProductsService) {}

  async search(
    query: string,
    maxPriceCents?: number,
  ): Promise<CatalogProduct[]> {
    const found = await this.products.searchActive(
      query,
      maxPriceCents,
      MAX_SEARCH_RESULTS,
    );
    return found.map(toCatalogProduct);
  }

  async getById(
    user: AuthUser,
    productId: string,
  ): Promise<CatalogProduct | null> {
    return nullIfNotFound(async () =>
      toCatalogProduct(await this.products.getById(productId, user)),
    );
  }
}

@Injectable()
export class InProcessOrdersAdapter implements OrdersPort {
  constructor(private readonly orders: OrdersService) {}

  listMine(
    user: AuthUser,
    options: OrderListOptions,
  ): Promise<OrderResponse[]> {
    return this.orders.listOwn(user, options.limit, {
      from: options.from,
      to: options.to,
      timeZone: ASSISTANT_TIME_ZONE,
    });
  }

  getMine(user: AuthUser, orderId: string): Promise<OrderResponse | null> {
    return nullIfNotFound(() => this.orders.getById(orderId, user));
  }

  summarizeMine(
    user: AuthUser,
    from: string,
    to: string,
  ): Promise<OrderSummary> {
    return this.orders.summarize(user, {
      from,
      to,
      timeZone: ASSISTANT_TIME_ZONE,
    });
  }
}

@Injectable()
export class InProcessProposalsAdapter implements ProposalsPort {
  constructor(private readonly proposals: ProposalsService) {}

  create(
    user: AuthUser,
    items: readonly OrderLineInput[],
  ): Promise<ProposalResponse> {
    return this.proposals.create(user, items);
  }
}

function toCatalogProduct(product: ProductResponse): CatalogProduct {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    stock: product.stock,
  };
}

async function nullIfNotFound<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof NotFoundError) {
      return null;
    }
    throw error;
  }
}
