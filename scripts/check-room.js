import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { contrast, rgb } from "./design.js";
import { workspace } from "./fixtures/workspace.js";

async function shelfPage(t, viewport, args, ready, count = 1) {
  const browser = await chromium.launch({ args });
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
  // Runs before the workspace is removed, as spines may still be loading from it
  t.after(async () => {
    // This throws if the page crashed. Carry on, or the browser stays open and the run never ends.
    await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
    await browser.close();
  });
  const cwd = workspace(t);
  execFileSync(process.execPath, [resolve("scripts/build.js")], { cwd });
  const dist = cwd + "/dist";
  const books = JSON.parse(readFileSync(dist + "/data/books.json")).books.slice(0, count);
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

test("phone controls stay put and rapid light switches honor the last tap", async t => {
  const { page } = await shelfPage(t, { width: 390, height: 844 }, ["--disable-webgl"]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("https://shelf.test/index.html");
  await page.locator(".book-slot").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const controls = page.locator("#import-books, #search-books, #lighting");
  const positions = () =>
    controls.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().toJSON()));
  const initial = await positions();
  const light = page.locator("#lighting");
  await light.click();
  await page.waitForSelector("body:not(.night)");
  assert.deepEqual(await positions(), initial);
  await light.evaluate(button => {
    if (!(button instanceof HTMLButtonElement)) throw new Error("Missing lighting button");
    for (let i = 0; i < 5; i++) button.click();
  });
  await page.waitForSelector("html:not(.switching-light) body.night", { timeout: 3000 });
  assert.equal(await light.textContent(), "Night");
  assert.equal(await page.evaluate(() => localStorage.getItem("bookshelf-light")), "night");
  assert.deepEqual(await positions(), initial);
});

test("year shelves sort newest first and combine year, format and status filters", async t => {
  const { page, book } = await shelfPage(t, { width: 1100, height: 800 }, ["--disable-webgl"]);
  const books = [
    { status: "Read", type: "Books", yearCompleted: "2021" },
    { status: "Read", type: "Manga", rating: 4.75 },
    { status: "Read", type: "Books", yearCompleted: "2024" },
    { status: "Reading", type: "Manga", rating: 4 },
    { status: "Reading", type: "Books" },
  ].map((fields, i) => ({ ...book, yearCompleted: undefined, ...fields, id: String(i + 1) }));
  await page.route("**/data/books.json", route => route.fulfill({ json: { books } }));
  await page.goto("https://shelf.test/index.html");
  const labels = page.locator(".shelf-label");
  await labels.first().waitFor();
  assert.deepEqual(await labels.allTextContents(), ["2024", "2021", "Reading", "Read, no date"]);

  await page.locator("#year-filter").selectOption("No completion date");
  const count = page.locator("#book-count");
  assert.equal(await count.textContent(), "Showing 3 books");
  await page.locator("#type-filter").selectOption("Manga");
  assert.equal(await count.textContent(), "Showing 2 books");
  const ratings = page.locator("#rating-filter");
  await ratings.locator("summary").click();
  assert.equal(await ratings.getByText("4¾ stars").locator("span").textContent(), "1");
  await ratings.getByText("4 stars", { exact: false }).click();
  assert.equal(await count.textContent(), "Showing 1 book");
  assert.deepEqual(await labels.allTextContents(), ["Reading"]);
  await page.locator("#status-filters button").filter({ hasText: "Reading" }).click();
  assert.equal(await count.textContent(), "Showing 1 book");
  assert.deepEqual(await labels.allTextContents(), ["Reading"]);
  await page.locator("#reset-btn").click();
  assert.equal(await count.textContent(), "");
  assert.equal(await ratings.locator("summary").textContent(), "All ratings");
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
    const shelf = page.locator('[data-shelf="fantasy"]');
    assert.equal(await shelf.getAttribute("aria-expanded"), "true");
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
  const opened = performance.now();
  await page.goto("https://shelf.test/index.html");
  const slots = page.locator(".book-slot");
  await slots.first().waitFor();
  assert.equal(await slots.count(), books.length);
  const hidden = await slots.evaluateAll(nodes =>
    nodes
      .filter(node => {
        return (
          !node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
          !node.clientWidth ||
          !node.clientHeight ||
          (!node.querySelector("img[src]") && !node.textContent.trim())
        );
      })
      .map(node => node.getAttribute("aria-label")),
  );
  assert.deepEqual(hidden, [], "Every book needs a visible spine or cover");
  const focused = locator => locator.evaluate(el => el === document.activeElement);
  await slots.first().focus();
  await page.keyboard.press("ArrowRight");
  assert.ok(await focused(slots.nth(1)));
  const name = await slots.nth(1).getAttribute("aria-label");
  assert.ok(books.some(book => name === book.title + " by " + book.author));
  await page.keyboard.press("Enter");
  assert.ok(await focused(page.locator("#modal-close")));
  const elapsed = performance.now() - opened;
  t.diagnostic(`Selected a book in ${Math.round(elapsed)} ms`);
  assert.ok(elapsed < 3000, "Opening a shelf and selecting a book took three seconds or more");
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
  const shelf = page.locator(".closed-shelf").first();
  const id = await shelf.getAttribute("data-shelf");
  const label = page.locator(`[data-shelf="${id}"]`);
  await shelf.press("Enter");
  assert.equal(await label.getAttribute("aria-expanded"), "true");
  assert.ok(await focused(label));
  await page.keyboard.press("Escape");
  assert.equal(await label.getAttribute("aria-expanded"), "false");
  assert.ok(await focused(label));
});

