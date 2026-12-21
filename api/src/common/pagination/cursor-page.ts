export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

export interface CursorPage<T> {
  data: T[];
  nextCursor: string | null;
}

/**
 * Turns `limit + 1` fetched rows into a page. The extra row only signals that more exist;
 * the cursor points at the last row actually returned.
 */
export function toCursorPage<Row, T>(
  rows: Row[],
  limit: number,
  toItem: (row: Row) => T,
  toCursor: (row: Row) => string,
): CursorPage<T> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  return {
    data: pageRows.map(toItem),
    nextCursor: hasMore && last ? toCursor(last) : null,
  };
}
