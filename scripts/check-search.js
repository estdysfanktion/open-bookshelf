import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const total = 2000;
const code = readFileSync("src/search.js", "utf8").replaceAll("export ", "");

/** Search on its own page with made-up books. Every tenth title wraps. */
async function searchPage(t, width = 1100, script = "") {
  // Headless Chromium hides scrollbars, which one test drags.
  const browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.setContent('<!doctype html><button id="search-books">Search</button>');
  await page.addStyleTag({ path: "src/styles.css" });
  // Hand the books over backwards, so the order on screen comes from search.
  await page.addScriptTag({
    content: `${script}${code}
      const opened = [];
      const books = Array.from({ length: ${total} }, (_, i) => ({
        title: "Book " + (i + 1) + (i % 10 ? "" : " with a long title that needs more room".repeat(4)),
        author: i % 2 ? "García" : "Okafor",
      }));
      const search = setupSearch(books.reverse(), book => opened.push(book.title));`,
  });
  await page.locator("#search-books").click();
  return page;
}

/** What is on screen: the first and last row, and any gap left below the rows. */
const view = page =>
  page.locator("#matches").evaluate(async list => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    const box = list.getBoundingClientRect();
    const rows = [...list.querySelectorAll('[role="option"]')].filter(row => {
      const { top, bottom } = row.getBoundingClientRect();
      return bottom > box.top + 1 && top < box.bottom - 1;
    });
    const number = row => Number(row?.querySelector("span").textContent.split(" ")[1]);
    return {
      first: number(rows[0]),
      last: number(rows.at(-1)),
      gap: Math.max(0, Math.round(box.bottom - (rows.at(-1)?.getBoundingClientRect().bottom ?? 0))),
      top: Math.round(list.scrollTop),
    };
  });

/** The row announced as active, which must exist and be the highlighted one. */
const active = page =>
  page.evaluate(() => {
    const id = document
      .querySelector(".library-search input")
      .getAttribute("aria-activedescendant");
    const row = document.getElementById(id);
    if (row?.getAttribute("aria-selected") !== "true") throw new Error("No active row");
    return row.querySelector("span").textContent;
  });

test("scrolling reaches every result, on desktop and phone widths", async t => {
  const page = await searchPage(t);
  const list = page.locator("#matches");
  const scroll = top =>
    list.evaluate((list, top) => {
      list.scrollTop = top ?? list.scrollHeight;
    }, top);

  await scroll(30000);
  const middle = await view(page);
  assert.equal(middle.top, 30000, "the view stays where the reader put it");
  assert.equal(middle.gap, 0);
  // A narrow window wraps more titles, and widening it again shortens the list.
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal((await view(page)).gap, 0);
  await page.setViewportSize({ width: 1100, height: 800 });
  assert.equal((await view(page)).gap, 0);

  await scroll();
  assert.deepEqual(
    { ...(await view(page)), top: 0, first: 0 },
    { first: 0, last: total, gap: 0, top: 0 },
  );
  await page.locator('[role="option"]').last().click();
  assert.equal(await active(page), `Book ${total}`);
  await page.locator('[role="option"]').last().click();
  assert.deepEqual(await page.evaluate("opened"), [`Book ${total}`]);

  await page.locator("#search-books").click();
  assert.equal((await view(page)).first, 1, "search reopens at the top");
});

