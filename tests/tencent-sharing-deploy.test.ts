import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const bash =
  process.env.PALACE_TEST_BASH ??
  (process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "/bin/bash");
const revision = "a".repeat(40);
const script = path.resolve("scripts/deploy-museum-sharing.sh").replaceAll("\\", "/");

// Docker, network, Git and timeouts are replaced. No real containers or production paths are used.
function fixture(scenario: string) {
  const root = mkdtempSync(path.join(tmpdir(), "sharing-deploy-test-"));
  const bin = path.join(root, "bin");
  mkdirSync(bin);
  const log = path.join(root, "calls.jsonl");
  const state = path.join(root, "state.json");
  const driver = path.join(root, "driver.cjs");
  writeFileSync(
    driver,
    `
const fs = require('node:fs');
const [tool,...args]=process.argv.slice(2);
fs.appendFileSync(process.env.DEPLOY_TEST_LOG, JSON.stringify({tool,args})+'\\n');
let state = fs.existsSync(process.env.DEPLOY_TEST_STATE) ? JSON.parse(fs.readFileSync(process.env.DEPLOY_TEST_STATE,'utf8')) : { renamed:false, current:true };
const scenario=process.env.DEPLOY_TEST_SCENARIO;
function finish(status=0,output='') { fs.writeFileSync(process.env.DEPLOY_TEST_STATE,JSON.stringify(state)); if(output) process.stdout.write(output+'\\n'); process.exit(status); }
if(tool==='git') finish(0,args.includes('rev-parse') ? process.env.DEPLOY_TEST_REVISION : '');
if(tool==='timeout') finish();
if(tool==='curl') finish(0,scenario==='https-failure' ? '503' : '200');
if(tool!=='docker') finish(1);
if(args[0]==='inspect') {
  const formatIndex=args.indexOf('-f');
  if(formatIndex>=0) {
    const format=args[formatIndex+1];
    if(format.includes('.State.Running')) finish(0,'true');
    if(format.includes('.Mounts')) finish(0,'bind');
    if(format.includes('.Image')) finish(0,'sha256:fixture-old-image');
    if(format.includes('NetworkMode')) finish(0,'bridge');
    if(format.includes('RestartPolicy.Name')) finish(0,'unless-stopped');
    if(format.includes('PortBindings')) finish(0,'0.0.0.0|80\\n::|80');
    if(format.includes('.Config.Env')) finish(0,'MEMORY_PALACE_DATASET=owner\\nFIXTURE_SECRET=never-print-this-fixture');
    finish(1);
  }
  const name=args.at(-1);
  if(name.includes('-before-share-')) finish(state.renamed ? 0 : 1,'{}');
  finish(state.current ? 0 : 1,'{}');
}
if(args[0]==='exec') finish(scenario==='old-schema' && args.join(' ').includes('Unexpected production') ? 1 : 0);
if(args[0]==='build') finish(scenario==='build-failure' ? 1 : 0);
if(args[0]==='run') {
  if(args.includes('/app/maintenance/backup.mjs')) finish(scenario==='backup-failure' ? 1 : 0,'Backup created: /deploy/backups/backup-fixture');
  if(args.includes('/app/maintenance/restore-backup.mjs')) finish(scenario==='restore-failure' ? 1 : 0,'Restore prepared');
  if(args.includes('-d')) {state.current=true; finish(scenario==='run-failure' ? 1 : 0);}
  finish();
}
if(args[0]==='rename') {state.renamed=args[1]==='personal-memory-palace'; state.current=!state.renamed; finish();}
if(args[0]==='rm') {state.current=false; finish();}
if(['stop','start','update','logs'].includes(args[0])) finish();
finish(1);
`,
  );
  const executable = process.execPath.replaceAll("\\", "/");
  const normalizedDriver = driver.replaceAll("\\", "/");
  for (const name of ["docker", "git", "curl", "timeout"]) {
    const mock = path.join(bin, name);
    writeFileSync(
      mock,
      `#!/usr/bin/env bash\nexec '${executable.replaceAll("'", "'\\''")}' '${normalizedDriver.replaceAll("'", "'\\''")}' '${name}' "$@"\n`,
    );
    chmodSync(mock, 0o700);
  }
  const run = () =>
    spawnSync(
      bash,
      [
        "--noprofile",
        "--norc",
        "-c",
        'deploy_mock_bin="$DEPLOY_TEST_BIN"; if command -v cygpath >/dev/null; then deploy_mock_bin="$(cygpath -u "$deploy_mock_bin")"; fi; export PATH="$deploy_mock_bin:$PATH"; source "$DEPLOY_TEST_SCRIPT" "$DEPLOY_TEST_REVISION"',
      ],
      {
        encoding: "utf8",
        timeout: 30000,
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          MSYS_NO_PATHCONV: "1",
          MEMORY_PALACE_DEPLOY_BASE: path.join(root, "production").replaceAll("\\", "/"),
          DEPLOY_TEST_LOG: log,
          DEPLOY_TEST_STATE: state,
          DEPLOY_TEST_SCENARIO: scenario,
          DEPLOY_TEST_REVISION: revision,
          DEPLOY_TEST_BIN: bin.replaceAll("\\", "/"),
          DEPLOY_TEST_SCRIPT: script,
        },
      },
    );
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as { tool: string; args: string[] })
      : [];
  const cleanup = () => {
    assert.equal(path.dirname(root), tmpdir());
    assert.ok(path.basename(root).startsWith("sharing-deploy-test-"));
    rmSync(root, { recursive: true, force: true });
  };
  return { root, run, calls, cleanup };
}

