/** Reads ordered, exact-count queries in bounded pages so API row caps cannot masquerade as totals. */
export async function readControlCenterPages<T>(query: {
  range: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
    count: number | null;
  }>;
}): Promise<{ data: T[] | null; error: { message: string } | null; count: number | null }> {
  const pageSize = 500;
  const maxRows = 20000;
  const rows: T[] = [];
  let expectedCount: number | null = null;

  while (rows.length < maxRows) {
    const page = await query.range(rows.length, rows.length + pageSize - 1);
    if (page.error) return page;
    if (page.count === null || !page.data) {
      return { data: null, error: { message: 'Source returned no exact count or rows' }, count: null };
    }
    if (expectedCount !== null && page.count !== expectedCount) {
      return { data: null, error: { message: 'Source changed during pagination' }, count: null };
    }
    expectedCount = page.count;
    rows.push(...page.data);
    if (rows.length === expectedCount) return { data: rows, error: null, count: expectedCount };
    if (rows.length > expectedCount) {
      return { data: null, error: { message: 'Source changed during pagination' }, count: null };
    }
    if (page.data.length === 0) break;
  }

  return { data: rows, error: null, count: expectedCount };
}

/** Splits UUID filters to keep PostgREST request URLs bounded while retaining complete counts. */
export async function readControlCenterChunks<T>(
  ids: readonly string[],
  buildQuery: (ids: string[]) => {
    range: (from: number, to: number) => PromiseLike<{
      data: T[] | null;
      error: { message: string } | null;
      count: number | null;
    }>;
  },
): Promise<{ data: T[] | null; error: { message: string } | null; count: number | null }> {
  const uniqueIds = Array.from(new Set(ids));
  const rows: T[] = [];
  for (let offset = 0; offset < uniqueIds.length; offset += 100) {
    const page = await readControlCenterPages(buildQuery(uniqueIds.slice(offset, offset + 100)));
    if (page.error || page.count === null || !page.data) return page;
    if (page.data.length !== page.count || rows.length + page.count > 20000) {
      return { data: null, error: { message: 'Source exceeds the safe result limit' }, count: null };
    }
    rows.push(...page.data);
  }
  return { data: rows, error: null, count: rows.length };
}
