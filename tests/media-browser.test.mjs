import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { mediaSupabaseStub } from "./fixtures/media-supabase-stub.mjs";

const playwrightPath = process.env.MEDIA_TEST_PLAYWRIGHT_MODULE;

test("Media Center Chromium workflows against loopback fixtures", { skip: !playwrightPath, timeout: 120_000 }, async () => {
  const { chromium } = await import(pathToFileURL(resolve(playwrightPath)).href);
  const stubPort = 3150;
  const origin = "http://127.0.0.1:3151";
  const passcode = "media-qa-test-only";
  const stub = mediaSupabaseStub(stubPort);
  stub.server.listen(stubPort, "127.0.0.1");
  await once(stub.server, "listening");

  const options = {
    windowsHide: true,
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${stubPort}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "media-qa-anon",
      NEXT_PUBLIC_SITE_URL: origin,
      NEXT_PUBLIC_ADMIN_PASSCODE: "media-qa-legacy-test-only",
      SUPABASE_SERVICE_ROLE_KEY: "media-qa-service",
      MATTYC_ADMIN_PASSCODE: passcode,
      MATTYC_ADMIN_SESSION_SECRET: "media-qa-test-secret",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  };
  let serverLog = "";
  const next = (...args) => {
    const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", ...args], options);
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { serverLog = (serverLog + data).slice(-5000); });
    return child;
  };
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  let browser, child, photoDir;
  try {
    const [buildStatus] = await once(next("build"), "exit");
    assert.equal(buildStatus, 0, "Loopback build failed");
    child = next("start", "--hostname", "127.0.0.1", "--port", "3151");
    let ready = false;
    for (let n = 0; n < 80 && !ready && child.exitCode === null; n++) {
      try {
        ready = (await fetch(origin + "/api/admin/session", { signal: AbortSignal.timeout(1000) })).ok;
      } catch { /* allow the development server to start */ }
      if (!ready) await setTimeout(250);
    }
    assert.ok(ready, "Local app failed to start");
    browser = await chromium.launch({
      executablePath: process.env.MEDIA_TEST_BROWSER_PATH || (existsSync(chrome) ? chrome : undefined),
    });
    const admin = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    for (const context of [admin, guest]) {
      await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
        ? route.continue() : route.abort());
    }
    const page = await admin.newPage();
    const publicPage = await guest.newPage();
    page.setDefaultTimeout(8000);
    publicPage.setDefaultTimeout(8000);
    const status = async (path) => (await guest.request.get(origin + path, { maxRedirects: 0 })).status();
    async function see(locator) { await locator.waitFor({ state: "visible" }); }
    async function feedback(text) { await see(page.getByText(text, { exact: true })); }

    await publicPage.goto(origin + "/admin/media");
    await see(publicPage.getByLabel("Passcode"));
    assert.equal(await publicPage.getByRole("button", { name: "Create New Media" }).count(), 0);
    assert.equal(await status("/api/admin/media"), 401);
    for (const endpoint of ["/api/admin/media", "/api/admin/media/upload"]) {
      const result = await guest.request.post(origin + endpoint, { headers: { Origin: origin }, data: {} });
      assert.equal(result.status(), 401);
    }

    await page.goto(origin + "/admin/media", { waitUntil: "networkidle" });
    await page.getByLabel("Passcode").fill(passcode);
    await page.getByRole("button", { name: "Enter" }).click();
    const editor = page.locator(".media-admin-form");
    await see(editor);
    await editor.getByLabel("Title").pressSequentially("Studio Recital QA");
    assert.equal(await editor.getByLabel("Slug").inputValue(), "studio-recital-qa");
    await editor.getByLabel("Full description").fill("A unique nocturne from the studio.");
    const group = (legend) => editor.getByRole("group", { name: legend, exact: true });
    const cover = group("Cover Photo");
    const gallery = group("Photo Gallery");
    const photo = async (name, background) => ({
      name, mimeType: "image/png",
      buffer: await sharp({ create: { width: 180, height: 120, channels: 3, background } }).png().toBuffer(),
    });
    const first = await photo("cover.png", "#ab4c37");
    const replacement = await photo("replacement.png", "#248364");
    const files = [await photo("gallery-1.png", "#406092"), await photo("gallery-2.png", "#663569"), await photo("gallery-3.png", "#bb8833")];
    photoDir = await mkdtemp(join(tmpdir(), "mattyc-browser-drop-"));
    for (const file of [first, ...files]) await writeFile(join(photoDir, file.name), file.buffer);
    await writeFile(join(photoDir, "invalid.png"), "Not a photo");
    const cdp = await admin.newCDPSession(page);
    async function dropFiles(group, names) {
      const zone = group.locator(".media-photo-picker");
      await zone.scrollIntoViewIfNeeded();
      const bounds = await zone.boundingBox();
      const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
      // Drop real local files through Chromium's input pipeline and hit testing.
      const data = { items: [], files: names.map((name) => join(photoDir, name)), dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver"]) {
        await cdp.send("Input.dispatchDragEvent", { type, x, y, data });
      }
      await zone.and(page.locator('[data-drag-over="true"]')).waitFor();
      await cdp.send("Input.dispatchDragEvent", { type: "drop", x, y, data });
      assert.equal(await zone.getAttribute("data-drag-over"), "false");
    }
    await dropFiles(cover, [first.name]);
    await see(cover.locator("img[src^='blob:']"));
    await dropFiles(gallery, files.slice(0, 2).map((file) => file.name));
    await see(gallery.getByAltText("Preview of gallery-1.png"));
    await see(gallery.getByAltText("Preview of gallery-2.png"));
    await dropFiles(gallery, ["invalid.png"]);
    await see(gallery.locator(".media-upload-error p"));
    assert.equal(stub.objects.size, 0);

    const uploadRoute = "**/api/admin/media/upload";
    let resumeUpload;
    await page.route(uploadRoute, async (route) => {
      await new Promise((resolve) => { resumeUpload = resolve; });
      await route.continue();
    }, { times: 1 });
    await editor.getByRole("button", { name: "Save as Draft" }).click();
    await cover.locator("img[src^='blob:']").waitFor();
    await page.waitForFunction(() => document.querySelector(".media-admin-cover-preview")?.naturalWidth > 0);
    assert.ok(await editor.getByRole("button", { name: "Publish", exact: true }).isDisabled());
    await page.waitForFunction(() => Boolean(document.querySelector(".media-upload-uploading")));
    const id = [...stub.entries.keys()][0];
    assert.ok(id);
    while (!resumeUpload) await setTimeout(25);
    resumeUpload();
    await feedback("3 photos uploaded. Save the entry to keep your changes.");

    await dropFiles(gallery, [files[2].name]);
    await feedback("1 photo uploaded. Save the entry to keep your changes.");
    const cards = gallery.locator("[data-gallery-photo]");
    await cards.nth(0).getByLabel("Caption").fill("First rehearsal");
    await cards.nth(0).getByLabel("Alt text").fill("A blue rehearsal photo");
    await cards.nth(1).getByLabel("Caption").fill("Second rehearsal");
    await cards.nth(0).getByRole("button", { name: "Move photo 1 down" }).click();
    assert.equal(await cards.nth(0).getByLabel("Caption").inputValue(), "Second rehearsal");
    const handle = cards.nth(0).getByRole("button", { name: /^Drag photo/ });
    await handle.scrollIntoViewIfNeeded();
    const from = await handle.boundingBox(), to = await cards.nth(1).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y + 12, { steps: 8 });
    await page.mouse.up();
    assert.equal(await cards.nth(0).getByLabel("Caption").inputValue(), "First rehearsal");
    await cards.nth(2).getByRole("button", { name: "Remove" }).click();
    const chooser = page.waitForEvent("filechooser");
    await cover.locator(".media-photo-picker button").click({ position: { x: 8, y: 8 } });
    await (await chooser).setFiles(replacement);
    await feedback("1 photo uploaded. Save the entry to keep your changes.");
    await cover.getByLabel("Alt text").fill("A green cover photo");
    await editor.getByLabel("YouTube URL").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await editor.getByLabel("External URL").fill("https://example.com/concert");
    await editor.getByLabel("External label").fill("Concert programme");
    await editor.getByRole("button", { name: "Add link" }).click();
    await editor.getByPlaceholder("Label", { exact: true }).fill("Interview");
    await editor.getByPlaceholder("https://", { exact: true }).fill("https://example.com/interview");
    await editor.getByRole("button", { name: "Save Changes" }).click();
    await feedback("Media entry saved.");
    const saved = stub.entries.get(id);
    assert.equal(saved.gallery.length, 2);
    assert.deepEqual(saved.gallery.map((photo) => photo.caption), ["First rehearsal", "Second rehearsal"]);
    assert.equal(saved.gallery[0].alt_text, "A blue rehearsal photo");
    assert.equal(await status(saved.cover_image_url), 404);
    assert.equal(await status(saved.gallery[0].image_url), 404);
    const preview = await admin.newPage();
    await preview.goto(origin + "/admin/media/preview/" + id);
    await see(preview.getByRole("heading", { name: saved.title }));
    assert.equal((await admin.request.get(origin + saved.cover_image_url, { maxRedirects: 0 })).status(), 307);
    await publicPage.goto(origin + "/admin/media/preview/" + id);
    assert.match(publicPage.url(), /\/admin\/media$/);
    const bad = await admin.request.patch(origin + "/api/admin/media", {
      headers: { Origin: origin },
      data: { id, data: { ...saved, cover_storage_path: saved.cover_storage_path.replace(id, "11111111-1111-4111-8111-111111111111") } },
    });
    assert.equal(bad.status(), 400);
    assert.equal(stub.writeCount, 2);

    await editor.getByRole("button", { name: "Publish", exact: true }).click();
    await feedback("Media published.");
    assert.equal(await status(saved.cover_image_url), 307);
    assert.equal(await status(saved.gallery[0].image_url), 307);
    await publicPage.goto(origin + "/media");
    await see(publicPage.getByRole("heading", { name: saved.title }).first());
    await publicPage.getByRole("link", { name: "Competitions", exact: true }).click();
    await see(publicPage.locator(".media-center-empty"));
    await publicPage.getByRole("link", { name: "Performances", exact: true }).click();
    await see(publicPage.locator(".media-center-card"));
    await publicPage.getByRole("searchbox").fill("unique nocturne");
    await publicPage.getByRole("button", { name: "Search", exact: true }).click();
    await see(publicPage.locator(".media-center-card"));
    await publicPage.getByRole("searchbox").fill("definitely no match");
    await publicPage.getByRole("button", { name: "Search", exact: true }).click();
    await see(publicPage.locator(".media-center-empty"));
    await publicPage.route("https://i.ytimg.com/**/maxresdefault.jpg", (route) => route.fulfill({ status: 404 }));
    await publicPage.route("https://i.ytimg.com/**/hqdefault.jpg", (route) =>
      route.fulfill({ contentType: "image/png", body: first.buffer }));
    await publicPage.goto(origin + "/media/" + saved.slug);
    await see(publicPage.getByRole("heading", { name: saved.title }));
    await see(publicPage.getByRole("link", { name: "Interview" }));
    await see(publicPage.getByRole("link", { name: "Concert programme" }));
    await publicPage.locator(".media-detail-gallery button").first().click();
    const dialog = publicPage.getByRole("dialog");
    await see(dialog);
    await dialog.getByRole("button", { name: "Next photograph" }).click();
    await publicPage.keyboard.press("Tab");
    assert.equal(await dialog.getByRole("button", { name: "Close photograph" }).evaluate((button) => button === document.activeElement), true);
    await publicPage.keyboard.press("ArrowLeft");
    await see(dialog.getByAltText("A blue rehearsal photo"));
    await publicPage.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await publicPage.locator(".media-detail-gallery button").first().evaluate((button) => button === document.activeElement), true);
    await publicPage.locator(".media-video img[src$='/hqdefault.jpg']").waitFor();
    await publicPage.getByRole("button", { name: "Play " + saved.title }).click();
    assert.match(await publicPage.locator("iframe").getAttribute("src"), /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    assert.ok(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await preview.setViewportSize({ width: 1440, height: 1000 });

    const bytes = stub.objects.get(saved.cover_storage_path);
    stub.objects.delete(saved.cover_storage_path);
    await publicPage.reload();
    await see(publicPage.locator(".media-detail-cover").getByText("Photo unavailable"));
    stub.objects.set(saved.cover_storage_path, bytes);
    await editor.getByRole("button", { name: "Unpublish", exact: true }).click();
    await feedback("Media unpublished.");
    assert.equal(await status(saved.cover_image_url), 404);
    page.once("dialog", (box) => box.accept());
    await editor.getByRole("button", { name: "Archive", exact: true }).click();
    await feedback("Media archived.");
    assert.equal(await status(saved.cover_image_url), 404);
    assert.equal(await status(saved.gallery[0].image_url), 404);
    assert.equal((await admin.request.get(origin + saved.gallery[0].image_url, { maxRedirects: 0 })).status(), 307);
    await editor.getByRole("button", { name: "Restore as Draft" }).click();
    await feedback("Media restored as a draft.");
    assert.equal(stub.entries.get(id).is_archived, false);
    assert.equal(stub.entries.get(id).is_published, false);
  } catch (error) {
    console.error(serverLog);
    throw error;
  } finally {
    await browser?.close();
    if (photoDir) await rm(photoDir, { recursive: true, force: true });
    child?.kill();
    stub.server.closeAllConnections();
    stub.server.close();
  }
});
