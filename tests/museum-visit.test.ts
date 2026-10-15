import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { initializeDatabase } from "../src/data/database.ts";
import { createUserInDatabase } from "../src/data/user-repository.ts";
import { createMuseumInDatabase } from "../src/data/museum-repository.ts";
import { runDatabaseMigrations } from "../src/data/migrations.ts";
import { museumPhotoStorageKey } from "../src/storage/photo-storage-key.ts";
import { configureMuseumVisitInDatabase as configure } from "../src/application/museum-sharing.ts";
import {
  readMuseumVisitInDatabase,
  listMuseumVisitContentInDatabase as list,
  readMuseumVisitMemoryInDatabase as read,
  canReadMuseumVisitImageInDatabase as image,
} from "../src/data/museum-visit.ts";
import {
  museumVisitPath,
  museumVisitImageUrl,
  museumVisitTokenFromPath,
} from "../src/domain/museum-visit.ts";
import { ApiError } from "../src/http/errors.ts";

function fixture(t: TestContext) {
  const db = initializeDatabase(":memory:", false);
  t.after(() => db.close());
  const users = ["owner", "other", "member"].map((name) =>
    createUserInDatabase(db, {
      email: `${name}@example.com`,
      displayName: name,
      passwordHash: "fixture-hash",
    }),
  );
  db.exec("UPDATE users SET email_verified=1");
  const museums = users.slice(0, 2).map((user) =>
    createMuseumInDatabase(db, {
      ownerId: user.id,
      name: user.displayName,
      slug: user.displayName,
    }),
  );
  const [id, otherId] = museums.map((museum) => museum.id);
  db.prepare(
    "INSERT INTO museum_memberships (museum_id,user_id,created_at,updated_at) VALUES (?,?,'now','now')",
  ).run(id, users[2].id);
  for (const [museumId, prefix] of [
    [id, "a"],
    [otherId, "b"],
  ]) {
    db.prepare(
      "INSERT INTO stages (id,museum_id,title,created_at,updated_at) VALUES (?,?,?,'now','now')",
    ).run(`${prefix}-stage`, museumId, `${prefix}-stage-title`);
    db.prepare(
      "INSERT INTO memories (id,museum_id,stage_id,title,story,created_at,updated_at) VALUES (?,?,?,?,?,'now','now')",
    ).run(`${prefix}-memory`, museumId, `${prefix}-stage`, `${prefix}-memory-title`, "Story");
    const key = museumPhotoStorageKey(museumId);
    db.prepare(
      "INSERT INTO uploaded_photos (id,museum_id,original_name,mime_type,optimized_storage_key,width,height,created_at) VALUES (?,?,'image','image/webp',?,1,1,'now')",
    ).run(`${prefix}-photo`, museumId, key);
    db.prepare(
      "INSERT INTO memory_images (id,museum_id,memory_id,storage_key,is_cover,created_at) VALUES (?,?,?,?,1,'now')",
    ).run(`${prefix}-image`, museumId, `${prefix}-memory`, key);
    db.prepare("INSERT INTO stage_covers (stage_id,museum_id,storage_key) VALUES (?,?,?)").run(
      `${prefix}-stage`,
      museumId,
      key,
    );
  }
  const keys = ["a", "b"].map((prefix) =>
    String(
      db
        .prepare("SELECT optimized_storage_key FROM uploaded_photos WHERE id=?")
        .get(`${prefix}-photo`)!.optimized_storage_key,
    ),
  );
  return { db, id, otherId, users, keys, enable: () => configure(db, users[0].id, id, true)! };
}

const status = (expected: number) => (error: unknown) =>
  error instanceof ApiError && error.status === expected;

test("Museum visitor sharing is opt-in; migration 37 is additive, idempotent and never publishes existing Museums", (t) => {
  const f = fixture(t);
  const memories = f.db.prepare("SELECT * FROM memories").all();
  assert.equal(
    f.db.prepare("SELECT visit_token FROM museums WHERE id=?").get(f.id)!.visit_token,
    null,
  );
  f.db.exec(
    "DROP INDEX museums_visit_token_unique; ALTER TABLE museums DROP COLUMN visit_token; DELETE FROM schema_migrations WHERE version=37",
  );
  runDatabaseMigrations(f.db);
  runDatabaseMigrations(f.db);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM schema_migrations WHERE version=37").get()!.n,
    1,
  );
  assert.deepEqual(f.db.prepare("SELECT * FROM memories").all(), memories);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM museums WHERE visit_token IS NOT NULL").get()!.n,
    0,
  );
});

