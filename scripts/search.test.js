import test from "node:test";
import assert from "node:assert/strict";
import { searchKey } from "../src/search.js";

test("search keeps vowel signs and kana voicing in titles and author names", () => {
  assert.notEqual(searchKey("काल"), searchKey("कल"));
  assert.notEqual(searchKey("ा"), "");
  assert.notEqual(searchKey("ばな"), searchKey("はな"));
  assert.equal(searchKey("は\u3099な"), searchKey("ばな"));
});

test("search still ignores case and accents", () => {
  assert.equal(searchKey("GARCÍA Márquez"), searchKey("garcia marquez"));
});
