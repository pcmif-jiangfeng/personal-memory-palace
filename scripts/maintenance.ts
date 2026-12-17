import { lstat, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createBackup } from "./backup.mjs";
import { restoreBackup } from "./restore-backup.mjs";
import { uploadFingerprint } from "./finalize-museum-deletion.ts";

const day = 86400000;

export async function snapshot(data: string, config: string, batch: string) {
  const digest = await uploadFingerprint(path.join(data, "images", "uploads"));
  const backup = await createBackup({
    dataDirectory: data,
    backupRoot: batch,
    configFile: config,
    quiesced: true,
  });
  await writeFile(
    path.join(batch, "snapshot.json"),
    JSON.stringify({ name: path.basename(backup), digest }),
    { flag: "wx", mode: 0o600 },
  );
}

export async function verifySnapshot(batch: string) {
  const { name, digest } = JSON.parse(await readFile(path.join(batch, "snapshot.json"), "utf8"));
  if (!/^backup-\d{8}-\d{6}$/.test(name)) throw new Error("Invalid snapshot name");
  const backup = path.join(batch, name);
  const restored = await mkdtemp(path.join(batch, ".restore-"));
  try {
    const summary = await restoreBackup({ backupDirectory: backup, targetDataDirectory: restored });
    if (digest !== (await uploadFingerprint(path.join(restored, "images", "uploads"))))
      throw new Error("Restored uploads differ from source");
    const config = await readFile(path.join(backup, "config", "app.env"));
    if (
      !config.length ||
      !config.equals(await readFile(path.join(restored, ".migration-config", "app.env")))
    )
      throw new Error("Restored configuration mismatch");
    await writeFile(path.join(batch, "verified.json"), JSON.stringify({ name, ...summary }), {
      mode: 0o600,
      flag: "wx",
    });
    return summary;
  } finally {
    await rm(restored, { recursive: true, force: true });
  }
}

// The cache is mounted separately. Never follow links or traverse source photos.
export async function prunePreviews(root: string, now = Date.now()) {
  let count = 0;
  async function visit(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile() && /\.webp\.(preview|thumbnail)\.webp$/.test(entry.name)) {
        const info = await lstat(file);
        if (info.isFile() && now - info.mtimeMs > 30 * day) {
          await unlink(file);
          count++;
        }
      }
    }
  }
  if (!(await lstat(root)).isDirectory()) throw new Error("Expected cache directory");
  await visit(root);
  return count;
}

async function verifiedBatches(root: string) {
  const verified = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^daily-[A-Za-z0-9]{8}$/.test(entry.name)) continue;
    const dir = path.join(root, entry.name);
    try {
      const marker = path.join(dir, "verified.json");
      const info = await lstat(marker);
      if (!info.isFile()) continue;
      const name = JSON.parse(await readFile(marker, "utf8"))?.name;
      if (typeof name !== "string" || !/^backup-\d{8}-\d{6}$/.test(name)) continue;
      const backup = path.join(dir, name);
      if (!(await lstat(backup)).isDirectory()) continue;
      const database = await lstat(path.join(backup, "database", "palace.sqlite"));
      const config = await lstat(path.join(backup, "config", "app.env"));
      if (!database.isFile() || !database.size || !config.isFile() || !config.size) continue;
      verified.push({ dir, time: info.mtimeMs });
    } catch (error) {
      if (error instanceof SyntaxError) continue;
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return verified;
}

export async function hasRecentBackup(root: string, now = Date.now()) {
  return (await verifiedBatches(root)).some(({ time }) => time <= now && now - time < 1.5 * day);
}

// Only this job's verified batches qualify. Keep at least two, even after long outages.
export async function retention(root: string, keepDays: number, apply = false, now = Date.now()) {
  if (!Number.isSafeInteger(keepDays) || keepDays < 1) throw new Error("Invalid retention period");
  const expired = (await verifiedBatches(root))
    .sort((a, b) => b.time - a.time)
    .slice(2)
    .filter((item) => now - item.time > keepDays * day);
  for (const { dir } of expired) {
    console.log(
      apply ? "Removing expired daily backup" : "Expired daily backup",
      path.basename(dir),
    );
    if (apply) await rm(dir, { recursive: true });
  }
  return expired.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  switch (process.argv[2]) {
    case "check":
      if (!(await hasRecentBackup("/daily"))) process.exitCode = 1;
      break;
    case "snapshot":
      if (process.argv[3] !== "--quiesced") throw new Error("Stop writers before snapshot");
      await snapshot("/source", "/config/app.env", "/batch");
      break;
    case "verify":
      console.log("Restore verified", await verifySnapshot("/batch"));
      break;
    case "cache":
      console.log("Expired previews removed", await prunePreviews("/cache"));
      break;
    case "retention":
      await retention("/daily", Number(process.argv[3]), process.argv[4] === "--apply");
      break;
    default:
      throw new Error("Unknown maintenance operation");
  }
}
