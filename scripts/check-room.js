import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { workspace } from "./fixtures/workspace.js";

test("changing the light on a shelf with the cat", async t => {
  const cwd = workspace(t);
  execFileSync(process.execPath, [resolve("scripts/build.js")], { cwd });
  const dist = cwd + "/dist";
  const { books } = JSON.parse(readFileSync(dist + "/data/books.json"));
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 400, height: 640 }, reducedMotion: "reduce" });
  await page.route("**/*", route => {
    const { pathname, hostname } = new URL(route.request().url());
    if (hostname !== "shelf.test") return route.abort();
    if (pathname === "/data/books.json") return route.fulfill({ json: { books: books.slice(0, 1) } });
    return route.fulfill({ path: dist + pathname });
  });
  await page.addInitScript(spine => {
    // Count even cache hits, which need not make another network request.
    window.loads = 0;
    const image = HTMLImageElement.prototype;
    const src = Object.getOwnPropertyDescriptor(image, "src");
    Object.defineProperty(image, "src", {
      ...src,
      set(value) {
        if (new URL(value, location.href).pathname === "/" + spine) window.loads++;
        src.set.call(this, value);
      },
    });
    window.notes = [];
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, ...rest) {
      if (text === "1 book") window.notes.push({ x, align: this.textAlign });
      return draw.call(this, text, x, ...rest);
    };
  }, books[0].spineImage);
  await page.goto("https://shelf.test/index.html");
  const book = page.locator(".has-room").getByRole("button", { name: books[0].title });
  await book.waitFor({ timeout: 10000 });
  const loads = await page.evaluate(() => window.loads);
  assert.ok(loads > 0);
  const night = () => page.evaluate(() => document.body.classList.contains("night"));
  const before = await night();
  await page.locator("#lighting").evaluate(button => button.click());
  assert.notEqual(await night(), before);
  await t.test("the displayed spine is not reloaded", async () => {
    assert.equal(await page.evaluate(() => window.loads), loads);
  });
  await t.test("the count is drawn left of the tail", async () => {
    const note = await page.evaluate(() => window.notes.at(-1));
    assert.equal(note?.align, "left");
    assert.ok(note.x < 200);
  });
});
