import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { workspace } from "./fixtures/workspace.js";
import { bestMatch, lookUpManga, parseTitle } from "./manga.js";

test("manga titles split into series, volume and other names", () => {
  assert.deepEqual(parseTitle("あせとせっけん 9 [Ase to sekken 9] (Sweat and Soap, #9)"), {
    series: "あせとせっけん",
    volume: 9,
    names: ["Sweat and Soap", "Ase to sekken"],
  });
  assert.deepEqual(parseTitle("ブスに花束を。(9) (角川コミックス・エース) (Japanese Edition)"), {
    series: "ブスに花束を。",
    volume: 9,
    names: [],
  });
  assert.deepEqual(parseTitle("루시아 2 (Lucia (Novel), #2)"), {
    series: "루시아",
    volume: 2,
    names: ["Lucia"],
  });
  assert.deepEqual(parseTitle("레이디 베이비 4 (Lady Baby [Webtoon], Season 4)"), {
    series: "레이디 베이비",
    volume: 4,
    names: ["Lady Baby"],
  });
  assert.deepEqual(parseTitle("Bakuman, Volume 7: Gag and Serious (Bakuman, #7)"), {
    series: "Bakuman",
    volume: 7,
    names: ["Bakuman"],
  });
  assert.deepEqual(parseTitle("ブスに花束を。3"), {
    series: "ブスに花束を。",
    volume: 3,
    names: [],
  });
  assert.deepEqual(parseTitle("상수리나무 아래 (Under the Oak Tree (Novel), #1-7.75)"), {
    series: "상수리나무 아래",
    volume: undefined,
    names: ["Under the Oak Tree"],
  });
  assert.equal(parseTitle("公爵夫人の50のお茶レシピ 1").series, "公爵夫人の50のお茶レシピ");
});

test("bracketed volume numbers are not alternate manga names", () => {
  for (const title of ["Owl [4]", "Owl (Vol. 4)"]) {
    assert.deepEqual(parseTitle(title), { series: "Owl", volume: 4, names: [] });
  }
});

test("manga that share a name are told apart by author, then by main title", () => {
  const manga = (id, english, author, popularity, synonyms = []) => ({
    id,
    title: { english },
    synonyms,
    popularity,
    staff: { nodes: [{ name: { full: author } }] },
  });
  const list = [
    manga(1, "Owl", "Jo Reed", 900),
    manga(2, "Owl", "Mira Vale", 5),
    manga(3, "Fox", "Mira Vale", 999, ["Owl"]),
  ];
  assert.equal(bestMatch(["Owl"], "Mira Vale", list).id, 2);
  assert.equal(bestMatch(["Owl"], "Someone Else", list).id, 1);
  assert.equal(bestMatch(["Owl"], "Someone Else", [manga(4, "Owl", "Jo Reed", 80)]), undefined);
  assert.equal(bestMatch(["Hare"], "Mira Vale", list), undefined);
});

test("volume zero keeps its number and skips unnumbered covers", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(workspace(t));
  mkdirSync("cache");
  const volumes = [{ volume: 0, locale: "ja", url: "https://uploads.mangadex.org/unknown.jpg" }];
  writeFileSync(
    "cache/manga.json",
    JSON.stringify({ 呪術廻戦: { id: 1, english: "Jujutsu Kaisen", volumes } }),
  );
  t.mock.method(globalThis, "fetch", async input => {
    const url = String(input);
    if (url.startsWith("https://api.mangadex.org/manga?")) {
      return Response.json({ data: [{ id: "series", attributes: { links: { al: "1" } } }] });
    }
    if (url.startsWith("https://api.mangadex.org/cover?")) {
      return Response.json({
        data: [null, "0"].map(volume => ({
          attributes: { volume, locale: "ja", fileName: volume + ".jpg" },
        })),
      });
    }
    assert.ok(url.endsWith("/0.jpg.512.jpg"));
    return new Response(readFileSync("examples/demo/cover-1.jpg"));
  });
  const book = { title: "呪術廻戦 0" };
  await lookUpManga([book]);
  assert.equal(book.title, "Jujutsu Kaisen 0");
  assert.equal(book.coverImage, "covers/manga-1-ja-0.jpg");
});
