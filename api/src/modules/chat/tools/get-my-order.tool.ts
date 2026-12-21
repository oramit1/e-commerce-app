import type { OrdersPort } from '../ports/orders.port.js';
import { fail, type ChatTool } from './chat-tool.js';
import { asArgs, checkUuid } from './tool-args.js';
import { toModelOrder } from './tool-format.js';

export interface GetMyOrderArgs {
  orderId: string;
}

/** Same answer for a missing order and someone else's order, so neither is revealed (S2). */
export const ORDER_NOT_FOUND = 'Order not found';

export function getMyOrderTool(orders: OrdersPort): ChatTool<GetMyOrderArgs> {
  return {
    name: 'get_my_order',
    description:
      "Get one of the current customer's own orders by its orderId, with items.",
    parameters: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'The order id (UUID)' },
      },
      required: ['orderId'],
    },
    validate(raw) {
      const args = asArgs(raw, ['orderId']);
      if (typeof args === 'string') return fail(args);
      const error = checkUuid(args.orderId, 'orderId');
      return error
        ? fail(error)
        : { ok: true, args: { orderId: args.orderId as string } };
    },
    async execute({ orderId }, user) {
      const order = await orders.getMine(user, orderId);
      return order
        ? { ok: true, data: { order: toModelOrder(order) } }
        : fail(ORDER_NOT_FOUND);
    },
  };
}
