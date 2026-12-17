import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const files = [
  ".dockerignore",
  "Dockerfile",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "next.config.ts",
  "next-env.d.ts",
  "tsconfig.json",
  "eslint.config.mjs",
  "public",
  "scripts",
  "src",
  "ops",
];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD");
if (git("status", "--porcelain", "--", ...files)) {
  throw new Error("部署文件还有未提交的修改。请先检查并提交要发布的代码。");
}
const archive = resolve(process.argv[2] ?? "..", `palace-${commit.slice(0, 12)}.tar.gz`);
const bytes = execFileSync("git", ["archive", "--format=tar.gz", commit, "--", ...files], {
  maxBuffer: 64 * 1024 * 1024,
});
writeFileSync(archive, bytes, { flag: "wx" });
const digest = createHash("sha256").update(readFileSync(archive)).digest("hex");
console.log("Commit", commit);
console.log("Archive", archive);
console.log("SHA256", digest);
