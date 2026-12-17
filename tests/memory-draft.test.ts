import assert from "node:assert/strict";
import test from "node:test";
import { memoryDraftKey, parseDraft } from "../src/client/memory-draft.ts";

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
