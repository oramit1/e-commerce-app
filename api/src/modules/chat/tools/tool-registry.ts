import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../../common/auth/auth-user.js';
import {
  NotFoundError,
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../../common/errors/app-error.js';
import type { FieldError } from '../../../common/errors/app-error.js';
import type { ToolCall, ToolDeclaration } from '../llm/llm-client.js';
import { CATALOG_PORT, type CatalogPort } from '../ports/catalog.port.js';
import { ORDERS_PORT, type OrdersPort } from '../ports/orders.port.js';
import { PROPOSALS_PORT, type ProposalsPort } from '../ports/proposals.port.js';
import { fail, type ChatTool, type ToolResult } from './chat-tool.js';
import { getMyOrderTool } from './get-my-order.tool.js';
import { getProductTool } from './get-product.tool.js';
import { listMyOrdersTool } from './list-my-orders.tool.js';
import { proposeOrderTool } from './propose-order.tool.js';
import { searchProductsTool } from './search-products.tool.js';
import { summarizeMyOrdersTool } from './summarize-my-orders.tool.js';

export const PROPOSE_ORDER_TOOL = 'propose_order';
export const GENERIC_TOOL_ERROR = 'Something went wrong';

/** A tool with its argument type sealed inside: the only way to run it is validate-then-execute. */
interface RunnableTool {
  declaration: ToolDeclaration;
  run(rawArgs: unknown, user: AuthUser): Promise<ToolResult>;
}

function runnable<A>(tool: ChatTool<A>): RunnableTool {
  return {
    declaration: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
    run(rawArgs, user) {
      const validated = tool.validate(rawArgs);
      // Invalid arguments never reach execute (S3).
      return validated.ok
        ? tool.execute(validated.args, user)
        : Promise.resolve(fail(validated.error));
    },
  };
}

/** Every tool the model can call. None takes a user id; the user always comes from the JWT. */
@Injectable()
export class ToolRegistry {
  private readonly logger = new Logger(ToolRegistry.name);
  private readonly tools: ReadonlyMap<string, RunnableTool>;

  constructor(
    @Inject(CATALOG_PORT) catalog: CatalogPort,
    @Inject(ORDERS_PORT) orders: OrdersPort,
    @Inject(PROPOSALS_PORT) proposals: ProposalsPort,
  ) {
    const tools = [
      runnable(searchProductsTool(catalog)),
      runnable(getProductTool(catalog)),
      runnable(listMyOrdersTool(orders)),
      runnable(getMyOrderTool(orders)),
      runnable(summarizeMyOrdersTool(orders)),
      runnable(proposeOrderTool(proposals)),
    ];
    this.tools = new Map(tools.map((tool) => [tool.declaration.name, tool]));
  }

  declarations(): ToolDeclaration[] {
    return [...this.tools.values()].map((tool) => tool.declaration);
  }

  /** Never throws: every failure becomes an error result the model can react to. */
  async run(call: ToolCall, user: AuthUser): Promise<ToolResult> {
    const tool = this.tools.get(call.name);
    if (!tool) {
      return fail(`Unknown tool: ${call.name}`); // S4
    }
    try {
      return await tool.run(call.args, user);
    } catch (error) {
      const message = domainErrorMessage(error);
      if (message !== undefined) {
        return fail(message);
      }
      // Logged without arguments or results: they may contain customer data (L7).
      this.logger.error(
        `Tool ${call.name} failed`,
        error instanceof Error ? error.stack : String(error),
      );
      return fail(GENERIC_TOOL_ERROR);
    }
  }
}

/** Expected business errors become one short sentence; anything else returns undefined. */
function domainErrorMessage(error: unknown): string | undefined {
  if (error instanceof ProductNotFoundError) {
    return `Product ${productIdOf(error)} not found`;
  }
  if (error instanceof ProductUnavailableError) {
    return `Product ${productIdOf(error)} is no longer available`;
  }
  if (error instanceof ValidationError) {
    const fieldErrors = (error.details ?? []) as FieldError[];
    return `Invalid request: ${fieldErrors.flatMap((e) => e.messages).join('; ')}`;
  }
  if (error instanceof NotFoundError) {
    return error.message;
  }
  return undefined;
}

function productIdOf(
  error: ProductNotFoundError | ProductUnavailableError,
): string {
  const details = error.details as { productId?: unknown } | undefined;
  return typeof details?.productId === 'string' ? details.productId : '';
}