test("only the current verified active Owner can grant/revoke a Museum visit; audits are atomic and never contain the bearer token", (t) => {
  const f = fixture(t);
  assert.throws(() => configure(f.db, null, f.id, true), status(401));
  assert.throws(() => configure(f.db, f.users[1].id, f.id, true), status(404));
  assert.throws(() => configure(f.db, f.users[2].id, f.id, true), status(403));
  f.db.prepare("UPDATE users SET email_verified=0 WHERE id=?").run(f.users[0].id);
  assert.throws(f.enable, status(403));
  f.db.prepare("UPDATE users SET email_verified=1 WHERE id=?").run(f.users[0].id);
  const token = f.enable();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(f.enable(), token);
  const audits = f.db.prepare("SELECT * FROM audit_logs").all();
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "museum.shareEnabled");
  assert.ok(!JSON.stringify(audits).includes(token));
  f.db.exec(
    "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'fixture audit failure'); END",
  );
  assert.throws(() => configure(f.db, f.users[0].id, f.id, false), /fixture audit failure/);
  assert.ok(readMuseumVisitInDatabase(f.db, token));
  f.db.exec("DROP TRIGGER fail_audit");
  configure(f.db, f.users[0].id, f.id, false);
  configure(f.db, f.users[0].id, f.id, false);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM audit_logs").get()!.n, 2);
});

test("a Museum visit exposes only that Museum's visible content and referenced photos, with no member identity or account metadata", (t) => {
  const f = fixture(t);
  const token = f.enable();
  f.db
    .prepare(
      "UPDATE memories SET created_by_user_id=?,last_edited_by_user_id=? WHERE id='a-memory'",
    )
    .run(f.users[0].id, f.users[2].id);
  f.db
    .prepare(
      "INSERT INTO later_notes (id,museum_id,memory_id,content,author_user_id,created_at) VALUES ('note',?,'a-memory','Note',?,'now')",
    )
    .run(f.id, f.users[2].id);
  const content = list(f.db, token)!;
  assert.deepEqual(
    content.memories.map((memory) => memory.id),
    ["a-memory"],
  );
  assert.deepEqual(
    content.stages.map((stage) => stage.id),
    ["a-stage"],
  );
  assert.equal(content.stages[0].memoryCount, 1);
  const memory = read(f.db, token, "a-memory")!;
  assert.equal(memory.story, "Story");
  assert.equal(memory.createdByUserId, null);
  assert.equal(memory.lastEditedByDisplayName, null);
  assert.equal(memory.laterNotes[0].authorUserId, null);
  assert.equal(read(f.db, token, "b-memory"), null);
  assert.equal(image(f.db, token, f.keys[0]), true);
  assert.equal(image(f.db, token, f.keys[1]), false);
  assert.ok(!JSON.stringify(content).includes(f.users[0].email));
  assert.ok(!JSON.stringify(content).includes("fixture-hash"));
  const unused = museumPhotoStorageKey(f.id);
  f.db
    .prepare(
      "INSERT INTO uploaded_photos (id,museum_id,original_name,mime_type,optimized_storage_key,width,height,created_at) VALUES ('unused',?,'private','image/webp',?,1,1,'now')",
    )
    .run(f.id, unused);
  assert.equal(image(f.db, token, unused), false);
});

test("hidden Memory, hidden Stage, trash and hidden descendants disappear on refresh, including direct URLs and media", (t) => {
  const f = fixture(t);
  const token = f.enable();
  for (const [change, reset] of [
    [
      "UPDATE memories SET is_public=0 WHERE id='a-memory'",
      "UPDATE memories SET is_public=1 WHERE id='a-memory'",
    ],
    [
      "UPDATE stages SET is_public=0 WHERE id='a-stage'",
      "UPDATE stages SET is_public=1 WHERE id='a-stage'",
    ],
    [
      "UPDATE memories SET trashed_at='now' WHERE id='a-memory'",
      "UPDATE memories SET trashed_at=NULL WHERE id='a-memory'",
    ],
  ]) {
    f.db.exec(change);
    assert.equal(list(f.db, token)!.memories.length, 0);
    assert.equal(read(f.db, token, "a-memory"), null);
    // An independently visible Stage cover can keep an image visible; a hidden Stage cannot.
    if (change.includes("UPDATE stages")) {
      assert.equal(list(f.db, token)!.stages.length, 0);
      assert.equal(image(f.db, token, f.keys[0]), false);
    }
    f.db.exec(reset);
  }
  f.db.exec("UPDATE uploaded_photos SET trashed_at='now' WHERE id='a-photo'");
  assert.equal(read(f.db, token, "a-memory")!.images.length, 0);
  assert.equal(image(f.db, token, f.keys[0]), false);
});

