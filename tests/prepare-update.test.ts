import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initializeDatabase } from "../src/data/database.ts";
import { prepareUpdate } from "../scripts/prepare-update.ts";

function fixture(t: test.TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "palace-update-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = path.join(root, "app.env");
  const source = path.join(root, "data");
  const backup = path.join(root, "backups");
  const work = path.join(root, "work");
  const key = "uploads/museums/test/optimized/photo.webp";
  const image = path.join(source, "images", key);
  mkdirSync(path.dirname(image), { recursive: true });
  writeFileSync(config, "TEST_ONLY=1");
  const file = path.join(source, "palace.sqlite");
  const db = initializeDatabase(file, false);
  db.exec(
    "DROP INDEX memory_anniversaries; ALTER TABLE memories DROP COLUMN event_date; DROP TABLE memory_drafts; DROP INDEX photo_catalog_page; DELETE FROM schema_migrations WHERE version>=38",
  );
  db.prepare(
    "INSERT INTO uploaded_photos(id,original_name,mime_type,optimized_storage_key,width,height,created_at) VALUES('p','photo','image/webp',?,1,1,'now')",
  ).run(key);
  db.close();
  return { file, image, work, backup, key, run: () => prepareUpdate(source, config, backup, work) };
}

test("upgrade a verified copy only, preserving the old database, uploads and private config", async (t) => {
  const f = fixture(t);
  writeFileSync(f.image, "photo");
  const before = readFileSync(f.file);
  await f.run();
  assert.deepEqual(readFileSync(f.file), before);
  const candidate = path.join(f.work, "candidate");
  assert.equal(readFileSync(path.join(candidate, "images", f.key), "utf8"), "photo");
  assert.equal(existsSync(path.join(candidate, ".migration-config")), false);
  assert.equal(
    readFileSync(path.join(f.work, "verified-config", "app.env"), "utf8"),
    "TEST_ONLY=1",
  );
  const copy = new DatabaseSync(path.join(candidate, "palace.sqlite"), { readOnly: true });
  try {
    assert.equal(copy.prepare("SELECT max(version) v FROM schema_migrations").get()?.v, 40);
  } finally {
    copy.close();
  }
  const backup = path.join(f.backup, readdirSync(f.backup)[0]);
  assert.equal(readFileSync(path.join(backup, "config", "app.env"), "utf8"), "TEST_ONLY=1");
});

for (const version of [36, 37]) {
  test(`upgrade schema ${version} without visitor columns and verify both indexes`, async (t) => {
    const f = fixture(t);
    writeFileSync(f.image, "photo");
    const db = new DatabaseSync(f.file);
    try {
      db.exec("DROP INDEX museums_visit_token_unique; ALTER TABLE museums DROP COLUMN visit_token");
      if (version === 36) db.exec("DELETE FROM schema_migrations WHERE version=37");
      else
        db.exec(
          "CREATE INDEX photo_catalog_page ON uploaded_photos(museum_id,created_at DESC,id DESC) WHERE trashed_at IS NULL",
        );
    } finally {
      db.close();
    }
    await f.run();
    const copy = new DatabaseSync(path.join(f.work, "candidate", "palace.sqlite"), {
      readOnly: true,
    });
    try {
      assert.equal(
        copy
          .prepare(
            "SELECT COUNT(*) n FROM sqlite_schema WHERE type='index' AND name IN ('photo_catalog_page','museums_visit_token_unique')",
          )
          .get()?.n,
        2,
      );
      assert.equal(copy.prepare("SELECT MAX(version) v FROM schema_migrations").get()?.v, 40);
    } finally {
      copy.close();
    }
  });
}

test("a schema 38 server upgrades private drafts on the candidate alone", async (t) => {
  const f = fixture(t);
  writeFileSync(f.image, "photo");
  const db = new DatabaseSync(f.file);
  db.exec(`CREATE INDEX photo_catalog_page ON uploaded_photos(museum_id, created_at DESC, id DESC) WHERE trashed_at IS NULL;
    INSERT INTO schema_migrations VALUES(38,'now')`);
  db.close();
  const before = readFileSync(f.file);
  await f.run();
  assert.deepEqual(readFileSync(f.file), before);
  const copy = new DatabaseSync(path.join(f.work, "candidate", "palace.sqlite"), {
    readOnly: true,
  });
  try {
    assert.equal(copy.prepare("SELECT count(*) n FROM memory_drafts").get()?.n, 0);
    assert.equal(copy.prepare("SELECT MAX(version) v FROM schema_migrations").get()?.v, 40);
    assert.ok(
      copy.prepare("SELECT 1 FROM pragma_table_info('memories') WHERE name='event_date'").get(),
    );
  } finally {
    copy.close();
  }
});

test("an incomplete backup cannot be promoted", async (t) => {
  const f = fixture(t);
  await assert.rejects(f.run(), /Referenced image is missing/);
  assert.equal(existsSync(path.join(f.work, "candidate", "palace.sqlite")), false);
});

test("stop before migration for pending work or unknown migration history", async (t) => {
  const f = fixture(t);
  const db = new DatabaseSync(f.file);
  try {
    db.exec("INSERT INTO pending_uploads(id,storage_key,created_at) VALUES('p','pending','now')");
    await assert.rejects(f.run(), /pending_uploads/);
    db.exec("DELETE FROM pending_uploads; DELETE FROM schema_migrations WHERE version=29");
    await assert.rejects(f.run(), /migration history/);
    assert.equal(existsSync(f.backup), false);
  } finally {
    db.close();
  }
});
