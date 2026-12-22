import type { ErrorResponseBody } from '../../common/filters/all-exceptions.filter.js';
import type { ProposalResponse } from '../proposals/dto/proposal.response.js';
import type { ChatProduct } from './dto/chat-product.js';

/** What the assistant is doing right now; shown to the customer while a reply streams. */
export type ChatStep =
  'thinking' | 'searching_products' | 'checking_orders' | 'preparing_proposal';

/**
 * Everything one chat turn produces, in order (F9 spec §1). `POST /chat` collects these into one
 * response; `POST /chat/stream` writes each as a server-sent event.
 */
export type ChatEvent =
  | { type: 'status'; step: ChatStep }
  /** Always the full current list (newest first, deduped, ≤ 10): the client replaces it. */
  | { type: 'products'; products: ChatProduct[] }
  | { type: 'proposal'; proposal: ProposalResponse }
  | { type: 'delta'; text: string }
  /** All the turn's text, joined. Terminal. */
  | { type: 'done'; reply: string }
  /** Terminal. */
  | { type: 'error'; error: ErrorResponseBody };

export interface ChatEventSink {
  emit(event: ChatEvent): void;
}

/** Unknown tools have no step: the model gets an error result and nothing is shown. */
export const STEP_BY_TOOL: Readonly<Record<string, ChatStep>> = {
  search_products: 'searching_products',
  get_product: 'searching_products',
  list_my_orders: 'checking_orders',
  get_my_order: 'checking_orders',
  summarize_my_orders: 'checking_orders',
  propose_order: 'preparing_proposal',
};

/** The `data` of the server-sent event for a chat event (its name is the event's type). */
export function eventData(event: ChatEvent): unknown {
  switch (event.type) {
    case 'status':
      return { step: event.step };
    case 'products':
      return { products: event.products };
    case 'proposal':
      return { proposal: event.proposal };
    case 'delta':
      return { text: event.text };
    case 'done':
      return { reply: event.reply };
    case 'error':
      return event.error;
  }
}
