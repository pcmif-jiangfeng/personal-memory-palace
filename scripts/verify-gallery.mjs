import assert from "node:assert/strict";
import path from "node:path";
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { museumToday } from "../src/domain/memory-date.ts";
import { museumPhotoStorageKey } from "../src/data/photo-access.ts";

async function followMusic(page) {
  const audio = page.locator(".background-music audio");
  if (await audio.evaluate((el) => el.paused)) await page.locator(".background-music-toggle").tap();
  await page.waitForFunction(() => document.querySelector("audio").currentTime > 0.1);
  const player = await audio.elementHandle();
  const start = await player.evaluate((el) => {
    el.volume = 0.27;
    el.addEventListener("pause", () => {
      el.dataset.interrupted = "yes";
    });
    return el.currentTime;
  });
  return async () => {
    assert.ok(
      await audio.evaluate((el, original) => el === original, player),
      "Player was replaced",
    );
    assert.ok(
      await player.evaluate(
        (el, time) =>
          !el.paused && !el.dataset.interrupted && el.currentTime > time && el.volume === 0.27,
        start,
      ),
      "Music stopped or reset during navigation",
    );
  };
}

export async function verifyGallery({ db, directory, museumId, origin, url, key, cookie }) {
  const { chromium } = await import(process.env.PALACE_TEST_PLAYWRIGHT);
  const browser = await chromium.launch({ executablePath: process.env.PALACE_TEST_CHROME });
  try {
    const pixels = Buffer.alloc(2048 * 1248 * 3);
    for (let i = 0; i < pixels.length; i++) pixels[i] = ((i * 17) ^ (i >> 9)) & 255;
    writeFileSync(
      path.join(directory, "images", key),
      await sharp(pixels, { raw: { width: 2048, height: 1248, channels: 3 } })
        .webp()
        .toBuffer(),
    );
    const insert = db.prepare(
      "INSERT INTO memories(id,museum_id,stage_id,title,story,created_at,updated_at) VALUES(?,?,'a-stage',?,?,'before','before')",
    );
    for (let i = 0; i < 119; i++)
      insert.run("bench-" + i, museumId, "Trip " + i, "Travel ".repeat(400));
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin + url, { waitUntil: "networkidle" });
    const stats = await page.evaluate(() => ({
      cards: document.querySelectorAll(".memory-card").length,
      nodes: document.getElementsByTagName("*").length,
      htmlBytes: performance.getEntriesByType("navigation")[0].decodedBodySize,
      mediaBytes: performance
        .getEntriesByType("resource")
        .filter((r) => r.name.includes("/media/"))
        .reduce((n, r) => n + r.decodedBodySize, 0),
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    console.log("Mobile gallery", stats);
    assert.equal(stats.overflow, false);
    assert.equal(stats.cards, 24);
    const feedback = page.locator(".site-share-feedback");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } });
    });
    await page.locator(".site-share-button").tap();
    await feedback.getByText(/参观链接已复制/).waitFor();
    assert.equal(await feedback.locator("input,button").count(), 0);
    await feedback.waitFor({ state: "detached", timeout: 5000 });
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {
        throw new Error("permission denied");
      };
    });
    await page.locator(".site-share-button").tap();
    assert.equal(await feedback.locator("input").inputValue(), origin + url);
    await feedback.getByText("收起").tap();
    await feedback.waitFor({ state: "detached" });
    const checkGuestMusic = await followMusic(page);
    const visitorHall = origin + url + "/hall";
    await page.getByRole("link", { name: "漫游大厅" }).tap();
    await page.waitForURL(visitorHall);
    const visitorPanel = page.locator("dialog[open]");
    const visitorGuide = async (name) => {
      await page.getByRole("button", { name: /导览/ }).tap();
      await visitorPanel.getByRole("button", { name }).tap();
    };
    await visitorGuide(/书桌/);
    assert.equal(await visitorPanel.locator("a").getAttribute("href"), url + "#collection");
    await page.keyboard.press("Escape");
    await visitorGuide(/时间齿轮/);
    assert.ok(
      (await visitorPanel.locator("a").getAttribute("href")).startsWith(url + "/memories/"),
    );
    await page.keyboard.press("Escape");
    await visitorGuide(/相框 01/);
    const sharedPhoto = visitorPanel.locator(".hall-photo");
    await sharedPhoto.evaluate((img) => img.decode());
    assert.equal(
      new URL(await sharedPhoto.getAttribute("src"), origin).searchParams.get("museumShare"),
      url.split("/").pop(),
    );
    assert.equal(await visitorPanel.locator("a").getAttribute("href"), url + "/memories/a-memory");
    await page.keyboard.press("Escape");
    await visitorGuide(/人生章节/);
    assert.equal(await visitorPanel.getByText(/管理人生章节/).count(), 0);
    await visitorPanel.getByRole("link", { name: /走进/ }).tap();
    await page.waitForURL(visitorHall + "?chapter=a-stage");
    await visitorGuide(/下一展室/);
    await page.waitForURL(visitorHall + "?chapter=a-stage&room=2");
    await visitorGuide(/章节相册/);
    await visitorPanel.getByRole("link", { name: /查看完整章节/ }).tap();
    await page.getByRole("link", { name: "漫游本章" }).tap();
    await page.waitForURL(visitorHall + "?chapter=a-stage");
    await page.getByRole("link", { name: /中央大厅/ }).tap();
    await page.getByRole("link", { name: /网页模式/ }).tap();
    await page.waitForURL(origin + url);
    console.log(
      "PASS guest hall, scoped media, clock, album, adjacent rooms and return to shared site",
    );
    await checkGuestMusic();
    await page.locator(".background-music-toggle").tap();
    const pausedAt = await page.locator("audio").evaluate((el) => el.currentTime);
    await page.locator("#museum-visit-query").fill("Trip");
    await page.locator("#visit-search button").tap();
    await page.waitForURL(origin + url + "?q=Trip");
    await page.getByText("下一页", { exact: true }).click();
    await page.waitForURL(/page=2/);
    assert.equal(new URL(page.url()).searchParams.get("q"), "Trip");
    assert.equal(await page.locator(".memory-card").count(), 24);
    assert.ok(
      await page
        .locator("audio")
        .evaluate((el, time) => el.paused && el.currentTime === time && time > 0, pausedAt),
    );
    console.log("PASS guest music continuity and manual pause across search and pagination");
    await page.goto(origin + url + "/stages/a-stage?page=5");
    assert.equal(await page.locator(".memory-card").count(), 24);
    await page.goto(origin + url + "/memories/a-memory", { waitUntil: "networkidle" });
    assert.equal(await page.locator(".exhibition-pager").count(), 0);
    assert.equal(await page.locator(".later-note-composer").count(), 0);
    const hero = page.locator(".exhibition-hero img");
    assert.equal(
      new URL(await hero.evaluate((img) => img.currentSrc)).searchParams.get("variant"),
      "preview",
    );
    assert.ok(
      await hero.evaluate((img) => {
        const box = img.getBoundingClientRect();
        return getComputedStyle(img).objectFit === "contain" && box.bottom <= innerHeight;
      }),
      "The landscape cover should fit in the mobile opening without cropping",
    );
    await page.locator(".photo-viewer-trigger").first().tap();
    await page.locator(".photo-viewer-image").waitFor();
    assert.equal(
      await page.locator(".photo-viewer-image").evaluate((img) => img.naturalWidth),
      2048,
    );
    await page.locator(".photo-viewer-close").tap();
    await page.locator(".photo-viewer").waitFor({ state: "detached" });
    await page
      .context()
      .addCookies([{ name: "memory_palace_user", value: cookie.split("=")[1], url: origin }]);
    await page.goto(origin + "/workspace?museumId=" + museumId, { waitUntil: "networkidle" });
    const tile = page.locator(".photo-tile-select").first();
    await tile.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const target = await tile.boundingBox();
    assert.ok(
      await tile.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
      "Touch target is outside the visible tile",
    );
    assert.ok(target);
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: target.x + target.width / 2, y: target.y + target.height / 2 }],
    });
    await page.locator(".photo-tile.is-selected").first().waitFor({ timeout: 4000 });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.ok((await page.locator(".photo-tile-delete").first().boundingBox()).height >= 44);
    let release;
    const delayed = new Promise((resolve) => {
      release = resolve;
    });
    await page.route("**/api/photos?*selection=ids*", async (route) => {
      await delayed;
      await route.continue().catch(() => {});
    });
    const pending = page.waitForRequest((req) => req.url().includes("selection=ids"), {
      timeout: 4000,
    });
    await page.getByRole("button", { name: "全选当前筛选结果" }).tap();
    const request = await pending;
    const aborted = page.waitForEvent("requestfailed", {
      predicate: (failed) => failed === request,
      timeout: 4000,
    });
    await page.getByRole("button", { name: "取消选择", exact: true }).tap();
    release();
    await aborted;
    assert.equal(await page.locator(".photo-tile.is-selected").count(), 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.goto(origin + "/stages/a-stage?museumId=" + museumId, { waitUntil: "networkidle" });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    assert.equal(
      await page.getByRole("link", { name: "漫游本章" }).getAttribute("href"),
      "/hall?museumId=" + museumId + "&chapter=a-stage",
    );
    const home = origin + "/?museumId=" + museumId;
    const prompt = page.locator(".story-photo");
    await page.goto(home, { waitUntil: "networkidle" });
    assert.equal(await prompt.count(), 0);
    // A dated pair, undated memories and a second catalogue page.
    db.exec(
      "UPDATE memories SET event_date='2001-04-01' WHERE id='a-memory'; UPDATE memories SET event_date='2005-04-01' WHERE id='bench-7'",
    );
    for (let i = 0; i < 4; i++)
      db.prepare(
        "INSERT INTO stages(id,museum_id,title,created_at,updated_at) VALUES(?,?,?,'then','then')",
      ).run("extra-" + i, museumId, "Extra " + i);
    const hallUrl = origin + "/hall?museumId=" + museumId;
    const walk = await browser.newPage({ viewport: { width: 1152, height: 768 }, hasTouch: true });
    await walk.context().addCookies(await page.context().cookies());
    const wallRequests = [];
    walk.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/media/")) wallRequests.push(url.searchParams.get("variant"));
    });
    await walk.goto(hallUrl, { waitUntil: "networkidle" });
    await walk.locator(".hall-loading").waitFor({ state: "hidden" });
    assert.ok(wallRequests.length && wallRequests.every((v) => v === "thumbnail"));
    // The desk is left of the initial position, at (112, 211) in world coordinates.
    await walk.locator(".hall canvas").tap({ position: { x: 160, y: 422 } });
    await walk.locator(".hall-interact").waitFor({ state: "hidden", timeout: 3000 });
    await walk.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    await walk.getByRole("button", { name: /导览/ }).tap();
    await walk.getByRole("button", { name: "关闭" }).tap();
    await walk.locator("dialog[open] h2").filter({ hasText: "书桌" }).waitFor({ timeout: 4000 });
    await walk.keyboard.press("Escape");
    await walk.getByRole("button", { name: /导览/ }).tap();
    await walk.getByRole("button", { name: /馆藏记忆/ }).tap();
    await walk.locator("dialog[open] a.hall-row").first().waitFor({ timeout: 1000 });
    await walk.keyboard.press("Escape");
    assert.match(await walk.locator(".hall-interact").innerText(), /馆藏记忆/);
    await walk.keyboard.down("ArrowLeft");
    await walk
      .locator(".hall-interact")
      .filter({ hasText: "馆藏记忆" })
      .waitFor({ state: "hidden", timeout: 1800 });
    await walk.keyboard.up("ArrowLeft");
    await walk.close();
    console.log("PASS hall thumbnail requests, interrupted walk and direct guide arrival");
    const checkMemberMusic = await followMusic(page);
    await page.getByRole("link", { name: "漫游大厅" }).tap();
    await page.waitForURL(origin + "/hall?museumId=" + museumId);
    const interaction = page.locator(".hall-interact");
    await interaction.waitFor();
    const panel = page.locator(".hall-dialog[open]");
    await page.keyboard.press("e");
    await panel.locator("h3").waitFor({ timeout: 5000 });
    const recalled = new URL(await panel.locator("a").getAttribute("href"), origin);
    assert.equal(recalled.searchParams.get("museumId"), museumId);
    assert.match(recalled.pathname, /^\/memories\/(a-memory|bench-\d+)$/);
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: /导览/ }).tap();
    await panel.getByText(/相框 01/).tap();
    await panel.locator(".hall-photo").waitFor({ timeout: 6000 });
    assert.equal(await panel.locator("h3").innerText(), "a-memory-title");
    const photoUrl = new URL(await panel.locator(".hall-photo").getAttribute("src"), origin);
    assert.ok(photoUrl.pathname.includes(key));
    assert.equal(photoUrl.searchParams.get("variant"), "preview");
    await panel.getByRole("button", { name: "关闭" }).tap();
    assert.match(await interaction.innerText(), /相框 01/);
    await page.getByRole("button", { name: /导览/ }).tap();
    await panel.getByText("人生章节", { exact: false }).tap();
    await panel.getByRole("button", { name: /下一页/ }).tap();
    assert.equal(await panel.locator(".hall-row").count(), 1);
    await panel.getByRole("searchbox").fill("a-stage");
    await panel.getByRole("link", { name: /走进「a-stage-title」/ }).tap();
    await page.waitForURL(origin + "/hall?museumId=" + museumId + "&chapter=a-stage");
    assert.equal(await page.locator(".hall-title h1").innerText(), "a-stage-title");
    await page.getByRole("button", { name: /导览/ }).tap();
    await panel.getByText(/窗边相框 01/).tap();
    assert.equal(await panel.locator("time").innerText(), "2001-04-01");
    await panel.getByRole("link", { name: /阅读完整记忆/ }).tap();
    await page.waitForURL(origin + "/memories/a-memory?museumId=" + museumId);
    await checkMemberMusic();
    await page.goBack();
    await interaction.filter({ hasText: "窗边相框 01" }).waitFor({ timeout: 5000 });
    assert.equal(await panel.count(), 0);
    const roomLabel = page.locator(".hall-title small");
    assert.equal(await roomLabel.innerText(), "第 1 / 30 展室");
    const visit = async (name) => {
      await page.getByRole("button", { name: /导览/ }).tap();
      await panel.getByText(name).tap();
    };
    await visit(/下一展室/);
    await interaction.filter({ hasText: "上一展室" }).waitFor({ timeout: 10000 });
    assert.equal(await roomLabel.innerText(), "第 2 / 30 展室");
    await interaction.tap();
    await interaction.filter({ hasText: "下一展室" }).waitFor({ timeout: 6000 });
    await visit(/章节相册/);
    const rows = panel.locator(".hall-pages .hall-row");
    await rows.first().waitFor({ timeout: 8000 });
    assert.match(await rows.nth(0).innerText(), /a-memory-title/);
    assert.match(await rows.nth(1).innerText(), /Trip 7/);
    await panel.getByRole("searchbox").fill("Trip 99");
    await rows.first().tap();
    await interaction.filter({ hasText: "画架 120" }).waitFor({ timeout: 6000 });
    assert.equal(await roomLabel.innerText(), "第 30 / 30 展室");
    await interaction.tap();
    assert.equal(await panel.locator("h3").innerText(), "Trip 99");
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: /中央大厅/ }).tap();
    await interaction.filter({ hasText: "人生章节" }).tap();
    await panel.getByRole("link", { name: /续逛第 30 室/ }).tap();
    await interaction.filter({ hasText: "画架 120" }).waitFor({ timeout: 6000 });
    assert.equal(await roomLabel.innerText(), "第 30 / 30 展室");
    await page.getByRole("link", { name: /中央大厅/ }).tap();
    db.exec(
      "DELETE FROM stages WHERE id LIKE 'extra-%'; UPDATE memories SET event_date=NULL WHERE id IN ('a-memory','bench-7')",
    );
    await interaction.filter({ hasText: "人生章节" }).waitFor({ timeout: 5000 });
    await page.getByRole("link", { name: /网页模式/ }).tap();
    await page.waitForURL(home, { waitUntil: "load" });
    await page.locator(".gallery-entrance").waitFor();
    console.log(
      "PASS mobile hall, scoped clock and frame, chapter and position restoration, return to classic gallery",
    );
    await checkMemberMusic();
    console.log("PASS member music through exhibits, memory detail, back and web mode");
    const entrance = page.locator(".gallery-entrance");
    const print = entrance.locator("figure");
    assert.equal(await entrance.locator("h1").innerText(), "MUSEUM-owner");
    assert.equal(await page.locator(".collection-years").count(), 0);
    assert.equal(await entrance.locator('a[href="#anniversaries"]').count(), 0);
    assert.equal(
      await print.locator("a").getAttribute("href"),
      "/memories/a-memory?museumId=" + museumId,
    );
    assert.ok((await print.locator("img").getAttribute("src")).includes(key));
    for (const width of [1366, 375]) {
      await page.setViewportSize({ width, height: 812 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      await entrance.locator('a[href="#collection"]').click();
      await page.waitForFunction(
        () => {
          const top = document.querySelector("#collection").getBoundingClientRect().top;
          return (
            top >= document.querySelector(".site-header").getBoundingClientRect().bottom &&
            top < innerHeight
          );
        },
        undefined,
        { timeout: 4000 },
      );
      await page.goto(home, { waitUntil: "load" });
      await entrance.locator("h1").waitFor();
    }
    const untoldKeys = [];
    for (const id of ["untold-1", "untold-2"]) {
      const storageKey = museumPhotoStorageKey(museumId);
      untoldKeys.push(storageKey);
      writeFileSync(
        path.join(directory, "images", storageKey),
        await sharp({ create: { width: 64, height: 64, channels: 3, background: "#a98658" } })
          .webp()
          .toBuffer(),
      );
      db.prepare(
        "INSERT INTO uploaded_photos(id,museum_id,original_name,mime_type,optimized_storage_key,width,height,created_at) VALUES (?,?,'untold','image/webp',?,64,64,'now')",
      ).run(id, museumId, storageKey);
    }
    const cover = db.prepare("UPDATE museums SET cover_photo_id=? WHERE id=?");
    cover.run("untold-1", museumId);
    const [coverKey] = untoldKeys;
    await page.reload({ waitUntil: "networkidle" });
    assert.ok((await print.locator("img").getAttribute("src")).includes(coverKey));
    assert.equal(await print.locator("a").count(), 0);
    assert.match(await print.innerText(), /120 段记忆/);
    db.prepare("UPDATE uploaded_photos SET trashed_at='now' WHERE id='untold-1'").run();
    await page.reload({ waitUntil: "networkidle" });
    assert.ok((await print.locator("img").getAttribute("src")).includes(key));
    db.prepare("UPDATE uploaded_photos SET trashed_at=NULL WHERE id='untold-1'").run();
    await page.goto(origin + url, { waitUntil: "networkidle" });
    assert.equal(await entrance.count(), 0);
    assert.ok(!(await page.content()).includes(coverKey));
    cover.run(null, museumId);
    assert.equal(await prompt.count(), 0);
    await page.goto(home, { waitUntil: "networkidle" });
    await prompt.scrollIntoViewIfNeeded();
    const write = prompt.getByRole("link", { name: "写下这段记忆" });
    const first = await write.getAttribute("href");
    const firstPrint = await prompt.locator(".story-print img").elementHandle();
    const buttonTop = await write.evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(
      await write.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.top >= document.querySelector(".site-header").getBoundingClientRect().bottom &&
          rect.bottom <= innerHeight
        );
      }),
    );
    const question = prompt.locator(".story-question");
    const original = await question.textContent();
    await prompt.getByText("换个问题").tap();
    const changed = await question.textContent();
    assert.notEqual(changed, original);
    assert.ok(await firstPrint.evaluate((img) => img.isConnected));
    assert.ok(
      Math.abs((await write.evaluate((el) => el.getBoundingClientRect().top)) - buttonTop) < 1,
    );
    const photoId = (href) => new URL(href, origin).searchParams.get("photos");
    assert.equal(photoId(first), photoId(await write.getAttribute("href")));
    await prompt.getByText("换一张照片").tap();
    assert.notEqual(await question.textContent(), changed);
    assert.notEqual(photoId(await write.getAttribute("href")), photoId(first));
    const compactCover = await print.locator("img").boundingBox();
    await prompt.getByText("暂时跳过").tap();
    assert.equal(await prompt.count(), 0);
    assert.ok((await print.locator("img").boundingBox()).width > compactCover.width);
    const matchesUntold = (url) => untoldKeys.some((key) => url.pathname.endsWith(key));
    await page.route(matchesUntold, (route) => route.fulfill({ status: 404, body: "" }));
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await prompt.count(), 0, "Missing photos should restore the entrance");
    assert.ok(await entrance.locator('a[href*="/workspace"]').isVisible());
    await page.unroute(matchesUntold);
    await page.reload({ waitUntil: "networkidle" });
    await prompt.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector(".story-print img")?.naturalWidth > 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    const chosenQuestion = await question.textContent();
    await write.tap();
    await page.locator(".memory-form").waitFor();
    await page.getByText(chosenQuestion, { exact: true }).waitFor();
    assert.equal(await page.locator(".memory-form textarea").inputValue(), "");
    const selected = new URL(page.url()).searchParams.get("photos");
    assert.ok(["untold-1", "untold-2"].includes(selected));
    assert.equal(new URL(page.url()).searchParams.get("museumId"), museumId);
    assert.equal(await page.locator(".editor-photo").count(), 1);
    await page.locator(".memory-form input[name=title]").fill("雨天");
    await page.locator(".memory-form textarea").fill("雨停了。");
    const eventDate = "2000" + museumToday().slice(4);
    await page.locator(".memory-options summary").tap();
    await page.locator(".memory-form input[name=eventDate]").fill(eventDate);
    await page.locator(".memory-form button[type=submit]").tap();
    await page.waitForURL(/\/memories\/(?!new)/, { timeout: 8000 });
    await page.locator(".memory-saved-notice").waitFor({ timeout: 5000 });
    assert.match(await page.locator(".memory-saved-notice").innerText(), /1 张照片/);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator(".memory-saved-notice").isVisible(), false);
    assert.equal(await page.locator(".memory-event-date time").innerText(), eventDate);
    const createdUrl = page.url();
    const composer = page.locator(".later-note-composer");
    const noteInput = composer.locator("textarea");
    const saveNote = composer.getByRole("button", { name: "保存注记" });
    await page.getByRole("link", { name: /写下今天的感受/ }).tap();
    await page.waitForURL(createdUrl + "#new-note");
    assert.ok(await noteInput.evaluate((field) => field === document.activeElement));
    assert.ok(await saveNote.isDisabled());
    await noteInput.fill("  ");
    assert.ok(await saveNote.isDisabled());
    await noteInput.fill("还记得那把蓝伞。");
    await page.route("**/api/memories/*", (route) => route.fulfill({ status: 503, json: {} }), {
      times: 1,
    });
    await saveNote.tap();
    await composer.getByRole("alert").waitFor();
    assert.equal(await noteInput.inputValue(), "还记得那把蓝伞。");
    await page.reload({ waitUntil: "load" });
    await composer.getByText(/已恢复此标签页/).waitFor();
    assert.equal(await noteInput.inputValue(), "还记得那把蓝伞。");
    assert.equal(await page.locator(".later-notes-list .later-note").count(), 0);
    await saveNote.tap();
    await composer.getByRole("status").waitFor();
    await page.locator(".later-notes-list").getByText("还记得那把蓝伞。").waitFor();
    assert.equal(await noteInput.inputValue(), "");
    assert.equal(await page.locator(".later-notes-list .later-note").count(), 1);
    assert.equal(await page.locator(".story-hall > p").innerText(), "雨停了。");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.goto(home, { waitUntil: "networkidle" });
    await entrance.locator('a[href="#anniversaries"]').tap();
    await page.waitForURL(/#anniversaries$/);
    assert.equal(await page.locator(".anniversaries time").getAttribute("datetime"), eventDate);
    assert.equal(await page.locator(".anniversaries h3").innerText(), "雨天");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    assert.equal(await prompt.getByText("换一张照片").count(), 0);
    assert.ok(!(await write.getAttribute("href")).includes(selected));
    await page.locator(".anniversaries a").tap();
    await page.waitForURL(createdUrl);
    db.prepare(
      "UPDATE memories SET event_date='1996-02-29' WHERE museum_id=? AND id LIKE 'bench-%' AND CAST(substr(id,7) AS INTEGER)<25",
    ).run(museumId);
    await page.goto(home + "#collection", { waitUntil: "networkidle" });
    const years = page.getByRole("navigation", { name: "按发生年份浏览" });
    const cards = page.locator("#collection .memory-card");
    await years.getByText("1996").tap();
    await page.waitForURL(/year=1996#collection$/);
    assert.equal(await cards.count(), 24);
    assert.equal(await cards.first().locator("time").getAttribute("datetime"), "1996-02-29");
    await page.getByRole("link", { name: "下一页", exact: true }).tap();
    await page.waitForURL(/year=1996&page=2#collection$/);
    assert.equal(await cards.count(), 1);
    assert.equal(await years.locator("[aria-current]").innerText(), "1996");
    const lastId = await cards.getAttribute("id");
    const lastTitle = await cards.locator("h3").innerText();
    const pager = page.getByRole("navigation", { name: "连续翻阅记忆" });
    await cards.tap();
    await pager.waitFor();
    assert.equal(new URL(page.url()).searchParams.get("year"), "1996");
    assert.equal(await pager.locator('[rel="next"]').count(), 0);
    assert.match(await pager.innerText(), /25 \/ 25/);
    await noteInput.fill("这一年还去过海边");
    await pager.locator('[rel="prev"]').tap();
    await pager.getByText(/24 \/ 25/).waitFor();
    assert.equal(await noteInput.inputValue(), "");
    assert.equal(new URL(page.url()).searchParams.get("museumId"), museumId);
    assert.ok((await pager.locator('[rel="next"]').innerText()).includes(lastTitle));
    await pager.locator('[rel="next"]').tap();
    await pager.getByText(/25 \/ 25/).waitFor();
    assert.equal(await noteInput.inputValue(), "这一年还去过海边");
    await noteInput.fill("");
    await page.reload({ waitUntil: "load" });
    assert.equal(await noteInput.inputValue(), "");
    await pager.locator(".pager-return").tap();
    await page.waitForURL(home + "&year=1996&page=2#" + lastId);
    assert.equal(await cards.locator("h3").innerText(), lastTitle);
    await page.waitForFunction(
      () => {
        // Client navigation updates the URL via pushState, which does not set :target.
        const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (!target?.matches(".memory-card")) return false;
        const top = target.getBoundingClientRect().top;
        return (
          top >= document.querySelector(".site-header").getBoundingClientRect().bottom &&
          top < innerHeight
        );
      },
      undefined,
      { timeout: 4000 },
    );
    await years.getByText("2000").tap();
    await page.waitForURL(/year=2000#collection$/);
    assert.equal(new URL(page.url()).searchParams.get("museumId"), museumId);
    assert.equal(await cards.locator("h3").innerText(), "雨天");
    assert.equal(await cards.locator("time").getAttribute("datetime"), eventDate);
    await cards.tap();
    await pager.getByText(/1 \/ 1/).waitFor();
    assert.equal(await noteInput.inputValue(), "");
    assert.equal(await pager.locator("[rel]").count(), 0);
    await pager.locator(".pager-return").tap();
    await years.waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await years.getByText("全部").tap();
    await page.waitForURL(home + "#collection");
    assert.equal(await cards.count(), 24);
    assert.equal(await cards.locator("time").count(), 0);
    await years.getByText("1996").tap();
    await page.waitForURL(/year=1996#collection$/);
    await page.getByRole("link", { name: "下一页", exact: true }).tap();
    await page.waitForURL(/year=1996&page=2#collection$/);
    await page.getByRole("link", { name: "上一页", exact: true }).tap();
    await page.waitForURL(/year=1996#collection$/);
    assert.equal(await cards.count(), 24);
    await page.waitForFunction(
      () => {
        const top = document.querySelector("#collection").getBoundingClientRect().top;
        return (
          top >= document.querySelector(".site-header").getBoundingClientRect().bottom &&
          top < innerHeight
        );
      },
      undefined,
      { timeout: 4000 },
    );
    await page.goto(origin + url + "?year=1996", { waitUntil: "networkidle" });
    assert.equal(await years.count(), 0);
    assert.ok(!(await page.content()).includes("1996-02-29"));
    console.log("PASS member gallery year switching, pagination, reset and visitor isolation");
    console.log(
      "PASS mobile story photo, switch, skip, member-only scope and exclusion after save",
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    db.prepare("DELETE FROM memories WHERE museum_id=? AND id LIKE 'bench-%'").run(museumId);
  }
}