test("without WebGL, spines load near the screen and a failed one leaves its plain color", async t => {
  const { page, book } = await shelfPage(t, { width: 390, height: 844 }, ["--disable-webgl"]);
  const books = Array.from({ length: 400 }, (_, i) => ({
    ...book,
    id: String(i),
    title: `Book ${i}`,
    spineImage: `${book.spineImage}?${i}`,
    coverImage: `${book.coverImage}?${i}`,
  }));
  const requested = new Set();
  await page.route("**/data/books.json", route => route.fulfill({ json: { books } }));
  await page.route("**/*.jpg?*", route => {
    const id = new URL(route.request().url()).search.slice(1);
    requested.add(id);
    return id === "0" ? route.abort() : route.fallback();
  });
  await page.goto("https://shelf.test/index.html");
  const slot = i => page.getByRole("button", { name: `Book ${i} by`, exact: false });
  const loaded = i =>
    slot(i)
      .locator("img")
      .evaluate(async img => {
        if (!(img instanceof HTMLImageElement)) throw new Error("Missing spine");
        await img.decode();
        return img.naturalWidth > 0;
      });
  await slot(1).waitFor();
  assert.ok(await loaded(1));
  await page.waitForLoadState("networkidle");
  assert.ok(requested.size < 200, `${requested.size} of 400 spines requested before scrolling`);
  assert.ok(!requested.has("399"), "The last spine was requested before scrolling");

  await slot(0).locator("img").waitFor({ state: "detached" });
  const color = await slot(0).evaluate(node => getComputedStyle(node).backgroundColor);
  assert.deepEqual(color.match(/\d+/g)?.map(Number), rgb(book.spineColor));

  await slot(399).scrollIntoViewIfNeeded();
  assert.ok(await loaded(399));
  assert.ok(requested.has("399"));
});

test("hidden covers wait for the spines, unless a book is opened or a spine is stuck", async t => {
  const { page, book } = await shelfPage(t, { width: 300, height: 600 }, [
    "--enable-unsafe-swiftshader",
  ]);
  const books = Array.from({ length: 6 }, (_, i) => ({
    ...book,
    id: String(i),
    title: `Book ${i}`,
    spineImage: `${book.spineImage}?${i}`,
    coverImage: `${book.coverImage}?${i}`,
  }));
  const arrival = Promise.withResolvers();
  await page.route("**/data/books.json", route => route.fulfill({ json: { books } }));
  await page.route("**/spine-*.jpg?*", async route => {
    const id = new URL(route.request().url()).search.slice(1);
    if (id === "0") return; // Never answered
    await arrival.promise;
    return id === "1" ? route.abort() : route.fallback();
  });
  const covers = [];
  let spines = 0; // Loaded or failed
  page.on("console", message => {
    const [, kind, id] = /^(cover|spine) (\d+)$/.exec(message.text()) ?? [];
    if (kind === "cover") covers.push(Number(id));
    if (kind === "spine") spines++;
  });
  await page.addInitScript(() => {
    // The browser holds back requests of its own, so note when the page asks for a cover.
    const image = HTMLImageElement.prototype;
    const src = Object.getOwnPropertyDescriptor(image, "src");
    Object.defineProperty(image, "src", {
      ...src,
      set(value) {
        const [, kind, id] = /(cover|spine)-.*\?(\d+)$/.exec(value) ?? [];
        const note = () => console.log(`${kind} ${id}`);
        if (kind === "cover") note();
        if (kind === "spine")
          for (const done of ["load", "error"]) this.addEventListener(done, note, { once: true });
        src.set.call(this, value);
      },
    });
  });
  const until = async (done, what) => {
    const end = performance.now() + 5000;
    while (!done()) {
      assert.ok(performance.now() < end, what);
      await new Promise(next => setTimeout(next, 20));
    }
  };
  await page.clock.install();
  await page.goto("https://shelf.test/index.html");
  const slot = page.getByRole("button", { name: "Book 2 by", exact: false });
  await slot.waitFor();
  await page.clock.runFor(1000);
  assert.deepEqual(covers, []);

  await slot.hover();
  await until(() => covers.includes(2), "An opened book must load its cover at once");
  arrival.resolve();
  await until(() => spines === 5, "Spines did not settle");
  await page.clock.runFor(1000);
  assert.ok(covers.length <= 3, "Only the opened book and its neighbours may pass the last spine");

  await page.clock.runFor(10000);
  await until(() => covers.length === 6, "A stuck spine must not hold up the covers for ever");
});

