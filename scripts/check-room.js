import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { contrast, rgb } from "./design.js";
import { workspace } from "./fixtures/workspace.js";

async function shelfPage(t, viewport, args, ready, count = 1) {
  const cwd = workspace(t);
  execFileSync(process.execPath, [resolve("scripts/build.js")], { cwd });
  const dist = cwd + "/dist";
  const books = JSON.parse(readFileSync(dist + "/data/books.json")).books.slice(0, count);
  const browser = await chromium.launch({ args });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
  await page.route("**/*", async route => {
    const { pathname, hostname } = new URL(route.request().url());
    if (hostname !== "shelf.test") return route.abort();
    if (pathname === "/data/books.json") {
      await ready;
      return route.fulfill({ json: { books } });
    }
    return route.fulfill({ path: dist + pathname });
  });
  return { page, book: books[0], books };
}

test("changing the light on a shelf with the cat", async t => {
  const { page, book } = await shelfPage(t, { width: 400, height: 640 }, [
    "--enable-unsafe-swiftshader",
  ]);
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
  }, book.spineImage);
  await page.goto("https://shelf.test/index.html");
  await page
    .locator(".has-room")
    .getByRole("button", { name: book.title })
    .waitFor({ timeout: 10000 });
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

test("year shelves sort newest first and combine year, format and status filters", async t => {
  const { page, book } = await shelfPage(t, { width: 1100, height: 800 }, ["--disable-webgl"]);
  const books = [
    { status: "Read", type: "Books", yearCompleted: "2021" },
    { status: "Read", type: "Manga" },
    { status: "Read", type: "Books", yearCompleted: "2024" },
    { status: "Reading", type: "Manga" },
    { status: "Reading", type: "Books" },
  ].map((fields, i) => ({ ...book, yearCompleted: undefined, ...fields, id: String(i + 1) }));
  await page.route("**/data/books.json", route => route.fulfill({ json: { books } }));
  await page.goto("https://shelf.test/index.html");
  const labels = page.locator(".shelf-label");
  await labels.first().waitFor();
  assert.deepEqual(await labels.allTextContents(), ["2024", "2021", "Reading", "Read, no date"]);

  await page.locator("#year-filter").selectOption("No completion date");
  const count = page.locator("#book-count");
  assert.equal(await count.textContent(), "3 / 5 books");
  await page.locator("#type-filter").selectOption("Manga");
  assert.equal(await count.textContent(), "2 / 5 books");
  await page.locator("#status-filters button").filter({ hasText: "Reading" }).click();
  assert.equal(await count.textContent(), "1 / 5 books");
  assert.deepEqual(await labels.allTextContents(), ["Reading"]);
});

test("themed links and short-screen details", async t => {
  const ready = Promise.withResolvers();
  const { page, book } = await shelfPage(
    t,
    { width: 568, height: 320 },
    ["--disable-webgl"],
    ready.promise,
  );
  Object.assign(book, {
    shelf: "fantasy",
    type: "Books",
    title: "Winter Atlas ".repeat(18),
    author: "Longname".repeat(12),
    coverImage: null,
  });
  await page.goto("https://shelf.test/index.html", { waitUntil: "domcontentloaded" });
  const follow = hash =>
    page.evaluate(
      hash =>
        new Promise(resolve => {
          addEventListener("hashchange", () => resolve(), { once: true });
          location.hash = hash;
        }),
      hash,
    );
  await follow("#themed/fantasy");
  ready.resolve();
  await page.locator(".shelf-label").waitFor();
  await t.test("a link followed while books load opens the requested shelf", async () => {
    assert.equal(new URL(page.url()).hash, "#themed/fantasy");
    assert.equal(await page.locator("h2.shelf-label").textContent(), "Fantasy");
  });
  await t.test("filtering out the open shelf and resetting keeps the overview link", async () => {
    await page.locator("#type-filter").selectOption("Manga");
    assert.equal(new URL(page.url()).hash, "#themed");
    await page.locator("#reset-btn").click();
    assert.equal(await page.locator("button.shelf-label").textContent(), "Fantasy");
  });
  await t.test("an unknown shelf falls back to the overview link", async () => {
    await follow("#themed/unknown");
    assert.equal(new URL(page.url()).hash, "#themed");
    assert.equal(await page.locator("button.shelf-label").textContent(), "Fantasy");
  });
  await t.test("long book details fit horizontally and scroll to the final row", async () => {
    await page.keyboard.press("/");
    await page.keyboard.press("Enter");
    const card = page.getByRole("dialog");
    await card.waitFor();
    assert.ok((await page.locator("#modal-close").boundingBox()).y >= 0);
    assert.ok(await card.evaluate(el => el.scrollWidth === el.clientWidth));
    await card.evaluate(el => (el.scrollTop = el.scrollHeight));
    const last = await page.locator("#modal-meta dd").last().boundingBox();
    assert.ok(last.y >= 0 && last.y + last.height <= page.viewportSize().height);
  });
});

