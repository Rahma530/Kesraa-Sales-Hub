// A small, database-agnostic "keyset" (a.k.a. seek) pagination helper.
//
// Paging through a large result set with plain OFFSET/skip gets slower the
// further in you go (the database still has to walk past every earlier
// row), and — the specific problem this was built to fix, see
// src/app/api/leads/export/route.ts — a naive "just take the first N,
// ordered by date" approach has no way to ever ask for "the rest": running
// the same query again just returns the exact same first page.
//
// Ordering by a single non-unique column (createdAt) isn't safely
// pageable either — two rows can share the exact same millisecond, which
// can silently skip or repeat rows across pages. Including a unique
// column (id) as a tiebreaker, in both the ordering and the "give me rows
// after this point" condition, is the standard fix (sometimes called
// keyset/seek pagination), and is what `fetchPage` below is expected to
// apply.
export interface KeysetCursor {
  createdAt: Date;
  id: string;
}

export interface KeysetRow {
  createdAt: Date;
  id: string;
}

/**
 * Yields rows one at a time, fetching `pageSize` at a time via `fetchPage`
 * (which the caller implements against its own ORM/table, honoring the
 * cursor — see keyset-paginate.test.ts for exactly what's expected of it),
 * until either the underlying data is exhausted or `maxRows` total have
 * been yielded. Never holds more than one page's worth of rows in memory
 * at once.
 */
export async function* paginateByCreatedAtDesc<T extends KeysetRow>(
  fetchPage: (cursor: KeysetCursor | null, take: number) => Promise<T[]>,
  maxRows: number,
  pageSize: number
): AsyncGenerator<T> {
  let cursor: KeysetCursor | null = null;
  let fetched = 0;

  while (fetched < maxRows) {
    const take = Math.min(pageSize, maxRows - fetched);
    const page = await fetchPage(cursor, take);
    if (page.length === 0) return;

    for (const item of page) yield item;

    fetched += page.length;
    const last = page[page.length - 1];
    cursor = { createdAt: last.createdAt, id: last.id };
    if (page.length < take) return; // fewer than asked for — that was everything
  }
}
