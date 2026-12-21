import { PG_INTEGER_MAX } from '../../orders/orders.constants.js';
import { MAX_SEARCH_QUERY_CHARS } from '../chat.constants.js';
import type { CatalogPort } from '../ports/catalog.port.js';
import { fail, type ChatTool } from './chat-tool.js';
import { asArgs, checkInt, checkText, firstError } from './tool-args.js';
import { toChatProduct } from './tool-format.js';

export interface SearchProductsArgs {
  query: string;
  maxPriceCents?: number;
}

export function searchProductsTool(
  catalog: CatalogPort,
): ChatTool<SearchProductsArgs> {
  return {
    name: 'search_products',
    description:
      'Search the active catalog by product name. Use one or two short keywords (e.g. "mug"). ' +
      'Returns up to 10 products with id, name, description, price and stock.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keywords from the product name',
          maxLength: MAX_SEARCH_QUERY_CHARS,
        },
        maxPriceCents: {
          type: 'integer',
          description:
            'Optional maximum price in agorot (cents), e.g. 5000 for ₪50.00',
          minimum: 0,
        },
      },
      required: ['query'],
    },
    validate(raw) {
      const args = asArgs(raw, ['query', 'maxPriceCents']);
      if (typeof args === 'string') return fail(args);
      const error = firstError(
        checkText(args.query, 'query', MAX_SEARCH_QUERY_CHARS),
        args.maxPriceCents === undefined
          ? undefined
          : checkInt(
              args.maxPriceCents,
              'maxPriceCents',
              0,
              Number.MAX_SAFE_INTEGER,
            ),
      );
      if (error) return fail(error);
      return {
        ok: true,
        args: {
          query: (args.query as string).trim(),
          // Prices fit a Postgres INTEGER, so a larger limit means "no limit".
          ...(args.maxPriceCents === undefined
            ? {}
            : {
                maxPriceCents: Math.min(
                  args.maxPriceCents as number,
                  PG_INTEGER_MAX,
                ),
              }),
        },
      };
    },
    async execute({ query, maxPriceCents }) {
      const products = (await catalog.search(query, maxPriceCents)).map(
        toChatProduct,
      );
      return { ok: true, data: { products }, products };
    },
  };
}
