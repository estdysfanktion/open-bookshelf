import test from "node:test";
import assert from "node:assert/strict";
import { bestMatch, parseTitle } from "./manga.js";

test("manga titles split into series, volume and other names", () => {
  assert.deepEqual(parseTitle("あせとせっけん 9 [Ase to sekken 9] (Sweat and Soap, #9)"), { series: "あせとせっけん", volume: 9, names: ["Sweat and Soap", "Ase to sekken"] });
  assert.deepEqual(parseTitle("ブスに花束を。(9) (角川コミックス・エース) (Japanese Edition)"), { series: "ブスに花束を。", volume: 9, names: [] });
  assert.deepEqual(parseTitle("루시아 2 (Lucia (Novel), #2)"), { series: "루시아", volume: 2, names: ["Lucia"] });
  assert.deepEqual(parseTitle("레이디 베이비 4 (Lady Baby [Webtoon], Season 4)"), { series: "레이디 베이비", volume: 4, names: ["Lady Baby"] });
  assert.deepEqual(parseTitle("Bakuman, Volume 7: Gag and Serious (Bakuman, #7)"), { series: "Bakuman", volume: 7, names: ["Bakuman"] });
  assert.deepEqual(parseTitle("ブスに花束を。3"), { series: "ブスに花束を。", volume: 3, names: [] });
  assert.deepEqual(parseTitle("상수리나무 아래 (Under the Oak Tree (Novel), #1-7.75)"), { series: "상수리나무 아래", volume: undefined, names: ["Under the Oak Tree"] });
  assert.equal(parseTitle("公爵夫人の50のお茶レシピ 1").series, "公爵夫人の50のお茶レシピ");
});

test("bracketed volume numbers are not alternate manga names", () => {
  for (const title of ["Owl [4]", "Owl (Vol. 4)"]) {
    assert.deepEqual(parseTitle(title), { series: "Owl", volume: 4, names: [] });
  }
});

test("manga that share a name are told apart by author, then by main title", () => {
  const manga = (id, english, author, popularity, synonyms = []) =>
    ({ id, title: { english }, synonyms, popularity, staff: { nodes: [{ name: { full: author } }] } });
  const list = [manga(1, "Owl", "Jo Reed", 900), manga(2, "Owl", "Mira Vale", 5), manga(3, "Fox", "Mira Vale", 999, ["Owl"])];
  assert.equal(bestMatch(["Owl"], "Mira Vale", list).id, 2);
  assert.equal(bestMatch(["Owl"], "Someone Else", list).id, 1);
  assert.equal(bestMatch(["Owl"], "Someone Else", [manga(4, "Owl", "Jo Reed", 80)]), undefined);
  assert.equal(bestMatch(["Hare"], "Mira Vale", list), undefined);
});
