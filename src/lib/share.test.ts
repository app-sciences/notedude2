import { test } from "node:test";
import assert from "node:assert/strict";
import { composeSharedNote, PENDING_SHARE_KEY, takePendingShare } from "./share.ts";

test("compose trims, deduplicates and orders shared fields", () => {
  const params = new URLSearchParams({ url: " https://note.test ", text: "https://note.test", title: " Title " });
  assert.equal(composeSharedNote(params), "Title\nhttps://note.test");
  assert.equal(composeSharedNote(new URLSearchParams("text=+")), "");
});

test("consume a shared note once, clearing blank shares and tolerating blocked storage", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const entries = new Map([[PENDING_SHARE_KEY, "  note  "]]);
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key: string) => entries.get(key) ?? null,
      removeItem: (key: string) => entries.delete(key),
    } });
    assert.equal(takePendingShare(), "  note  ");
    assert.equal(takePendingShare(), null);
    entries.set(PENDING_SHARE_KEY, "  ");
    assert.equal(takePendingShare(), null);
    assert.equal(entries.size, 0);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
    assert.equal(takePendingShare(), null);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
