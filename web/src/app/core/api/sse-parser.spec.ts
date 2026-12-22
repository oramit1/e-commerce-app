import { SseParser } from './sse-parser';

const all = (parser: SseParser, ...chunks: string[]) => chunks.flatMap((c) => parser.push(c));

describe('SseParser', () => {
  it('reads id, event and data', () => {
    expect(new SseParser().push('id: 1\nevent: delta\ndata: {"text":"hi"}\n\n')).toEqual([
      { id: '1', event: 'delta', data: '{"text":"hi"}' },
    ]);
  });

  it('completes an event split across chunks, even mid-line', () => {
    const parser = new SseParser();
    expect(parser.push('id: 1\nevent: del')).toEqual([]);
    expect(parser.push('ta\ndata: {"te')).toEqual([]);
    expect(parser.push('xt":"hi"}\n')).toEqual([]);
    expect(parser.push('\n')).toEqual([{ id: '1', event: 'delta', data: '{"text":"hi"}' }]);
  });

  it('returns several events from one chunk, in order', () => {
    expect(
      new SseParser().push('event: a\ndata: 1\n\nevent: b\ndata: 2\n\nevent: c\ndata: 3\n\n'),
    ).toEqual([
      { event: 'a', data: '1' },
      { event: 'b', data: '2' },
      { event: 'c', data: '3' },
    ]);
  });

  it('joins multi-line data with \\n', () => {
    expect(new SseParser().push('data: one\ndata: two\n\n')).toEqual([
      { event: 'message', data: 'one\ntwo' },
    ]);
  });

  it('accepts \\r\\n and \\r line endings, also a \\r\\n split between chunks', () => {
    expect(
      new SseParser().push('event: a\r\ndata: 1\r\n\r\nevent: b\rdata: 2\r\r: next\n'),
    ).toEqual([
      { event: 'a', data: '1' },
      { event: 'b', data: '2' },
    ]);
    expect(all(new SseParser(), 'event: a\r', '\ndata: 1\r', '\n\r', '\n')).toEqual([
      { event: 'a', data: '1' },
    ]);
  });

  it('skips comment lines such as the heartbeat', () => {
    expect(
      all(new SseParser(), ': ping\n\n', 'event: a\n: ping\ndata: 1\n\n', ': ping\n\n'),
    ).toEqual([{ event: 'a', data: '1' }]);
  });

  it('waits for the next chunk when a chunk ends in \\r (it may be half of \\r\\n)', () => {
    const parser = new SseParser();
    expect(parser.push('data: 1\r\r')).toEqual([]);
    expect(parser.push('data: 2\n\n')).toEqual([
      { event: 'message', data: '1' },
      { event: 'message', data: '2' },
    ]);
  });

  it('keeps a trailing partial line until its line break arrives', () => {
    const parser = new SseParser();
    expect(parser.push('event: a\ndata: par')).toEqual([]);
    expect(parser.push('tial')).toEqual([]);
    expect(parser.push('\n\n')).toEqual([{ event: 'a', data: 'partial' }]);
  });

  it('keeps a space-less value and drops events without data', () => {
    expect(new SseParser().push('event:a\ndata:1\n\nevent: empty\n\n')).toEqual([
      { event: 'a', data: '1' },
    ]);
  });
});
