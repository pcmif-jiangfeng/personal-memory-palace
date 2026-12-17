import assert from "node:assert/strict";
import test from "node:test";
import {
  clearMemoryDrafts,
  memoryDraftKey,
  noteDraftKey,
  parseDraft,
} from "../src/client/memory-draft.ts";

test("note drafts are scoped per member, museum and memory and cleared on logout", () => {
  const key = noteDraftKey("a", "x", "1");
  assert.notEqual(key, noteDraftKey("b", "x", "1"));
  assert.notEqual(key, noteDraftKey("a", "y", "1"));
  assert.notEqual(key, noteDraftKey("a", "x", "2"));
  const storyKey = memoryDraftKey("a", "x", ["1"]);
  const storage: Record<string, unknown> = { [key]: "note", [storyKey]: "story", other: "keep" };
  storage.removeItem = (name: string) => delete storage[name];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  try {
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage });
    clearMemoryDrafts();
    assert.equal(storage[key], undefined);
    assert.equal(storage[storyKey], undefined);
    assert.equal(storage.other, "keep");
  } finally {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("drafts belong to one account, museum and ordered photo selection", () => {
  const key = memoryDraftKey("a", "x", ["1", "2"]);
  assert.notEqual(key, memoryDraftKey("b", "x", ["1", "2"]));
  assert.notEqual(key, memoryDraftKey("a", "y", ["1", "2"]));
  assert.notEqual(key, memoryDraftKey("a", "x", ["1"]));
  assert.notEqual(key, memoryDraftKey("a", "x", ["2", "1"]));
});

test("draft recovery accepts partial writing and rejects invalid relation IDs", () => {
  const draft = {
    title: "",
    story: "还记得那天的雨。",
    stageId: null,
    coverPhotoId: "photo",
    relatedMemoryIds: ["memory"],
  };
  assert.deepEqual(parseDraft(JSON.stringify(draft)), draft);
  assert.equal(parseDraft(JSON.stringify({ ...draft, relatedMemoryIds: [null] })), null);
});
