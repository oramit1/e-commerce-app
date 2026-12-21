import {
  MAX_ORDER_LINES,
  MAX_QUANTITY_PER_LINE,
} from '../../orders/orders.constants.js';
import type { OrderLineInput } from '../../orders/order-items.js';
import type { ProposalsPort } from '../ports/proposals.port.js';
import { fail, type ChatTool } from './chat-tool.js';
import { asArgs, checkInt, checkUuid, firstError } from './tool-args.js';

export interface ProposeOrderArgs {
  items: OrderLineInput[];
}

/**
 * The model's only write: it creates a proposal, never an order, and never changes stock.
 * The customer buys only by pressing Confirm, which calls POST /order-proposals/:id/confirm.
 */
export function proposeOrderTool(
  proposals: ProposalsPort,
): ChatTool<ProposeOrderArgs> {
  return {
    name: 'propose_order',
    description:
      'Prepare an order for the customer to review. This does NOT buy anything: the customer sees ' +
      'a card and must press Confirm. Call it at most once per reply.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_ORDER_LINES,
          items: {
            type: 'object',
            properties: {
              productId: {
                type: 'string',
                description: 'The product id (UUID)',
              },
              quantity: {
                type: 'integer',
                minimum: 1,
                maximum: MAX_QUANTITY_PER_LINE,
              },
            },
            required: ['productId', 'quantity'],
          },
        },
      },
      required: ['items'],
    },
    validate(raw) {
      const args = asArgs(raw, ['items']);
      if (typeof args === 'string') return fail(args);
      const { items } = args;
      if (
        !Array.isArray(items) ||
        items.length < 1 ||
        items.length > MAX_ORDER_LINES
      ) {
        return fail(`items must be a list of 1 to ${MAX_ORDER_LINES} lines`);
      }
      const lines: OrderLineInput[] = [];
      for (const [index, raw] of items.entries()) {
        const item = asArgs(raw, ['productId', 'quantity']);
        if (typeof item === 'string') return fail(`items[${index}]: ${item}`);
        const error = firstError(
          checkUuid(item.productId, `items[${index}].productId`),
          checkInt(
            item.quantity,
            `items[${index}].quantity`,
            1,
            MAX_QUANTITY_PER_LINE,
          ),
        );
        if (error) return fail(error);
        lines.push({
          productId: item.productId as string,
          quantity: item.quantity as number,
        });
      }
      return { ok: true, args: { items: lines } };
    },
    async execute({ items }, user) {
      const proposal = await proposals.create(user, items);
      return {
        ok: true,
        // The card shows prices and totals; the model only gets what it needs to talk about it.
        data: {
          proposalId: proposal.id,
          items: proposal.items.map((item) => ({
            name: item.productName,
            quantity: item.quantity,
          })),
          totalFormatted: proposal.totalFormatted,
          warnings: proposal.warnings,
        },
        proposal,
      };
    },
  };
}
