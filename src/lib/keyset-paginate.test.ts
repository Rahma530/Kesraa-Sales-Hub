import { paginateByCreatedAtDesc, type KeysetCursor, type KeysetRow } from "./keyset-paginate";

interface FakeRow extends KeysetRow {
  label: string;
}

// A tiny in-memory stand-in for a real `prisma.lead.findMany` call: sorted
// newest-first by (createdAt, id) — the same compound order the real
// route asks Prisma for — and filtered the same way the route's
// `pageWhere` does (strictly older than the cursor, with id as the
// tiebreaker for same-timestamp rows).
function fakeFetchPage(dataset: FakeRow[]) {
  return async (cursor: KeysetCursor | null, take: number): Promise<FakeRow[]> => {
    const sorted = [...dataset].sort((a, b) => {
      if (a.createdAt.getTime() !== b.createdAt.getTime()) return b.createdAt.getTime() - a.createdAt.getTime();
      return b.id.localeCompare(a.id);
    });
    const filtered = cursor
      ? sorted.filter(
          (r) =>
            r.createdAt.getTime() < cursor.createdAt.getTime() ||
            (r.createdAt.getTime() === cursor.createdAt.getTime() && r.id < cursor.id)
        )
      : sorted;
    return filtered.slice(0, take);
  };
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of gen) out.push(item);
  return out;
}

describe("paginateByCreatedAtDesc", () => {
  it("walks every row across multiple pages, in order, with no duplicates or gaps", async () => {
    const dataset: FakeRow[] = Array.from({ length: 25 }, (_, i) => ({
      id: `id-${String(i).padStart(2, "0")}`,
      createdAt: new Date(2026, 0, 1 + i),
      label: `row ${i}`,
    }));

    const rows = await collect(paginateByCreatedAtDesc(fakeFetchPage(dataset), 1000, 7));

    expect(rows).toHaveLength(25);
    expect(rows.map((r) => r.label)).toEqual(
      Array.from({ length: 25 }, (_, i) => `row ${24 - i}`) // newest (highest date) first
    );
  });

  it("doesn't skip or repeat rows that share the exact same createdAt", async () => {
    const sameTimestamp = new Date(2026, 0, 1);
    const dataset: FakeRow[] = Array.from({ length: 10 }, (_, i) => ({
      id: `id-${String(i).padStart(2, "0")}`,
      createdAt: sameTimestamp, // every row has the identical timestamp
      label: `row ${i}`,
    }));

    const rows = await collect(paginateByCreatedAtDesc(fakeFetchPage(dataset), 1000, 3));

    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((r) => r.id)).size).toBe(10); // every id seen exactly once
  });

  it("stops exactly at maxRows instead of fetching everything", async () => {
    const dataset: FakeRow[] = Array.from({ length: 50 }, (_, i) => ({
      id: `id-${String(i).padStart(2, "0")}`,
      createdAt: new Date(2026, 0, 1 + i),
      label: `row ${i}`,
    }));

    const rows = await collect(paginateByCreatedAtDesc(fakeFetchPage(dataset), 12, 5));

    expect(rows).toHaveLength(12);
  });

  it("returns nothing for an empty dataset", async () => {
    const rows = await collect(paginateByCreatedAtDesc(fakeFetchPage([]), 1000, 10));
    expect(rows).toEqual([]);
  });
});
