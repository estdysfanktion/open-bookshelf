import test from "node:test";
import assert from "node:assert/strict";
import { importBooks } from "./import.js";

test("Goodreads preserves quoted titles and excludes private text and custom shelves", () => {
  const books = importBooks('\uFEFFTitle,Author,Date Read,Exclusive Shelf,Bookshelves,My Review,Private Notes,My Rating\n"Red, Blue",Ash,2024/03/01,read,"secret-club, fantasy","secret\nreview",secret,4');
  assert.equal(books[0].title, "Red, Blue");
  assert.equal(books[0].yearCompleted, "2024");
  assert.equal(books[0].shelf, "fantasy");
  assert.equal(books[0].rating, 4);
  assert.doesNotMatch(JSON.stringify(books), /secret/);
});

test("Notion accepts Name, skips empty records and omits page links", () => {
  const books = importBooks('Name,Status,Finished,URL\nAtlas,Done,"May 9, 2023",private\n,Reading,,private', "notion");
  assert.equal(books.length, 1);
  assert.equal(books[0].status, "Read");
  assert.equal(books[0].yearCompleted, "2023");
  assert.doesNotMatch(JSON.stringify(books), /private/);
});

test("wrong export or empty shelf fails before building", () => {
  assert.throws(() => importBooks("Name,Status\nAtlas,Read"), /headers/);
  assert.throws(() => importBooks("Title,Exclusive Shelf\n,read"), /titles/);
});
