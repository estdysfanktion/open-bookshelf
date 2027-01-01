import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fakeClock } from "./fixtures/clock.js";
import { workspace } from "./fixtures/workspace.js";
import { fetchCover, lookUp, pacer } from "./lookup.js";
import { lookUpManga } from "./manga.js";

/** An empty cache and a clock that only moves when the code waits. */
function emptyCache(t) {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd)); // First, so the folder can be removed after it
  process.chdir(workspace(t));
  mkdirSync("cache");
  return fakeClock(t);
}
const gaps = starts => starts.slice(1).map((start, i) => start - starts[i]);

test("a new command waits for the last request of the one before, but never long", async t => {
  const clock = emptyCache(t);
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
  for (const damaged of ["", "17", "not a time", "9".repeat(13), "0 ".repeat(9)]) {
    clock.now += 5000;
    writeFileSync("cache/asked-site.txt", damaged);
    assert.equal(await wait(), 1000);
  }
});

test("a new command also waits out the rest a busy site asked for, up to an hour", async t => {
  const clock = emptyCache(t);
  const busy = retryAfter =>
    new Response(null, { status: 429, headers: retryAfter ? { "retry-after": retryAfter } : {} });
  /** How long a new command waits after the one before got this answer and stopped. */
  const waitAfter = async response => {
    const stopped = pacer("site", 1000);
    await stopped.turn();
    stopped.hold(response, 30);
    clock.now += 500;
    const before = clock.now;
    await pacer("site", 1000).turn();
    return clock.now - before;
  };
  assert.equal(await waitAfter(busy("20")), 20_500);
  assert.equal(await waitAfter(busy()), 30_500);
  assert.equal(await waitAfter(busy("86400")), 3_600_000);
});

test("Open Library searches stay apart when they fail and nobody waits after the last", async t => {
  const clock = emptyCache(t);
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
  assert.deepEqual(gaps(starts), [1100, 3000, 1100, 1100]);
  assert.equal(clock.now, starts.at(-1));
});

test("Open Library gets the rest it asks for", async t => {
  const clock = emptyCache(t);
  const starts = [];
  t.mock.method(globalThis, "fetch", async () => {
    starts.push(clock.now);
    await sleep(150);
    return new Response(null, { status: 429, headers: { "retry-after": "5" } });
  });
  await lookUp(Array.from({ length: 120 }, (_, i) => ({ title: "Tale", isbn: String(i) })));
  assert.deepEqual(gaps(starts), [6150, 6150]);
});

/** Ask about the volumes of five manga while MangaDex is busy for a while. Returns when requests started. */
async function busyMangaDex(t, { busy, reply, retryAfter = undefined }) {
  const clock = emptyCache(t);
  const begin = clock.now;
  const names = ["月", "火", "水", "木", "空"];
  writeFileSync(
    "cache/manga.json",
    JSON.stringify(Object.fromEntries(names.map((name, i) => [name, { id: i + 1, romaji: name }]))),
  );
  const starts = [];
  /** No request may start between a busy answer and the end of the wait it asks for. */
  const holds = [];
  t.mock.method(globalThis, "fetch", async input => {
    const now = clock.now - begin;
    starts.push(now);
    await sleep(reply);
    if (now < busy) {
      holds.push([clock.now - begin, clock.now - begin + (retryAfter ?? 30) * 1000]);
      const headers = retryAfter === undefined ? undefined : { "retry-after": String(retryAfter) };
      return new Response(null, { status: 429, headers });
    }
    const { pathname, searchParams } = new URL(input);
    if (pathname === "/cover") return Response.json({ data: [] });
    const id = names.indexOf(searchParams.get("title")) + 1;
    return Response.json({ data: [{ id: `m${id}`, attributes: { links: { al: String(id) } } }] });
  });
  await lookUpManga(names.map(title => ({ title: `${title} 1`, author: "Aki" })));
  assert.ok(gaps(starts).every(gap => gap >= 250));
  for (const [from, until] of holds)
    assert.ok(
      !starts.some(start => start > from && start < until),
      `${starts} in ${from}-${until}`,
    );
  const known = JSON.parse(readFileSync("cache/manga.json", "utf8"));
  return { starts, found: names.filter(name => known[name].volumes).length };
}

// Five manga take ten requests. Every request refused while the site is busy comes on top.
test("requests already waiting their turn also rest when MangaDex is busy", async t => {
  const { starts, found } = await busyMangaDex(t, { busy: 5000, reply: 150, retryAfter: 5 });
  assert.equal(found, 5);
  assert.deepEqual(starts.slice(0, 3), [0, 6150, 6400]);
  assert.equal(starts.length, 11);
});

test("a second busy answer during the rest does not shorten it or use up attempts", async t => {
  const { starts, found } = await busyMangaDex(t, { busy: 5000, reply: 800, retryAfter: 5 });
  assert.equal(found, 5);
  // Three were on their way before the first answer. The last of those answers sets the wait.
  assert.deepEqual(starts.slice(0, 4), [0, 250, 500, 7300]);
  assert.equal(starts.length, 13);
});

test("MangaDex rests half a minute when it does not say how long", async t => {
  const { starts, found } = await busyMangaDex(t, { busy: 5000, reply: 150 });
  assert.equal(found, 5);
  assert.equal(starts[1], 31_150);
  assert.equal(starts.length, 11);
});

test("MangaDex also rests after the last attempt", async t => {
  const { starts, found } = await busyMangaDex(t, { busy: Infinity, reply: 150, retryAfter: 2 });
  assert.equal(found, 0);
  assert.equal(starts.length, 20);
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