test("dragging the scrollbar down reaches the last result", async t => {
  const page = await searchPage(t);
  const box = await page.locator("#matches").boundingBox();
  const x = box.x + box.width - 6;
  await page.mouse.move(x, box.y + 24);
  await page.mouse.down();
  // Many small moves, as wrapped titles make the list grow during the drag.
  for (let i = 1; i <= 24; i++) {
    await page.mouse.move(x, box.y + 24 + (i / 24) * (box.height + 16));
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  assert.equal((await view(page)).last, total);
});

test("the remaining results are built while idle, without moving the ones in view", async t => {
  const page = await searchPage(t);
  const rows = page.locator('[role="option"]');
  await page.locator("#matches").evaluate(list => {
    list.scrollTop = 500;
  });
  const before = await view(page);
  await page.waitForFunction(
    total => document.querySelectorAll('[role="option"]').length === total,
    total,
  );
  assert.deepEqual(await view(page), before);
  // A new search starts small again, and closing stops the work.
  const shown = await page.evaluate(() => {
    const input = /** @type {HTMLInputElement} */ (document.querySelector(".library-search input"));
    input.value = "book";
    input.dispatchEvent(new Event("input"));
    return document.querySelectorAll('[role="option"]').length;
  });
  assert.ok(shown < 200, `${shown} rows at once`);
  await page.keyboard.press("Escape");
  const closed = await rows.count();
  await page.waitForTimeout(300);
  assert.equal(await rows.count(), closed);
});

test("a jump to the end lands on the last result while the rest is being built", async t => {
  // Hold each batch back, so one can come between the jump and its scroll event.
  const page = await searchPage(
    t,
    1100,
    "window.requestIdleCallback = run => (window.batch = run);",
  );
  await page.locator("#matches").evaluate(list => {
    list.scrollTop = list.scrollHeight;
    /** @type {any} */ (window).batch();
  });
  const { last, gap } = await view(page);
  assert.deepEqual({ last, gap }, { last: total, gap: 0 });
});

test("arrow keys walk the whole list and Enter opens the active book", async t => {
  const page = await searchPage(t);
  const input = page.locator(".library-search input");
  await input.press("ArrowUp");
  assert.match(await active(page), /^Book 1 /);
  const walked = await input.evaluate((input, total) => {
    for (let i = 1; i <= total; i++) {
      const row = document.getElementById(input.getAttribute("aria-activedescendant"));
      if (!row?.textContent.startsWith(`Book ${i}`)) return i;
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    }
    return "all";
  }, total);
  assert.equal(walked, "all");
  assert.equal((await view(page)).last, total);
  await input.press("ArrowUp");
  await input.press("Enter");
  assert.deepEqual(await page.evaluate("opened"), [`Book ${total - 1}`]);
});

test("filtering a long list and replacing its books", async t => {
  const page = await searchPage(t, 390);
  const input = page.locator(".library-search input");
  const status = page.locator(".library-search [role=status]");
  const rows = page.locator('[role="option"]');
  await page.locator("#matches").evaluate(list => {
    list.scrollTop = 20000;
  });
  await view(page);
  await input.fill("GARCIA");
  assert.equal(await status.textContent(), "1000 of 2000");
  assert.equal(await active(page), "Book 2");
  const { first, top } = await view(page);
  assert.deepEqual({ first, top }, { first: 2, top: 0 });
  assert.ok(
    await rows.first().evaluate(row => row.getAnimations().length === 1),
    "visible rows still animate",
  );
  await input.fill("book 1999");
  assert.equal(await status.textContent(), "1 of 2000");
  await input.fill("zzz");
  assert.ok(await page.locator(".no-matches").isVisible());
  await input.fill("");
  assert.equal(await status.textContent(), "2000 of 2000");

  await page.evaluate('search.setBooks([{ title: "Émile" }, { title: "Amerika" }])');
  assert.deepEqual(await rows.locator("span").allTextContents(), ["Amerika", "Émile"]);
  assert.equal(await active(page), "Amerika");
});

test("only nearby rows are built, and each says where it is in the full list", async t => {
  const page = await searchPage(t);
  const rows = page.locator('[role="option"]');
  assert.ok((await rows.count()) < 200);
  assert.equal(await rows.nth(1).getAttribute("aria-posinset"), "2");
  assert.equal(await rows.nth(1).getAttribute("aria-setsize"), String(total));
  await page.locator(".library-search input").fill("garcia");
  assert.equal(await rows.nth(1).getAttribute("aria-setsize"), "1000");
});
