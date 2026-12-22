import { EventEmitter } from 'node:events';
import { SSE_HEADERS, SseWriter, type SseResponse } from './sse-writer.js';

const HEARTBEAT_MS = 15_000;

/** Just enough of an Express response: records what was written and when it ended. */
class FakeResponse extends EventEmitter {
  statusCode = 0;
  readonly headers: Record<string, string> = {};
  headersFlushed = false;
  writableEnded = false;
  destroyed = false;
  readonly written: string[] = [];

  status(code: number): this {
    this.statusCode = code;
    return this;
  }
  setHeader(name: string, value: string): this {
    this.headers[name] = value;
    return this;
  }
  flushHeaders(): void {
    this.headersFlushed = true;
  }
  write(chunk: string): boolean {
    this.written.push(chunk);
    return true;
  }
  end(): this {
    this.writableEnded = true;
    this.emit('close');
    return this;
  }
  /** The client goes away: Node destroys the socket and the response emits 'close'. */
  disconnect(): void {
    this.destroyed = true;
    this.emit('close');
  }
}

function open() {
  const res = new FakeResponse();
  const sse = new SseWriter(res as unknown as SseResponse, HEARTBEAT_MS);
  return { res, sse };
}

describe('SseWriter', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends 200 with the event-stream headers at once, before any event', () => {
    const { res } = open();
    expect(res.statusCode).toBe(200);
    expect(res.headers).toEqual(SSE_HEADERS);
    expect(res.headers['X-Accel-Buffering']).toBe('no');
    expect(res.headersFlushed).toBe(true);
    expect(res.written).toEqual([]);
  });

  it('writes id / event / one-line JSON data with ids increasing from 1', () => {
    const { res, sse } = open();
    sse.send('delta', { text: 'line one\nline two' });
    sse.send('done', { reply: 'ok' });
    expect(res.written).toEqual([
      'id: 1\nevent: delta\ndata: {"text":"line one\\nline two"}\n\n',
      'id: 2\nevent: done\ndata: {"reply":"ok"}\n\n',
    ]);
  });

  it('writes nothing after the stream ended or the client went away', () => {
    const ended = open();
    ended.sse.end();
    expect(ended.sse.send('delta', { text: 'late' })).toBe(false);
    expect(ended.res.written).toEqual([]);

    const gone = open();
    gone.res.disconnect();
    expect(gone.sse.send('delta', { text: 'late' })).toBe(false);
    expect(gone.res.written).toEqual([]);
  });

  it('pings every heartbeat while open and stops on close', () => {
    vi.useFakeTimers();
    const { res, sse } = open();
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(res.written).toEqual([': ping\n\n', ': ping\n\n']);

    sse.end();
    vi.advanceTimersByTime(HEARTBEAT_MS * 3);
    expect(res.written).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the heartbeat when the client disconnects (ST1)', () => {
    vi.useFakeTimers();
    const { res } = open();
    res.disconnect();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts its signal when the client disconnects, not when the stream ends normally', () => {
    const gone = open();
    gone.res.disconnect();
    expect(gone.sse.signal.aborted).toBe(true);

    const finished = open();
    finished.sse.end();
    expect(finished.sse.signal.aborted).toBe(false);
  });
});
