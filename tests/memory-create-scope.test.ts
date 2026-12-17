import assert from "node:assert/strict";
import test from "node:test";
import { initializeDatabase } from "../src/data/database.ts";
import { createUserInDatabase } from "../src/data/user-repository.ts";
import { createMuseumInDatabase } from "../src/data/museum-repository.ts";
import { createMemoryInDatabase } from "../src/data/memory-write-repository.ts";
import { listAnniversaries } from "../src/data/memory-repository.ts";
import { updateMemoryDetailsInDatabase } from "../src/data/management-repository.ts";
import { museumToday } from "../src/domain/memory-date.ts";
import { deleteDraft, listDrafts, readDraft, saveDraft } from "../src/data/memory-drafts.ts";

function fixture() {
  const db = initializeDatabase(":memory:", false);
  const users = ["owner", "member", "other"].map((name) =>
    createUserInDatabase(db, {
      email: `${name}@example.com`,
      displayName: name,
      passwordHash: "hash",
    }),
  );
  db.prepare("UPDATE users SET email_verified=1").run();
  const museums = [users[0], users[2]].map((user, index) =>
    createMuseumInDatabase(db, {
      ownerId: user.id,
      name: "Museum",
      slug: `create-${index}`,
    }),
  );
  db.prepare(
    "INSERT INTO museum_memberships (museum_id,user_id,created_at,updated_at) VALUES (?,?,'now','now')",
  ).run(museums[0].id, users[1].id);
  const photo = db.prepare(
    "INSERT INTO uploaded_photos (id,museum_id,original_name,mime_type,optimized_storage_key,width,height,created_at) VALUES (?,?,'photo','image/webp',?,1,1,'now')",
  );
  photo.run("own-photo", museums[0].id, "own.webp");
  photo.run("other-photo", museums[1].id, "other.webp");
  db.prepare(
    "INSERT INTO stages (id,museum_id,title,description,created_at,updated_at) VALUES ('other-stage',?,'Stage','','now','now')",
  ).run(museums[1].id);
  db.prepare(
    "INSERT INTO memories (id,museum_id,title,story,created_at,updated_at) VALUES ('other-memory',?,'Title','Story','now','now')",
  ).run(museums[1].id);
  return { db, users, museums };
}
const input = {
  title: "Title",
  story: "Story",
  photoIds: ["own-photo"],
  coverPhotoId: "own-photo",
};

test("anniversaries use the event day in China, never the upload date or another museum", () => {
  const { db, museums, users } = fixture();
  try {
    assert.equal(museumToday(new Date("2024-02-28T16:00:00Z")), "2024-02-29");
    const scope = { userId: users[0].id, museumId: museums[0].id };
    const first = createMemoryInDatabase(db, { ...input, eventDate: "2020-02-29" }, scope);
    createMemoryInDatabase(db, { ...input, eventDate: "2024-02-29" }, scope);
    db.exec("UPDATE memories SET event_date='2016-02-29' WHERE id='other-memory'");
    const today = () => listAnniversaries(db, scope.museumId, "2024-02-29");
    assert.deepEqual(
      today().map((item) => item.id),
      [first.id],
    );
    assert.deepEqual(listAnniversaries(db, scope.museumId, "2023-02-28"), []);
    updateMemoryDetailsInDatabase(db, first.id, { title: "edited", story: "text" });
    assert.equal(today()[0].title, "edited");
    db.prepare("UPDATE memories SET trashed_at='now' WHERE id=?").run(first.id);
    assert.deepEqual(today(), []);
    db.prepare("UPDATE memories SET trashed_at=NULL WHERE id=?").run(first.id);
    updateMemoryDetailsInDatabase(db, first.id, {
      title: "edited",
      story: "text",
      eventDate: null,
    });
    assert.deepEqual(today(), []);
  } finally {
    db.close();
  }
});

test("a private draft belongs to its author even in a shared museum", () => {
  const { db, users, museums } = fixture();
  try {
    const member = { userId: users[1].id, museumId: museums[0].id };
    const owner = { ...member, userId: users[0].id };
    const draft = saveDraft(db, member, { ...input, title: "" });
    assert.equal(listDrafts(db, member).length, 1);
    assert.deepEqual(listDrafts(db, owner), []);
    assert.equal(readDraft(db, owner, draft.id), null);
    assert.throws(() => deleteDraft(db, owner, draft), /DRAFT_CONFLICT/);
    assert.throws(() => saveDraft(db, owner, input, draft), /DRAFT_CONFLICT/);
    assert.throws(
      () => createMemoryInDatabase(db, { ...input, draftRef: draft }, owner),
      /DRAFT_CONFLICT/,
    );
    assert.throws(
      () =>
        saveDraft(db, member, { ...input, photoIds: ["other-photo"], coverPhotoId: "other-photo" }),
      /INVALID_PHOTOS/,
    );
    assert.equal(readDraft(db, member, draft.id)?.content.story, input.story);
    db.prepare("DELETE FROM museum_memberships WHERE user_id=?").run(member.userId);
    assert.throws(() => readDraft(db, member, draft.id), /MUSEUM_NOT_FOUND/);
    assert.throws(() => saveDraft(db, member, input, draft), /MUSEUM_NOT_FOUND/);
  } finally {
    db.close();
  }
});

