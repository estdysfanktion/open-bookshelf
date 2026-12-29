import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers/promises";
import { workspace } from "./fixtures/workspace.js";
import { lookUpManga } from "./manga.js";

test("a failed volume lookup uses the series cover and retries without repeating AniList", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(workspace(t));

  // Skip the catalog rate limits while using local responses.
  const sleep = t.mock.method(timers, "setTimeout", async () => {});
  syncBuiltinESMExports();
  t.after(() => {
    sleep.mock.restore();
    syncBuiltinESMExports();
  });

  const searches = [],
    downloads = [];
  let volumeSearches = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.hostname === "graphql.anilist.co") {
      const { query } = JSON.parse(options.body);
      searches.push(query);
      const media = query.includes('"Moon River"')
        ? [
            {
              id: 42,
              title: { english: "Moon River", romaji: "Tsuki" },
              staff: { nodes: [] },
              synonyms: [],
              popularity: 800,
              coverImage: { extraLarge: "https://s4.anilist.co/series.jpg" },
            },
          ]
        : [];
      return Response.json({ data: { r0: { media } } });
    }
    if (url.pathname === "/manga") {
      if (++volumeSearches === 1) return new Response(null, { status: 503 });
      return Response.json({
        data: [
          { id: "unrelated", attributes: { links: { al: "7" } } },
          { id: "river", attributes: { links: { al: "42" } } },
        ],
      });
    }
    if (url.pathname === "/cover") {
      assert.equal(url.searchParams.get("manga[]"), "river");
      return Response.json({
        data: [
          { attributes: { volume: "2", locale: "en", fileName: "english" } },
          { attributes: { volume: "2", locale: "ja", fileName: "japanese" } },
        ],
      });
    }
    downloads.push(url.pathname);
    return new Response(readFileSync("examples/demo/cover-1.jpg"));
  });

  const books = () => [2, 3].map(n => ({ title: `月 ${n} [Moon River]`, author: "Aki" }));
  const first = books();
  await lookUpManga(first);
  assert.match(searches[0], /"月"/);
  assert.deepEqual(
    first.map(book => book.title),
    ["Moon River 2", "Moon River 3"],
  );
  assert.deepEqual(downloads, ["/series.jpg"]);
  assert.equal(first[0].coverImage, "covers/manga-42.jpg");

  assert.equal(volumeSearches, 1);
  const [second, third] = books();
  await lookUpManga([second, third]);
  assert.equal(searches.length, 2);
  assert.deepEqual(downloads, ["/series.jpg", "/covers/river/japanese.512.jpg"]);
  assert.equal(second.coverImage, "covers/manga-42-ja-2.jpg");
  assert.equal(third.coverImage, "covers/manga-42.jpg");
});