test("Tencent sharing deploy Bash syntax is valid", { skip: !existsSync(bash) }, () => {
  const result = spawnSync(bash, ["-n", script], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test(
  "Tencent sharing deployment preserves original bindings, mounts and private environment, verifies backups, and retains a stopped rollback container",
  { skip: !existsSync(bash) },
  () => {
    const f = fixture("success");
    try {
      const result = f.run();
      assert.equal(result.status, 0, result.stderr);
      const calls = f.calls();
      assert.ok(calls.some((call) => call.tool === "git" && call.args.includes("rev-parse")));
      assert.ok(calls.some((call) => call.tool === "timeout" && call.args.includes("fetch")));
      const launch = calls.find(
        (call) => call.tool === "docker" && call.args[0] === "run" && call.args.includes("-d"),
      )!;
      assert.ok(launch.args.includes("0.0.0.0:80:3000"));
      assert.ok(launch.args.includes("[::]:80:3000"));
      assert.ok(launch.args.includes("--volumes-from"));
      assert.ok(launch.args.includes("--env-file"));
      assert.ok(launch.args.includes("HOSTNAME=0.0.0.0"));
      assert.ok(calls.some((call) => call.args.includes("/app/maintenance/restore-backup.mjs")));
      assert.ok(
        calls.some(
          (call) =>
            call.tool === "docker" &&
            call.args[0] === "update" &&
            call.args.includes("--restart=no"),
        ),
      );
      const deployment = path.join(f.root, "production", "deployments");
      const snapshot = path.join(deployment, readdirSync(deployment)[0]);
      assert.ok(
        readFileSync(path.join(snapshot, "runtime.env"), "utf8").includes(
          "never-print-this-fixture",
        ),
      );
      assert.ok(!(result.stdout + result.stderr).includes("never-print-this-fixture"));
      const order = (command: string) =>
        calls.findIndex((call) => call.tool === "docker" && call.args[0] === command);
      assert.ok(order("build") < order("stop"));
      assert.ok(order("stop") < order("rename"));
      assert.ok(!calls.some((call) => call.tool === "docker" && call.args[0] === "rm"));
    } finally {
      f.cleanup();
    }
  },
);

for (const scenario of [
  "old-schema",
  "build-failure",
  "backup-failure",
  "restore-failure",
  "run-failure",
  "https-failure",
]) {
  test(`Tencent sharing deployment safely handles ${scenario}`, { skip: !existsSync(bash) }, () => {
    const f = fixture(scenario);
    try {
      const result = f.run();
      assert.notEqual(result.status, 0, result.stderr);
      const calls = f.calls();
      if (scenario === "build-failure")
        assert.ok(calls.some((call) => call.tool === "docker" && call.args[0] === "build"));
      if (scenario === "backup-failure")
        assert.ok(calls.some((call) => call.args.includes("/app/maintenance/backup.mjs")));
      if (scenario === "restore-failure")
        assert.ok(calls.some((call) => call.args.includes("/app/maintenance/restore-backup.mjs")));
      if (scenario === "https-failure") assert.ok(calls.some((call) => call.tool === "curl"));
      const stopped = calls.some((call) => call.tool === "docker" && call.args[0] === "stop");
      assert.equal(stopped, !["old-schema", "build-failure"].includes(scenario));
      if (stopped)
        assert.ok(
          calls.some(
            (call) =>
              call.tool === "docker" &&
              call.args[0] === "start" &&
              call.args[1] === "personal-memory-palace",
          ),
        );
      const replaced = ["run-failure", "https-failure"].includes(scenario);
      assert.equal(
        calls.some((call) => call.tool === "docker" && call.args[0] === "rm"),
        replaced,
      );
      if (replaced)
        assert.ok(
          calls.some(
            (call) =>
              call.tool === "docker" &&
              call.args[0] === "rename" &&
              call.args.at(-1) === "personal-memory-palace",
          ),
        );
      assert.ok(!(result.stdout + result.stderr).includes("never-print-this-fixture"));
    } finally {
      f.cleanup();
    }
  });
}
