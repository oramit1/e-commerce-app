import {
  DEFAULT_ORDERS_PER_TOOL_CALL,
  MAX_ORDERS_PER_TOOL_CALL,
} from '../chat.constants.js';
import type { OrdersPort } from '../ports/orders.port.js';
import { fail, type ChatTool } from './chat-tool.js';
import {
  asArgs,
  checkDate,
  checkInt,
  checkRange,
  firstError,
} from './tool-args.js';
import { toModelOrder } from './tool-format.js';

export interface ListMyOrdersArgs {
  limit: number;
  from?: string;
  to?: string;
}

export function listMyOrdersTool(
  orders: OrdersPort,
): ChatTool<ListMyOrdersArgs> {
  return {
    name: 'list_my_orders',
    description:
      "List the current customer's own orders, newest first, with items. Optional date filter " +
      '(YYYY-MM-DD, both days included, Israel time).',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          description: `How many orders (1–${MAX_ORDERS_PER_TOOL_CALL}, default ${DEFAULT_ORDERS_PER_TOOL_CALL})`,
          minimum: 1,
          maximum: MAX_ORDERS_PER_TOOL_CALL,
        },
        from: { type: 'string', description: 'First day, YYYY-MM-DD' },
        to: { type: 'string', description: 'Last day, YYYY-MM-DD' },
      },
    },
    validate(raw) {
      const args = asArgs(raw ?? {}, ['limit', 'from', 'to']);
      if (typeof args === 'string') return fail(args);
      const { limit = DEFAULT_ORDERS_PER_TOOL_CALL, from, to } = args;
      const error = firstError(
        checkInt(limit, 'limit', 1, MAX_ORDERS_PER_TOOL_CALL),
        from === undefined ? undefined : checkDate(from, 'from'),
        to === undefined ? undefined : checkDate(to, 'to'),
      );
      if (error) return fail(error);
      const rangeError =
        typeof from === 'string' && typeof to === 'string'
          ? checkRange(from, to)
          : undefined;
      if (rangeError) return fail(rangeError);
      return {
        ok: true,
        args: {
          limit: limit as number,
          ...(from === undefined ? {} : { from: from as string }),
          ...(to === undefined ? {} : { to: to as string }),
        },
      };
    },
    async execute(args, user) {
      const found = await orders.listMine(user, args);
      return { ok: true, data: { orders: found.map(toModelOrder) } };
    },
  };
}
