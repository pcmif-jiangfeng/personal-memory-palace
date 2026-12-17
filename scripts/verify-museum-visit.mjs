// Creates only disposable local Museums, sessions and photos; never points at production data.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import sharp from "sharp";
import { initializeDatabase } from "../src/data/database.ts";
import { createUserInDatabase } from "../src/data/user-repository.ts";
import { createMuseumInDatabase } from "../src/data/museum-repository.ts";
import { museumPhotoStorageKey } from "../src/storage/photo-storage-key.ts";

const directory = mkdtempSync(path.join(tmpdir(), "museum-visit-http-"));
const db = initializeDatabase(path.join(directory, "palace.sqlite"), false);
let server;
let output = "";
try {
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
      name: `MUSEUM-${user.displayName}`,
      slug: user.displayName,
    }),
  );
  const [museumId, otherId] = museums.map((museum) => museum.id);
  db.prepare(
    "INSERT INTO museum_memberships (museum_id,user_id,created_at,updated_at) VALUES (?,?,'now','now')",
  ).run(museumId, users[2].id);
  const cookies = users.map((user) => {
    const token = randomBytes(32).toString("base64url");
    db.prepare(
      "INSERT INTO user_sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,'now')",
    ).run(
      createHash("sha256").update(token).digest("hex"),
      user.id,
      new Date(Date.now() + 600000).toISOString(),
    );
    return `memory_palace_user=${token}`;
  });
  const imageBytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#edc9a3" },
  })
    .webp()
    .toBuffer();
  const keys = [];
  for (const [id, prefix] of [
    [museumId, "a"],
    [otherId, "b"],
  ]) {
    const key = museumPhotoStorageKey(id);
    keys.push(key);
    const image = path.join(directory, "images", key);
    mkdirSync(path.dirname(image), { recursive: true });
    writeFileSync(image, imageBytes);
    db.prepare(
      "INSERT INTO stages (id,museum_id,title,created_at,updated_at) VALUES (?,?,?,'now','now')",
    ).run(`${prefix}-stage`, id, `${prefix}-stage-title`);
    db.prepare(
      "INSERT INTO memories (id,museum_id,stage_id,title,story,created_at,updated_at) VALUES (?,?,?,?,?,'now','now')",
    ).run(
      `${prefix}-memory`,
      id,
      `${prefix}-stage`,
      `${prefix}-memory-title`,
      `${prefix}-private-story`,
    );
    db.prepare(
      "INSERT INTO uploaded_photos (id,museum_id,original_name,mime_type,optimized_storage_key,width,height,created_at) VALUES (?,?,'photo','image/webp',?,2,2,'now')",
    ).run(`${prefix}-photo`, id, key);
    db.prepare(
      "INSERT INTO memory_images (id,museum_id,memory_id,storage_key,is_cover,created_at) VALUES (?,?,?,?,1,'now')",
    ).run(`${prefix}-image`, id, `${prefix}-memory`, key);
  }
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: path.resolve(import.meta.dirname, ".."),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        MEMORY_PALACE_DATA_DIR: directory,
        MEMORY_PALACE_DATASET: "owner",
        MEMORY_PALACE_SECURE_COOKIES: "false",
        MEMORY_PALACE_PLATFORM_ADMIN_USER_ID: "",
        MEMORY_PALACE_SESSION_SECRET: "isolated-museum-visit-http-secret-32-characters",
      },
    },
  );
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk) => {
      output = (output + chunk).slice(-5000);
    });
  server.on("error", (error) => {
    output += error.message;
  });
  const get = (url, cookie) =>
    fetch(`${origin}${url}`, {
      headers: cookie ? { Cookie: cookie } : {},
      redirect: "manual",
      signal: AbortSignal.timeout(60000),
    });
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw new Error(output);
    try {
      const response = await fetch(`${origin}/api/photos`, { signal: AbortSignal.timeout(2000) });
      if (response.status === 401) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, output);
  const endpoint = `/api/museums/${museumId}/sharing`;
  const configure = (method, cookie = cookies[0], requestOrigin = origin) =>
    fetch(`${origin}${endpoint}`, {
      method,
      headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}) },
      signal: AbortSignal.timeout(60000),
    });
  assert.equal((await configure("POST", "")).status, 401);
  assert.equal((await configure("POST", cookies[1])).status, 404);
  assert.equal((await configure("POST", cookies[2])).status, 403);
  assert.equal((await configure("POST", cookies[0], "https://untrusted.example")).status, 403);
  const sharing = await configure("POST");
  assert.equal(sharing.status, 200, await sharing.clone().text());
  const { url } = await sharing.json();
  assert.match(url, /^\/visit\/[A-Za-z0-9_-]{43}$/);
  assert.equal((await (await configure("POST")).json()).url, url);
  const token = url.split("/").pop();
  const guestHall = url + "/hall";
  const guestRoom = guestHall + "?chapter=a-stage";
  const guestUnfiled = guestHall + "?chapter=%7Eunfiled";
  const guestClock = "/api/visit/" + token + "/recall";
  db.exec("UPDATE memories SET event_date='1986-04-12' WHERE id='a-memory'");
  assert.ok(!(await (await get(guestRoom)).text()).includes("1986-04-12"));
  db.exec("UPDATE memories SET event_date=NULL WHERE id='a-memory'");
  for (const path of [guestHall, guestRoom]) {
    const res = await get(path);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes("a-private-story") && html.includes("museumShare=" + token));
    assert.ok(!html.includes("b-private-story") && !html.includes('href="/workspace'));
  }
  assert.equal((await get(guestHall + "?chapter=b-stage", cookies[1])).status, 404);
  assert.equal((await get(guestRoom + "&room=0")).status, 404);
  assert.equal((await get(guestUnfiled)).status, 404);
  assert.deepEqual((await (await get(guestClock)).json()).memory, {
    id: "a-memory",
    title: "a-memory-title",
    story: "a-private-story",
  });
  const hall = "/hall?museumId=" + museumId;
  assert.equal((await get(hall)).headers.get("location"), "/account/login");
  assert.equal((await get(hall, cookies[1])).status, 404);
  const hallHtml = await (await get(hall, cookies[2])).text();
  assert.ok(hallHtml.includes("a-private-story"));
  assert.ok(!hallHtml.includes("b-private-story"));
  const chapterUrl = hall + "&chapter=";
  const unfiled = chapterUrl + "%7Eunfiled";
  assert.equal((await get(unfiled, cookies[2])).status, 404);
  db.prepare(
    "INSERT INTO memories(id,museum_id,title,story,created_at,updated_at) VALUES('loose',?,'Loose','unfiled-story','now','now')",
  ).run(museumId);
  assert.ok((await (await get(guestUnfiled)).text()).includes("unfiled-story"));
  db.exec("UPDATE memories SET is_public=0 WHERE id='loose'");
  assert.equal((await get(guestUnfiled, cookies[0])).status, 404);
  assert.equal((await get(unfiled, cookies[1])).status, 404);
  const looseRoom = await (await get(unfiled, cookies[2])).text();
  assert.ok(looseRoom.includes("unfiled-story"));
  assert.ok(!looseRoom.includes("a-private-story"));
  db.exec("UPDATE memories SET trashed_at='now' WHERE id='loose'");
  assert.equal((await get(unfiled, cookies[2])).status, 404);
  db.exec("DELETE FROM memories WHERE id='loose'");
  for (const id of [
    "b-stage",
    "",
    "a-stage&chapter=b-stage",
    "a-stage&room=0",
    "a-stage&room=1&room=2",
  ]) {
    assert.equal((await get(chapterUrl + id, cookies[2])).status, 404);
  }
  db.prepare(
    "INSERT INTO stages (id,museum_id,title,created_at,updated_at) VALUES ('empty',?,'Empty','now','now')",
  ).run(museumId);
  const emptyRoom = await get(chapterUrl + "empty&room=8", cookies[2]);
  assert.equal(emptyRoom.status, 200);
  assert.ok(!(await emptyRoom.text()).includes("a-private-story"));
  db.exec("UPDATE stages SET trashed_at='now' WHERE id='empty'");
  assert.equal((await get(chapterUrl + "empty", cookies[2])).status, 404);
  db.exec("DELETE FROM stages WHERE id='empty'");
  if (process.env.PALACE_TEST_PLAYWRIGHT) {
    const { verifyGallery } = await import("./verify-gallery.mjs");
    await verifyGallery({ db, directory, museumId, origin, url, key: keys[0], cookie: cookies[0] });
  }
  const home = await get(url);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("location"), null);
  const homeHtml = await home.text();
  for (const text of [
    "MUSEUM-owner",
    guestHall,
    "a-memory-title",
    "a-stage-title",
    `${url}/memories/a-memory`,
    "分享网站",
  ])
    assert.ok(homeHtml.includes(text), text);
  for (const text of [
    "b-memory-title",
    "b-private-story",
    'href="/hall',
    'href="/workspace',
    'href="/trash',
    users[0].email,
  ])
    assert.ok(!homeHtml.includes(text), text);
  const detailUrl = `${url}/memories/a-memory`;
  const detail = await get(detailUrl);
  assert.equal(detail.status, 200);
  assert.ok((await detail.text()).includes("a-private-story"));
  assert.equal((await get(`${url}/stages/a-stage`)).status, 200);
  assert.equal((await get(`${url}/memories/b-memory`)).status, 404);
  assert.equal((await get(`${url}/stages/b-stage`)).status, 404);
  assert.equal((await get(`/media/${keys[0]}`)).status, 404);
  assert.equal((await get(`/media/${keys[0]}?museumShare=${token}`)).status, 200);
  assert.equal((await get(`/media/${keys[0]}?variant=thumbnail&museumShare=${token}`)).status, 200);
  assert.equal((await get(`/media/${keys[1]}?museumShare=${token}`)).status, 404);
  assert.equal((await get("/")).headers.get("location"), "/account/login");
  assert.equal(
    (await get(`/workspace?museumId=${museumId}`)).headers.get("location"),
    "/account/login",
  );
  const privateWrite = await fetch(
    `${origin}/api/memories/a-memory?museumId=${museumId}&museumShare=${token}`,
    {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "trash" }),
    },
  );
  assert.equal(privateWrite.status, 401);
  const ownerPreview = await (await get(url, cookies[0])).text();
  assert.ok(!ownerPreview.includes('href="/workspace'));
  assert.ok(!ownerPreview.includes('href="/trash'));
  assert.ok(!ownerPreview.includes('class="account-menu'));
  db.exec(
    "UPDATE memories SET title='updated-visit-title',story='updated-visit-story' WHERE id='a-memory'",
  );
  assert.ok((await (await get(detailUrl)).text()).includes("updated-visit-story"));
  assert.ok((await (await get(`${url}?q=updated-visit`)).text()).includes("updated-visit-title"));
  assert.ok(!(await (await get(`${url}?q=b-private`)).text()).includes("b-private-story"));
  // The browser journey may have published another memory in this disposable museum.
  db.prepare("UPDATE memories SET is_public=0 WHERE museum_id=?").run(museumId);
  for (const path of [guestHall, guestRoom]) {
    const html = await (await get(path, cookies[0])).text();
    assert.ok(
      !html.includes("updated-visit-title") &&
        !html.includes("updated-visit-story") &&
        !html.includes(keys[0]),
    );
  }
  assert.deepEqual(await (await get(guestClock, cookies[0])).json(), { memory: null });
  assert.equal((await get("/media/" + keys[0] + "?museumShare=" + token, cookies[0])).status, 404);
  assert.equal((await get(detailUrl)).status, 404);
  assert.equal((await get(`/media/${keys[0]}?museumShare=${token}`)).status, 404);
  db.exec(
    "UPDATE memories SET is_public=1 WHERE id='a-memory'; UPDATE stages SET is_public=0 WHERE id='a-stage'",
  );
  assert.equal((await get(`${url}/stages/a-stage`)).status, 404);
  assert.equal((await get(detailUrl)).status, 404);
  assert.equal((await get(`/media/${keys[0]}?museumShare=${token}`)).status, 404);
  assert.equal((await get(guestRoom, cookies[0])).status, 404);
  assert.ok(!(await (await get(guestHall)).text()).includes("a-stage-title"));
  assert.deepEqual(await (await get(guestClock)).json(), { memory: null });
  db.exec("UPDATE stages SET is_public=1 WHERE id='a-stage'");
  assert.equal((await get(detailUrl)).status, 200);
  assert.equal((await configure("DELETE")).status, 200);
  assert.equal((await get(url)).status, 404);
  assert.equal((await get(detailUrl)).status, 404);
  assert.equal((await get(`/media/${keys[0]}?museumShare=${token}`)).status, 404);
  const nextUrl = (await (await configure("POST")).json()).url;
  assert.notEqual(nextUrl, url);
  for (const path of [guestHall, guestRoom, guestClock])
    assert.equal((await get(path, cookies[0])).status, 404);
  assert.equal((await get(nextUrl + "/hall")).status, 200);
  assert.equal((await get(nextUrl)).status, 200);
  assert.equal(
    db.prepare("SELECT story FROM memories WHERE id='b-memory'").get().story,
    "b-private-story",
  );
  console.log(
    "PASS: anonymous Museum/gallery/Stage/Memory/images, scoped search, live updates, owner-only sharing, read-only permissions, hidden content/media, revocation and fresh tokens; private pages remain protected.",
  );
} catch (error) {
  console.error(output);
  throw error;
} finally {
  if (server && server.exitCode === null)
    await new Promise((resolve) => {
      server.once("exit", resolve);
      if (!server.kill()) resolve();
    });
  db.close();
  assert.equal(path.dirname(directory), tmpdir());
  assert.ok(path.basename(directory).startsWith("museum-visit-http-"));
  rmSync(directory, { recursive: true, force: true });
}