test("the same Museum visit reflects saved edits, search stays within its scope and recall includes all visible memories", (t) => {
  const f = fixture(t);
  const token = f.enable();
  f.db.exec("UPDATE memories SET title='Changed',story='Updated story' WHERE id='a-memory'");
  assert.equal(read(f.db, token, "a-memory")!.story, "Updated story");
  assert.equal(list(f.db, token, "Changed")!.memories.length, 1);
  assert.equal(list(f.db, token, "b-memory-title")!.memories.length, 0);
  assert.deepEqual(list(f.db, token, "no matches")!.recallMemoryIds, ["a-memory"]);
});

test("disabling, new sharing, pending deletion and deleting a Museum revoke its previous capability without touching another Museum", (t) => {
  const f = fixture(t);
  const token = f.enable();
  const otherToken = configure(f.db, f.users[1].id, f.otherId, true)!;
  const assertClosed = () => {
    assert.equal(readMuseumVisitInDatabase(f.db, token), null);
    assert.equal(read(f.db, token, "a-memory"), null);
    assert.equal(image(f.db, token, f.keys[0]), false);
  };
  f.db.prepare("UPDATE museums SET status='pending_deletion' WHERE id=?").run(f.id);
  assertClosed();
  assert.throws(f.enable, status(404));
  f.db.prepare("UPDATE museums SET status='active' WHERE id=?").run(f.id);
  configure(f.db, f.users[0].id, f.id, false);
  assertClosed();
  assert.notEqual(f.enable(), token);
  assertClosed();
  assert.equal(image(f.db, otherToken, f.keys[1]), true);
  assert.equal(readMuseumVisitInDatabase(f.db, "not-a-token"), null);
});

test("malformed cross-Museum photo/stage bindings do not expand the Museum visitor grant", (t) => {
  const f = fixture(t);
  const token = f.enable();
  f.db
    .prepare(
      "INSERT INTO memory_images (id,museum_id,memory_id,storage_key,created_at) VALUES ('bad',?,'a-memory',?,'now')",
    )
    .run(f.id, f.keys[1]);
  assert.equal(image(f.db, token, f.keys[1]), false);
  assert.equal(read(f.db, token, "a-memory")!.images.length, 1);
  f.db.exec("UPDATE memories SET stage_id='b-stage' WHERE id='a-memory'");
  assert.equal(read(f.db, token, "a-memory"), null);
  assert.equal(list(f.db, token)!.memories.length, 0);
});

test("Museum visit links and images preserve the capability without pointing to private account pages", () => {
  const token = "a".repeat(43);
  assert.equal(museumVisitPath(token), `/visit/${token}`);
  assert.equal(
    museumVisitPath(token, "memories", "id with space"),
    `/visit/${token}/memories/id%20with%20space`,
  );
  assert.equal(museumVisitTokenFromPath(`/visit/${token}/stages/stage`), token);
  assert.equal(museumVisitTokenFromPath("/account/museums/id"), null);
  assert.equal(
    museumVisitImageUrl("/media/image?variant=preview", token),
    `/media/image?variant=preview&museumShare=${token}`,
  );
  assert.throws(() => museumVisitPath("bad/token"), /Invalid/);
});

test("owned legacy photos remain readable through the same controlled photo ownership rules", (t) => {
  const f = fixture(t);
  const token = f.enable();
  const legacy = f.keys[0].replace(`museums/${f.id}`, "owner");
  f.db.prepare("UPDATE uploaded_photos SET optimized_storage_key=? WHERE id='a-photo'").run(legacy);
  f.db.prepare("UPDATE memory_images SET storage_key=? WHERE id='a-image'").run(legacy);
  f.db.prepare("UPDATE stage_covers SET storage_key=? WHERE stage_id='a-stage'").run(legacy);
  assert.equal(image(f.db, token, legacy), true);
  assert.equal(image(f.db, token, f.keys[1]), false);
});
