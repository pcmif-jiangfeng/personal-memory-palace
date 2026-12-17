import { DatabaseSync } from "node:sqlite";
import { readFile, rename } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createBackup } from "./backup.mjs";
import { restoreBackup } from "./restore-backup.mjs";
import { uploadFingerprint } from "./finalize-museum-deletion.ts";
import { runDatabaseMigrations } from "../src/data/migrations.ts";

export async function prepareUpdate(source: string, config: string, backups: string, work: string) {
  const dbPath = path.join(source, "palace.sqlite");
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const versions = db.prepare("SELECT version FROM schema_migrations ORDER BY version").all();
    if (
      ![36, 37, 38, 39, 40].includes(versions.length) ||
      versions.some((row, i) => row.version !== i + 1)
    )
      throw new Error(
        "Expected collaboration schema 36, 37, 38, 39 or 40. Check migration history.",
      );
    for (const table of ["pending_uploads", "photo_deletion_jobs"]) {
      if (db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get())
        throw new Error(`Unfinished file operations: ${table}`);
    }
  } finally {
    db.close();
  }

  const uploads = path.join("images", "uploads");
  const digest = await uploadFingerprint(path.join(source, uploads));
  const backupDirectory = await createBackup({
    dataDirectory: source,
    backupRoot: backups,
    configFile: config,
    quiesced: true,
  });
  console.log("Backup:", path.basename(backupDirectory));
  const stage = path.join(work, "candidate");
  const summary = await restoreBackup({ backupDirectory, targetDataDirectory: stage });
  if (digest !== (await uploadFingerprint(path.join(stage, uploads))))
    throw new Error("Restored photos differ from source");
  const privateConfig = path.join(stage, ".migration-config");
  if (!(await readFile(config)).equals(await readFile(path.join(privateConfig, "app.env"))))
    throw new Error("Restored configuration differs from source");
  await rename(privateConfig, path.join(work, "verified-config"));

  const candidate = new DatabaseSync(path.join(stage, "palace.sqlite"));
  try {
    runDatabaseMigrations(candidate);
    if (
      candidate.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
      candidate.prepare("PRAGMA foreign_key_check").get() ||
      !candidate
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name='memory_anniversaries'")
        .get() ||
      !candidate
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='memory_drafts'")
        .get() ||
      !candidate
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name='photo_catalog_page'")
        .get()
    )
      throw new Error("Candidate database verification failed");
  } finally {
    candidate.close();
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv[2] !== "--quiesced") throw new Error("Stop all writers first");
  console.log("Verified:", await prepareUpdate("/source", "/config/app.env", "/backup", "/work"));
}
