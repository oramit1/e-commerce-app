import type { CatalogPort } from '../ports/catalog.port.js';
import { fail, type ChatTool } from './chat-tool.js';
import { asArgs, checkUuid } from './tool-args.js';
import { toChatProduct } from './tool-format.js';

export interface GetProductArgs {
  productId: string;
}

export const PRODUCT_NOT_FOUND = 'Product not found';

export function getProductTool(catalog: CatalogPort): ChatTool<GetProductArgs> {
  return {
    name: 'get_product',
    description:
      'Get one active product by its productId (from search_products): name, description, price and stock.',
    parameters: {
      type: 'object',
      properties: {
        productId: { type: 'string', description: 'The product id (UUID)' },
      },
      required: ['productId'],
    },
    validate(raw) {
      const args = asArgs(raw, ['productId']);
      if (typeof args === 'string') return fail(args);
      const error = checkUuid(args.productId, 'productId');
      return error
        ? fail(error)
        : { ok: true, args: { productId: args.productId as string } };
    },
    async execute({ productId }, user) {
      const product = await catalog.getById(user, productId);
      if (!product) return fail(PRODUCT_NOT_FOUND);
      const chatProduct = toChatProduct(product);
      return {
        ok: true,
        data: { product: chatProduct },
        products: [chatProduct],
      };
    },
  };
}
