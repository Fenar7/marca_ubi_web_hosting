import assert from 'node:assert/strict';
import test from 'node:test';
import { readControlCenterChunks, readControlCenterPages } from '../../src/app/lib/client-hub-pagination.ts';

test('reads all ordered pages instead of treating the first page as the total', async () => {
  const data = Array.from({ length: 1201 }, (_, index) => index);
  const calls: Array<[number, number]> = [];
  const result = await readControlCenterPages({
    range: async (from, to) => {
      calls.push([from, to]);
      return { data: data.slice(from, to + 1), count: data.length, error: null };
    },
  });
  assert.deepEqual(result.data, data);
  assert.equal(result.count, 1201);
  assert.deepEqual(calls, [[0, 499], [500, 999], [1000, 1499]]);
});

test('propagates a page error rather than returning a partial result', async () => {
  const result = await readControlCenterPages({
    range: async (from) => from === 0
      ? { data: Array.from({ length: 500 }, (_, index) => index), count: 501, error: null }
      : { data: null, count: null, error: { message: 'database unavailable' } },
  });
  assert.equal(result.data, null);
  assert.equal(result.error?.message, 'database unavailable');
});

test('rejects changes in the source count between pages', async () => {
  const result = await readControlCenterPages({
    range: async (from) => ({
      data: Array.from({ length: from === 0 ? 500 : 1 }, (_, index) => from + index),
      count: from === 0 ? 501 : 502,
      error: null,
    }),
  });
  assert.equal(result.data, null);
  assert.equal(result.error?.message, 'Source changed during pagination');
});

test('rejects a response without an exact count', async () => {
  const result = await readControlCenterPages({
    range: async () => ({ data: [], count: null, error: null }),
  });
  assert.equal(result.data, null);
  assert.match(result.error?.message ?? '', /no exact count/);
});

test('exposes incomplete counts when the safety ceiling is reached', async () => {
  const result = await readControlCenterPages({
    range: async (from, to) => ({
      data: Array.from({ length: to - from + 1 }, (_, index) => from + index),
      count: 20001,
      error: null,
    }),
  });
  assert.equal(result.data?.length, 20000);
  assert.equal(result.count, 20001);
});

test('chunks large filters and deduplicates IDs before querying', async () => {
  const ids = Array.from({ length: 201 }, (_, index) => `work-${index}`);
  const chunkSizes: number[] = [];
  const result = await readControlCenterChunks([...ids, ids[0]], (chunk) => {
    chunkSizes.push(chunk.length);
    return { range: async (from, to) => ({ data: chunk.slice(from, to + 1), count: chunk.length, error: null }) };
  });
  assert.deepEqual(chunkSizes, [100, 100, 1]);
  assert.deepEqual(result.data, ids);
  assert.equal(result.count, ids.length);
});

test('preserves stable ordered records with duplicate primary sort values across pages', async () => {
  const records = Array.from({ length: 501 }, (_, id) => ({ timestamp: '2026-12-07', id }));
  const result = await readControlCenterPages({
    range: async (from, to) => ({ data: records.slice(from, to + 1), count: records.length, error: null }),
  });
  assert.deepEqual(result.data, records);
});
