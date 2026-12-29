import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

test("the public demo contains only display fields and local book art", () => {
  const root = new URL("../examples/", import.meta.url);
  const { books } = JSON.parse(readFileSync(new URL("demo/books.json", root), "utf8"));
  const allowed = new Set([
    "id",
    "title",
    "author",
    "pageCount",
    "spineColor",
    "textColor",
    "spineTitle",
    "spineAuthor",
    "status",
    "type",
    "yearCompleted",
    "spineHeightPx",
    "spineWidthPx",
    "depth",
    "spineImage",
    "coverImage",
    "shelf",
    "group",
    "displayPosition",
    "spineTrim",
  ]);
  assert.equal(new Set(books.map(book => book.id)).size, 48);
  for (const book of books) {
    for (const field of Object.keys(book)) assert.ok(allowed.has(field), field);
    assert.match(book.id, /^\d{1,2}$/);
    for (const kind of ["cover", "spine"]) {
      const file = book[kind + "Image"];
      assert.equal(file, `demo/${kind}-${book.id}.jpg`);
      assert.ok(existsSync(new URL(file, root)), file);
    }
  }
});
