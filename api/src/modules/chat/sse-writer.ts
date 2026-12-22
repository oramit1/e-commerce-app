import type { Response } from 'express';

/** The parts of an Express response an event stream uses (a plain fake in tests). */
export type SseResponse = Pick<
  Response,
  | 'status'
  | 'setHeader'
  | 'flushHeaders'
  | 'write'
  | 'end'
  | 'on'
  | 'writableEnded'
  | 'destroyed'
>;

export const SSE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
  // Stops proxies such as nginx from buffering the stream.
  'X-Accel-Buffering': 'no',
};

/**
 * Writes Server-Sent Events to one response: `id` / `event` / one-line JSON `data`, a `: ping`
 * comment every heartbeat, and nothing at all once the response is closed. Opening it sends the
 * headers at once, so anything that should fail as a normal JSON error must run before.
 */
export class SseWriter {
  private nextId = 1;
  private readonly heartbeat: NodeJS.Timeout;
  private readonly disconnect = new AbortController();

  constructor(
    private readonly res: SseResponse,
    heartbeatMs: number,
  ) {
    res.status(200);
    for (const [name, value] of Object.entries(SSE_HEADERS)) {
      res.setHeader(name, value);
    }
    res.flushHeaders();
    this.heartbeat = setInterval(
      () => this.writeRaw(': ping\n\n'),
      heartbeatMs,
    );
    // The response's 'close', not the request's: for a POST, Node closes the request as soon as
    // its body has been read. Closed before we ended it means the client went away.
    res.on('close', () => {
      clearInterval(this.heartbeat);
      if (!res.writableEnded) {
        this.disconnect.abort();
      }
    });
  }

  /** Aborts when the client disconnects before the stream ended. */
  get signal(): AbortSignal {
    return this.disconnect.signal;
  }

  /** Writes one event; returns false (and writes nothing) once the stream is closed. */
  send(event: string, data: unknown): boolean {
    // JSON.stringify escapes line breaks, so `data` is always a single line.
    const id = this.nextId;
    const written = this.writeRaw(
      `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
    );
    if (written) this.nextId += 1;
    return written;
  }

  end(): void {
    clearInterval(this.heartbeat);
    if (this.isOpen) {
      this.res.end();
    }
  }

  private get isOpen(): boolean {
    return !this.res.writableEnded && !this.res.destroyed;
  }

  private writeRaw(text: string): boolean {
    if (!this.isOpen) {
      return false;
    }
    this.res.write(text);
    return true;
  }
}
