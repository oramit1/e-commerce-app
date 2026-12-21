import { InvalidCursorError } from '../errors/app-error.js';
import { decodeCursor, encodeCursor, type Cursor } from './cursor.js';
import { toCursorPage } from './cursor-page.js';

const valid: Cursor = {
  createdAt: '2026-12-21T09:05:31.123456Z',
  id: '3f1c2a6e-9b4d-4c1e-8f2a-1b2c3d4e5f60',
};

const b64 = (value: string): string => Buffer.from(value).toString('base64url');
const b64Json = (value: unknown): string => b64(JSON.stringify(value));

describe('cursor', () => {
  it('round-trips without losing microsecond precision', () => {
    const encoded = encodeCursor(valid);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(encoded)).toEqual(valid);
  });

  it.each([
    ['malformed base64', '!!!not-base64!!!'],
    ['non-canonical base64', `${encodeCursor(valid)}=`],
    ['empty string', ''],
    ['bad JSON', b64('{not json')],
    ['JSON that is not an object', b64Json('just a string')],
    ['null', b64Json(null)],
    ['missing id', b64Json({ createdAt: valid.createdAt })],
    ['missing createdAt', b64Json({ id: valid.id })],
    ['invalid UUID', b64Json({ ...valid, id: 'not-a-uuid' })],
    ['id of the wrong type', b64Json({ ...valid, id: 42 })],
    [
      'timestamp without microseconds',
      b64Json({ ...valid, createdAt: '2026-12-21T09:05:31.123Z' }),
    ],
    [
      'timestamp that is not a date',
      b64Json({ ...valid, createdAt: 'yesterday' }),
    ],
    [
      'month 13',
      b64Json({ ...valid, createdAt: '2026-13-01T00:00:00.000000Z' }),
    ],
    [
      'February 30',
      b64Json({ ...valid, createdAt: '2026-02-30T00:00:00.000000Z' }),
    ],
    [
      'hour 24',
      b64Json({ ...valid, createdAt: '2026-12-21T24:00:00.000000Z' }),
    ],
    [
      'SQL in the timestamp',
      b64Json({ ...valid, createdAt: "2026-12-21'; DROP TABLE x;--" }),
    ],
  ])('rejects %s with InvalidCursorError', (_label, encoded) => {
    expect(() => decodeCursor(encoded)).toThrow(InvalidCursorError);
  });
});

describe('toCursorPage', () => {
  const toItem = (n: number): number => n;
  const toCursor = (n: number): string => `c${n}`;

  it('returns a nextCursor pointing at the last returned row when an extra row exists', () => {
    expect(toCursorPage([1, 2, 3], 2, toItem, toCursor)).toEqual({
      data: [1, 2],
      nextCursor: 'c2',
    });
  });

  it('returns nextCursor null on the last page', () => {
    expect(toCursorPage([1, 2], 2, toItem, toCursor)).toEqual({
      data: [1, 2],
      nextCursor: null,
    });
    expect(toCursorPage([], 2, toItem, toCursor)).toEqual({
      data: [],
      nextCursor: null,
    });
  });
});
