import { formatCents } from '../../../common/money/format-cents.js';
import type { OrdersPort } from '../ports/orders.port.js';
import { fail, type ChatTool } from './chat-tool.js';
import { asArgs, checkDate, checkRange, firstError } from './tool-args.js';

export interface SummarizeMyOrdersArgs {
  from: string;
  to: string;
}

/** Totals are computed in SQL; the model must never add up money itself (S10). */
export function summarizeMyOrdersTool(
  orders: OrdersPort,
): ChatTool<SummarizeMyOrdersArgs> {
  return {
    name: 'summarize_my_orders',
    description:
      "Count and total spent of the current customer's own orders between two days " +
      '(YYYY-MM-DD, both included, Israel time). Use this for every "how much did I spend" question.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'First day, YYYY-MM-DD' },
        to: { type: 'string', description: 'Last day, YYYY-MM-DD' },
      },
      required: ['from', 'to'],
    },
    validate(raw) {
      const args = asArgs(raw, ['from', 'to']);
      if (typeof args === 'string') return fail(args);
      const error = firstError(
        checkDate(args.from, 'from'),
        checkDate(args.to, 'to'),
      );
      if (error) return fail(error);
      const from = args.from as string;
      const to = args.to as string;
      const rangeError = checkRange(from, to);
      return rangeError ? fail(rangeError) : { ok: true, args: { from, to } };
    },
    async execute({ from, to }, user) {
      const { orderCount, totalCents } = await orders.summarizeMine(
        user,
        from,
        to,
      );
      return {
        ok: true,
        data: {
          from,
          to,
          orderCount,
          totalCents,
          totalFormatted: formatCents(totalCents),
        },
      };
    },
  };
}
