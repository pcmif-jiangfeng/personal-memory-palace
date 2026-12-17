import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { initializeDatabase } from "../src/data/database.ts";
import {
  snapshot,
  verifySnapshot,
  retention,
  prunePreviews,
  hasRecentBackup,
} from "../scripts/maintenance.ts";

test("daily check rejects stale markers and missing or empty backup files", async (t) => {
  const { root, source, config } = await fixture(t);
  const batch = path.join(root, "daily-12345678");
  await snapshot(source, config, batch);
  await verifySnapshot(batch);
  const marker = path.join(batch, "verified.json");
  const { name } = JSON.parse(await readFile(marker, "utf8"));
  await utimes(marker, 100, 100);
  assert.equal(await hasRecentBackup(root, 100000), true);
  assert.equal(await hasRecentBackup(root, 100000 + 36 * 3600000), false);
  await writeFile(path.join(batch, name, "config", "app.env"), "");
  assert.equal(await hasRecentBackup(root, 100000), false);
  await writeFile(marker, "{");
  assert.equal(await hasRecentBackup(root, 100000), false);
});

async function fixture(t: test.TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), "palace-maintenance-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "data");
  const config = path.join(root, "app.env");
  const uploads = path.join(source, "images", "uploads");
  await mkdir(uploads, { recursive: true });
  await writeFile(path.join(uploads, "photo.webp"), "original");
  await writeFile(config, "TEST=1");
  initializeDatabase(path.join(source, "palace.sqlite"), false).close();
  return { root, source, config, uploads };
}

test("restore verifies uploads and refuses a changed snapshot without marking it verified", async (t) => {
  const { root, source, config } = await fixture(t);
  const batch = path.join(root, "daily-12345678");
  await snapshot(source, config, batch);
  const { name } = JSON.parse(await readFile(path.join(batch, "snapshot.json"), "utf8"));
  await writeFile(path.join(batch, name, "uploads", "photo.webp"), "tampered");
  await assert.rejects(verifySnapshot(batch), /uploads differ/);
  assert.deepEqual((await readdir(batch)).sort(), [name, "snapshot.json"].sort());
});

test("verified retention reports by default and never prunes the last two or a manual backup", async (t) => {
  const { root, source, config } = await fixture(t);
  const batches = ["daily-11111111", "daily-22222222", "daily-33333333", "manual-44444444"];
  for (const [i, id] of batches.entries()) {
    const batch = path.join(root, id);
    await snapshot(source, config, batch);
    await verifySnapshot(batch);
    await utimes(path.join(batch, "verified.json"), 100 + i, 100 + i);
  }
  await mkdir(path.join(root, "daily-failed00"));
  assert.equal(await retention(root, 30), 1);
  assert.ok((await readdir(root)).includes(batches[0]));
  assert.equal(await retention(root, 30, true), 1);
  const remaining = await readdir(root);
  assert.ok(!remaining.includes(batches[0]));
  for (const id of [...batches.slice(1), "daily-failed00"]) assert.ok(remaining.includes(id));
  assert.equal(await retention(root, 30, true), 0);
});

test("cache cleanup leaves uploaded photos, unrelated files and recent previews untouched", async (t) => {
  const { root, uploads } = await fixture(t);
  const cache = path.join(root, "cache");
  await mkdir(cache);
  for (const name of ["old.webp.thumbnail.webp", "recent.webp.preview.webp", "other.webp"]) {
    await writeFile(path.join(cache, name), "bytes");
    if (!name.startsWith("recent")) await utimes(path.join(cache, name), 1, 1);
  }
  assert.equal(await prunePreviews(cache), 1);
  assert.deepEqual((await readdir(cache)).sort(), ["other.webp", "recent.webp.preview.webp"]);
  assert.equal(await readFile(path.join(uploads, "photo.webp"), "utf8"), "original");
});