test("keyboard access to shelves, details and search", async t => {
  const { page, books } = await shelfPage(
    t,
    { width: 1000, height: 800 },
    ["--disable-webgl"],
    null,
    48,
  );
  for (const book of books)
    assert.ok(contrast(rgb(book.spineColor), rgb(book.textColor)) >= 4.5, book.title);
  await page.goto("https://shelf.test/index.html");
  const slots = page.locator(".book-slot");
  const focused = locator => locator.evaluate(el => el === document.activeElement);
  await slots.first().focus();
  await page.keyboard.press("ArrowRight");
  assert.ok(await focused(slots.nth(1)));
  const name = await slots.nth(1).getAttribute("aria-label");
  assert.ok(books.some(book => name === book.title + " by " + book.author));
  await page.keyboard.press("Enter");
  assert.ok(await focused(page.locator("#modal-close")));
  await page.keyboard.press("/");
  assert.equal(await page.locator("dialog[open]").count(), 1);
  await slots.first().evaluate(el => el.focus());
  assert.ok(await focused(page.locator("#modal-close")));
  await page.keyboard.press("Escape");
  assert.ok(await focused(slots.nth(1)));
  await page.keyboard.press("/");
  const cover = page.locator(".search-cover");
  assert.ok(
    (await cover.getAttribute("aria-label")).includes(
      await page.locator(".search-title").textContent(),
    ),
  );
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  assert.ok(await focused(slots.nth(1)));

  await page.locator('[data-view="themed"]').press("Enter");
  await page.locator("#theme-bar button").last().press("Space");
  assert.ok(await focused(page.locator('#theme-bar [aria-pressed="true"]')));
  assert.equal(await page.locator('button[aria-hidden="true"]').count(), 0);
  const theme = page.locator("button.shelf-label").first();
  await theme.press("Enter");
  assert.ok(await focused(page.locator("#theme-bar button")));
  await page.keyboard.press("Escape");
  assert.ok(await focused(theme));
});

test("reduced motion and readable filter text in both lighting modes", async t => {
  const { page } = await shelfPage(t, { width: 900, height: 600 }, ["--disable-webgl"]);
  await page.goto("https://shelf.test/index.html");
  await page.locator(".book-slot").waitFor();
  for (let i = 0; i < 2; i++) {
    const styles = await page
      .locator(".pill.active, .view-tab.active, select")
      .evaluateAll(controls =>
        controls.map(el => {
          const { color, backgroundColor, transitionDuration } = getComputedStyle(el);
          return { color, backgroundColor, transitionDuration };
        }),
      );
    const channels = color => color.match(/[\d.]+/g).map(Number);
    for (const style of styles) {
      assert.equal(style.transitionDuration, "0s");
      const [r, g, b, alpha = 1] = channels(style.backgroundColor);
      // The translucent sunrise controls have dark text. Black behind them gives the lowest contrast.
      const background = [r, g, b].map(value => value * alpha);
      assert.ok(contrast(channels(style.color), background) >= 4.5, JSON.stringify(style));
    }
    await page.locator("#lighting").click();
  }
});
