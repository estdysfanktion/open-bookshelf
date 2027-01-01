import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers/promises";
import { workspace } from "./fixtures/workspace.js";
import { fetchCover, lookUp, pacer } from "./lookup.js";
import { lookUpManga } from "./manga.js";

/** An empty cache and a clock that only moves when the code waits. */
function fakeClock(t) {
  const cwd = process.cwd();
  const clock = { now: 1_800_000_000_000 };
  t.after(() => process.chdir(cwd)); // First, so the folder can be removed after it
  process.chdir(workspace(t));
  mkdirSync("cache");
  const sleep = t.mock.method(timers, "setTimeout", async ms => {
    const end = clock.now + ms;
    await null;
    clock.now = Math.max(clock.now, end);
  });
  syncBuiltinESMExports();
  t.mock.method(Date, "now", () => clock.now);
  t.mock.method(performance, "now", () => clock.now);
  t.after(() => {
    sleep.mock.restore();
    syncBuiltinESMExports();
  });
  return clock;
}
const gaps = starts => starts.slice(1).map((start, i) => start - starts[i]);

test("a new command waits for the last request of the one before, but never long", async t => {
  const clock = fakeClock(t);
  /** How long the first request of a new command waits. */
  const wait = async () => {
    const before = clock.now;
    await pacer("site", 1000).turn();
    return clock.now - before;
  };
  assert.equal(await wait(), 0);
  clock.now += 400;
  assert.equal(await wait(), 600);
  clock.now += 5000;
  assert.equal(await wait(), 0);
  clock.now -= 86_400_000;
  assert.equal(await wait(), 1000);
  for (const damaged of ["", "17", "not a time", "9".repeat(13)]) {
    clock.now += 5000;
    writeFileSync("cache/asked-site.txt", damaged);
    assert.equal(await wait(), 1000);
  }
});

test("Open Library searches stay apart when they fail and nobody waits after the last", async t => {
  const clock = fakeClock(t);
  const starts = [];
  t.mock.method(globalThis, "fetch", async () => {
    starts.push(clock.now);
    if (starts.length === 1) throw Error("Offline");
    if (starts.length === 2) return new Response(null, { status: 429 });
    return Response.json({ docs: [] });
  });
  // Three searches by ISBN. Only the last one works, and its 20 books take two searches by title.
  await lookUp(
    Array.from({ length: 120 }, (_, i) => ({
      title: "Tale",
      author: "Jo Reed",
      isbn: String(9780000000000 + i),
    })),
  );
  assert.deepEqual(gaps(starts), [1100, 1100, 1100, 1100]);
  assert.equal(clock.now, starts.at(-1));
});

test("a busy manga site holds every request back, retries included", async t => {
  const clock = fakeClock(t);
  const names = ["月", "火", "水", "木"];
  writeFileSync(
    "cache/manga.json",
    JSON.stringify(Object.fromEntries(names.map((name, i) => [name, { id: i + 1, romaji: name }]))),
  );
  const starts = { "graphql.anilist.co": [], "api.mangadex.org": [] };
  t.mock.method(globalThis, "fetch", async input => {
    const { hostname } = new URL(input);
    starts[hostname].push(clock.now);
    const count = starts[hostname].length;
    if (hostname === "graphql.anilist.co") {
      if (count === 1) return new Response(null, { status: 429 });
      return Response.json({ data: { r0: { media: [] } } });
    }
    if (count === 1) return new Response(null, { status: 429, headers: { "retry-after": "5" } });
    return Response.json({ data: [] });
  });
  await lookUpManga([...names, "空"].map(title => ({ title: `${title} 1`, author: "Aki" })));
  // Without an answer on how long to wait, it is half a minute
  assert.deepEqual(gaps(starts["graphql.anilist.co"]), [31_000]);
  // One more request can already be on its way when the site says it is busy
  const volumes = starts["api.mangadex.org"];
  assert.equal(volumes.length, 5);
  assert.ok(gaps(volumes).every(gap => gap >= 250));
  assert.ok(volumes[2] - volumes[0] >= 6000);
});

test("cover downloads check both the original host and redirects", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url.hostname, options.redirect]);
    return Response.redirect("https://unrelated.invalid/cover.jpg");
  });
  await assert.rejects(fetchCover("https://s4.anilist.co.invalid/a.jpg"), /Unexpected cover/);
  await assert.rejects(fetchCover("https://covers.openlibrary.org/a.jpg"), /Unexpected cover/);
  assert.deepEqual(requests, [["covers.openlibrary.org", "manual"]]);
});

test("cover downloads resolve relative redirects and reject missing destinations", async t => {
  const paths = [];
  t.mock.method(globalThis, "fetch", async url => {
    paths.push(url.pathname);
    return new Response(null, {
      status: 302,
      headers: paths.length === 1 ? { location: "../new.jpg" } : {},
    });
  });
  await assert.rejects(
    fetchCover("https://covers.openlibrary.org/books/old.jpg"),
    /Missing cover address/,
  );
  assert.deepEqual(paths, ["/books/old.jpg", "/new.jpg"]);
});

test("cover redirect loops stop after five hops", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async url => {
    if (fetch.mock.callCount() > 6) throw Error("Redirect limit exceeded");
    return Response.redirect(url);
  });
  await assert.rejects(
    fetchCover("https://covers.openlibrary.org/a.jpg"),
    /Too many cover redirects/,
  );
  assert.equal(fetch.mock.callCount(), 6);
});