for (const width of [390, 800]) {
  test(`a genre shelf opens in place and closes again at ${width}px`, async t => {
    const { page, book } = await shelfPage(t, { width, height: 600 }, ["--disable-webgl"]);
    const books = ["classics", "fantasy", "mystery", "history"].flatMap(shelf =>
      Array.from({ length: 30 }, (_, i) => ({ ...book, id: shelf + i, shelf })),
    );
    await page.route("**/data/books.json", route => route.fulfill({ json: { books } }));
    await page.goto("https://shelf.test/index.html#themed");
    const closed = page.locator(".closed-shelf");
    await closed.first().waitFor();
    const fantasy = page.locator('[data-shelf="fantasy"]');
    assert.equal(await closed.count(), 4);
    assert.equal(await page.locator("button.book-slot").count(), 0);
    assert.equal(await fantasy.getAttribute("aria-label"), "Fantasy, 30 books");

    // Press the books, not the name
    await fantasy.click({ position: { x: 20, y: 20 } });
    assert.equal(await page.locator("button.book-slot").count(), 30);
    assert.equal(await closed.count(), 3);
    assert.equal(await fantasy.getAttribute("aria-expanded"), "true");
    assert.equal(new URL(page.url()).hash, "#themed/fantasy");

    // Opening another closes this one
    const history = page.locator('[data-shelf="history"]');
    await history.click();
    assert.equal(await closed.count(), 3);
    assert.equal(await history.getAttribute("aria-expanded"), "true");
    await history.click(); // Its name closes it
    assert.equal(await closed.count(), 4);
    assert.equal(new URL(page.url()).hash, "#themed");
  });
}

test("opening and closing a genre shelf keeps the small books on the other shelves", async t => {
  // Two rows of closed shelves, which an opened shelf pushes off this short screen
  const { page, book } = await shelfPage(t, { width: 800, height: 300 }, [
    "--enable-unsafe-swiftshader",
  ]);
  const books = ["classics", "fantasy", "mystery", "history"].flatMap(shelf =>
    Array.from({ length: 5 }, (_, i) => ({
      ...book,
      id: shelf + i,
      shelf,
      spineImage: `${book.spineImage}?${shelf}`,
    })),
  );
  await page.route("**/data/books.json", route => route.fulfill({ json: { books } }));
  await page.addInitScript(() => {
    // Every newly built book asks for its spine
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...src,
      set(value) {
        const shelf = new URL(value, location.href).search.slice(1);
        if (shelf) performance.mark(shelf);
        src.set.call(this, value);
      },
    });
  });
  await page.goto("https://shelf.test/index.html#themed");
  await page.locator(".has-room .closed-shelf").first().waitFor();
  const built = () =>
    page.evaluate(() => {
      const shelves = performance.getEntriesByType("mark").map(mark => mark.name);
      performance.clearMarks();
      return shelves;
    });
  await page.waitForFunction(() => performance.getEntriesByType("mark").length === 20);
  await built();
  const shelf = page.locator('[data-shelf="classics"]');
  const classics = Array(5).fill("classics");
  await shelf.press("Enter");
  assert.deepEqual(await built(), classics); // Opened: only these get bigger
  await shelf.press("Enter");
  assert.deepEqual(await built(), classics); // Closed: only these get smaller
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

test("a lost script reloads the page with growing waits, and never once the shelf has started", async t => {
  const { page } = await shelfPage(t, { width: 390, height: 844 }, ["--disable-webgl"]);
  let missing = true;
  let visits = 0;
  await page.route("**/three.core.js*", route => (missing ? route.abort() : route.fallback()));
  await page.route("**/index.html", route => {
    if (route.request().isNavigationRequest()) visits++;
    return route.fallback();
  });
  const failed = () => page.getByText("Could not load the books.").waitFor();
  const reload = async wait => {
    const loaded = page.waitForEvent("load");
    await page.clock.runFor(wait);
    await loaded;
    await failed();
  };
  await page.clock.install();
  await page.goto("https://shelf.test/index.html#themed");
  await failed();
  await reload(5000);
  await page.clock.runFor(9000);
  assert.equal(visits, 2, "The second wait must be longer");
  await reload(1000);
  assert.equal(visits, 3);

  // A very long wait would overflow the browser's timer and reload without end.
  await page.evaluate(() => history.replaceState({ reloads: 40 }, ""));
  await page.reload();
  await failed();
  await page.clock.runFor(60000);
  assert.equal(visits, 4);

  missing = false;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.locator(".closed-shelf").first().waitFor();
  assert.equal(new URL(page.url()).hash, "#themed");
  assert.equal(await page.evaluate(() => history.state), null);
  assert.equal(visits, 5);

  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.clock.runFor(60000);
  assert.equal(visits, 5, "A running shelf must not reload");
});

