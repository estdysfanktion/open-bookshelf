import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { workspace } from "./fixtures/workspace.js";
import { lookUp } from "./lookup.js";

test("bad cached Open Library subjects leave usable genres and volume fallbacks intact", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(workspace(t));
  t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected request");
  });
  mkdirSync("cache");
  writeFileSync(
    "cache/books.json",
    JSON.stringify({
      1: { triedTitle: true, subjects: [null, "Fantasy"] },
      2: { triedTitle: true, subjects: null },
    }),
  );
  const books = [
    { isbn: "1", title: "Owl", shelf: "other" },
    { isbn: "2", title: "Fox Vol. 2", shelf: "other", type: "Books" },
  ];
  await lookUp(books);
  assert.deepEqual(
    books.map(book => book.shelf),
    ["fantasy", "comics"],
  );
  assert.equal(fetch.mock.callCount(), 0);
});
