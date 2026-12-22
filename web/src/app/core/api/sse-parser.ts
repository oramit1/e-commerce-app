/** One server-sent event: its name (default `message`), its data lines joined with `\n`, its id. */
export interface SseMessage {
  event: string;
  data: string;
  id?: string;
}

const LINE_BREAK = /\r\n|\r|\n/;

/**
 * Incremental Server-Sent Events parser (the WHATWG event-stream format): feed it text as it
 * arrives, in chunks of any size, and it returns the events completed so far. Handles events split
 * across chunks, several events in one chunk, multi-line `data`, `\r\n` / `\r` / `\n` line endings
 * (also a `\r\n` split between chunks) and comment lines such as `: ping`.
 */
export class SseParser {
  private buffer = '';
  private event = '';
  private data: string[] = [];
  private id: string | undefined;

  push(text: string): SseMessage[] {
    this.buffer += text;
    const messages: SseMessage[] = [];
    for (;;) {
      const match = LINE_BREAK.exec(this.buffer);
      if (!match) break;
      // A trailing `\r` may be the first half of a `\r\n` that the next chunk completes.
      if (match[0] === '\r' && match.index === this.buffer.length - 1) break;
      const line = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      const message = this.readLine(line);
      if (message) messages.push(message);
    }
    return messages;
  }

  private readLine(line: string): SseMessage | undefined {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) return undefined; // comment, e.g. the heartbeat
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const raw = colon === -1 ? '' : line.slice(colon + 1);
    const value = raw.startsWith(' ') ? raw.slice(1) : raw;
    if (field === 'data') this.data.push(value);
    if (field === 'event') this.event = value;
    if (field === 'id') this.id = value;
    return undefined;
  }

  /** A blank line ends an event; one without data is dropped, as the format says. */
  private dispatch(): SseMessage | undefined {
    const message: SseMessage | undefined =
      this.data.length > 0
        ? {
            event: this.event || 'message',
            data: this.data.join('\n'),
            ...(this.id === undefined ? {} : { id: this.id }),
          }
        : undefined;
    this.event = '';
    this.data = [];
    return message;
  }
}
