import assert from "node:assert/strict";
import test from "node:test";
import { chatRequestQueue, prependChatPage, refreshChatPage } from "../../src/app/admin/(workspace)/client-hub/components/chat-requests.ts";

test("a slow directory response cannot replace a newer one or restore a revoked scope", async () => {
  const requests = chatRequestQueue();
  let release!: (value: string) => void;
  const delayed = new Promise<string>((resolve) => { release = resolve; });
  let visible = "";
  const first = requests.begin();
  const applyDelayed = delayed.then((value) => { if (first()) visible = value; });
  const second = requests.begin();
  if (second()) visible = "new channel";
  release("retired channel");
  await applyDelayed;
  assert.equal(visible, "new channel");
  requests.invalidate();
  assert.equal(second(), false);
  assert.equal(first(), false);
  assert.equal(requests.begin()(), true);
});

const rows = (...ids: string[]) => ids.map((id) => ({ id }));

test("older pages overlapping a live update keep the fresh copy of each message", () => {
  const old = [{ id: "a", body: "a" }, { id: "b", body: "old" }];
  const current = [{ id: "b", body: "edited" }, { id: "c", body: "c" }];
  assert.deepEqual(prependChatPage(current, old), [old[0], ...current]);
});

test("a feed refresh preserves loaded history while applying edits and deletions in the latest page", () => {
  const current = rows("a", "b", "c", "d", "e");
  const newest = rows("c", "e", "f");
  assert.deepEqual(refreshChatPage(current, newest, 3), rows("a", "b", "c", "e", "f"));
  assert.deepEqual(refreshChatPage(current, rows("g", "h", "i"), 3), rows("g", "h", "i"));
  assert.deepEqual(refreshChatPage(current, rows("d"), 3), rows("d"));
  assert.deepEqual(refreshChatPage(current, [], 3), []);
});