test("the draft limit allows updating and deleting without evicting older text", () => {
  const { db, users, museums } = fixture();
  try {
    const scope = { userId: users[0].id, museumId: museums[0].id };
    const first = saveDraft(db, scope, input);
    for (let i = 1; i < 20; i++) saveDraft(db, scope, input);
    assert.throws(() => saveDraft(db, scope, input), /DRAFT_LIMIT/);
    const updated = saveDraft(db, scope, input, first);
    deleteDraft(db, scope, updated);
    saveDraft(db, scope, input);
    assert.equal(listDrafts(db, scope).length, 20);
  } finally {
    db.close();
  }
});

test("only the current draft version can be deleted or converted into a memory once", () => {
  const { db, users, museums } = fixture();
  try {
    const scope = { userId: users[0].id, museumId: museums[0].id };
    const draft = saveDraft(db, scope, { ...input, story: "" });
    const latest = saveDraft(db, scope, input, draft);
    assert.throws(() => saveDraft(db, scope, input, draft), /DRAFT_CONFLICT/);
    assert.throws(() => deleteDraft(db, scope, draft), /DRAFT_CONFLICT/);
    assert.throws(
      () => createMemoryInDatabase(db, { ...input, draftRef: draft }, scope),
      /DRAFT_CONFLICT/,
    );
    assert.throws(
      () =>
        createMemoryInDatabase(db, { ...input, stageId: "other-stage", draftRef: latest }, scope),
      /INVALID_STAGE/,
    );
    assert.equal(readDraft(db, scope, draft.id)?.version, 2);
    assert.equal(
      db.prepare("SELECT used_at FROM uploaded_photos WHERE id='own-photo'").get()?.used_at,
      null,
    );
    createMemoryInDatabase(db, { ...input, draftRef: latest }, scope);
    assert.equal(readDraft(db, scope, draft.id), null);
    assert.throws(
      () => createMemoryInDatabase(db, { ...input, draftRef: latest }, scope),
      /DRAFT_CONFLICT/,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM memories WHERE museum_id=?").get(scope.museumId)?.n,
      1,
    );
  } finally {
    db.close();
  }
});

test("scoped creation permits Collaborator and persists Museum on Memory and exhibits", () => {
  const { db, users, museums } = fixture();
  try {
    const memory = createMemoryInDatabase(db, input, {
      userId: users[1].id,
      museumId: museums[0].id,
    });
    assert.equal(
      db.prepare("SELECT museum_id FROM memories WHERE id=?").get(memory.id)?.museum_id,
      museums[0].id,
    );
    assert.equal(
      db.prepare("SELECT museum_id FROM memory_images WHERE memory_id=?").get(memory.id)?.museum_id,
      museums[0].id,
    );
  } finally {
    db.close();
  }
});

test("scoped creation rejects foreign bindings without partial rows or photo-use updates", () => {
  const { db, users, museums } = fixture();
  try {
    const scope = { userId: users[0].id, museumId: museums[0].id };
    for (const invalid of [
      { ...input, photoIds: ["other-photo"], coverPhotoId: "other-photo" },
      { ...input, stageId: "other-stage" },
      { ...input, relatedMemoryIds: ["other-memory"] },
    ])
      assert.throws(() => createMemoryInDatabase(db, invalid, scope));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memories").get()?.n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM memory_images").get()?.n, 0);
    assert.equal(
      db.prepare("SELECT used_at FROM uploaded_photos WHERE id='own-photo'").get()?.used_at,
      null,
    );
  } finally {
    db.close();
  }
});

test("creation rejects nonmembers, revoked members and pending Museums", () => {
  const { db, users, museums } = fixture();
  try {
    assert.throws(() =>
      createMemoryInDatabase(db, input, { userId: users[2].id, museumId: museums[0].id }),
    );
    db.prepare("UPDATE museum_memberships SET status='revoked'").run();
    assert.throws(() =>
      createMemoryInDatabase(db, input, { userId: users[1].id, museumId: museums[0].id }),
    );
    db.prepare("UPDATE museums SET status='pending_deletion' WHERE id=?").run(museums[0].id);
    assert.throws(() =>
      createMemoryInDatabase(db, input, { userId: users[0].id, museumId: museums[0].id }),
    );
  } finally {
    db.close();
  }
});
