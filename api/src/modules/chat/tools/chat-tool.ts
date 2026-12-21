import type { AuthUser } from '../../../common/auth/auth-user.js';
import type { ProposalResponse } from '../../proposals/dto/proposal.response.js';
import type { ChatProduct } from '../dto/chat-product.js';
import type { JsonSchema } from '../llm/llm-client.js';

export type Validated<A> = { ok: true; args: A } | { ok: false; error: string };

/**
 * What a tool returns. `data` / `error` go to the model. `products` and `proposal` are collected
 * by the chat loop for the HTTP response only; they are never sent to the model.
 */
export type ToolResult =
  | {
      ok: true;
      data: unknown;
      products?: ChatProduct[];
      proposal?: ProposalResponse;
    }
  | { ok: false; error: string };

/**
 * One tool the model may call. There is never a user id argument: `execute` receives the user
 * from the request's JWT. `validate` treats args as untrusted input; `execute` runs only on success.
 * `execute` may throw domain errors; the registry turns them into error results.
 */
export interface ChatTool<A = unknown> {
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonSchema;
  validate(args: unknown): Validated<A>;
  execute(args: A, user: AuthUser): Promise<ToolResult>;
}

export const fail = (error: string): { ok: false; error: string } => ({
  ok: false,
  error,
});