test("local browser import parses Goodreads and Notion CSVs, updates search, and restores the shelf", async t => {
  const { page, book } = await shelfPage(t, { width: 1000, height: 800 }, ["--disable-webgl"]);
  await page.goto("https://shelf.test/index.html");
  await page.locator(".book-slot").waitFor();

  const external = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.hostname !== "shelf.test")
      external.push(url.hostname);
  });
  // Goodreads Excel export with Windows-1252 punctuation, semicolon delimiter and bare ISBN formula
  await page.locator("#import-books").click();
  await page.locator("#import-dialog").waitFor();
  await page.keyboard.press("/");
  assert.equal(await page.locator("dialog[open]").count(), 1);
  const selected = performance.now();
  await page.locator("#import-file").setInputFiles({
    name: "goodreads.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'Title;Author;ISBN;Date Read;Exclusive Shelf\r\nCafé, noir;O\x92Neil;="012345678X";2025/02/10;read\r\n',
      "latin1",
    ),
  });
  await page.locator("#import-submit").click();
  await page.locator("#import-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".book-slot").count(), 1);
  assert.equal(
    await page.locator(".book-slot").first().getAttribute("aria-label"),
    "Café, noir by O’Neil",
  );
  assert.deepEqual(await page.locator(".shelf-label").allTextContents(), ["2025"]);

  await page.locator(".book-slot").first().press("Enter");
  await page.locator("#modal-close").waitFor();
  const elapsed = performance.now() - selected;
  t.diagnostic(`Imported and opened a book in ${Math.round(elapsed)} ms`);
  assert.ok(elapsed < 60000, "First import took a minute or more");
  await page.keyboard.press("Escape");

  // Search reflects the newly imported shelf
  await page.keyboard.press("/");
  assert.equal(await page.locator(".search-title").textContent(), "Café, noir");
  await page.keyboard.press("Escape");

  // Notion export replaces the shelf and resets active filters
  await page.locator("#year-filter").selectOption("2025");
  await page.locator("#import-books").click();
  await page.locator('input[name="source"][value="notion"]').check();
  await page.locator("#import-file").setInputFiles({
    name: "notion.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Name,Author,Status,Finished,Rating\nWinter Atlas,Mira Vale,Done,2024,⭐️⭐️⭐️½\nSalt,Jo Reed,Reading,,\n",
      "utf8",
    ),
  });
  await page.locator("#import-submit").click();
  await page.locator("#import-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".book-slot").count(), 2);
  assert.deepEqual(await page.locator(".shelf-label").allTextContents(), ["2024", "Reading"]);

  await page.locator("#rating-filter summary").click();
  await page.locator("#rating-filter").getByText("3½ stars").click();
  assert.equal(await page.locator("#book-count").textContent(), "Showing 1 book");
  await page.locator("#reset-btn").click();

  // StoryGraph export
  await page.locator("#import-books").click();
  await page.locator('input[name="source"][value="storygraph"]').check();
  await page.locator("#import-file").setInputFiles("examples/storygraph.csv");
  await page.locator("#import-submit").click();
  await page.locator("#import-dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await page.locator(".shelf-label").allTextContents(), [
    "2025",
    "2024",
    "Reading",
  ]);

  // Invalid CSV reports line error without disclosing private notes or replacing the shelf
  await page.locator("#import-books").click();
  await page.locator('input[name="source"][value="goodreads"]').check();
  await page.locator("#import-file").setInputFiles({
    name: "broken.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Title,Exclusive Shelf,Private Notes\nAtlas,read,secret-marker,extra\n"),
  });
  await page.locator("#import-submit").click();
  await page.locator("#import-error").waitFor();
  const errorText = await page.locator("#import-error").textContent();
  assert.match(errorText ?? "", /line 2/);
  assert.doesNotMatch(errorText ?? "", /secret-marker/);
  assert.equal(await page.locator(".book-slot").count(), 3);

  assert.deepEqual(external, [], "Local imports must stay on this device");

  // Restoring brings back the original built shelf and its search entries
  await page.locator("#import-restore").click();
  assert.equal(await page.locator(".book-slot").count(), 1);
  assert.equal(
    await page.locator(".book-slot").first().getAttribute("aria-label"),
    `${book.title}${book.author ? ` by ${book.author}` : ""}`,
  );
  await page.keyboard.press("/");
  assert.equal(await page.locator(".search-title").textContent(), book.title);
  await page.keyboard.press("Escape");
});
