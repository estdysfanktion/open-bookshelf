import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CsvError as BrowserCsvError, parse as browserParse } from "csv-parse/browser/esm/sync";
import { createImporter } from "../src/import.js";
import { importBooks, spineTitleOf } from "./import.js";
import { genreOf, sameBook } from "./lookup.js";

const browserImportBooks = createImporter({ parse: browserParse, CsvError: BrowserCsvError });

test("Goodreads preserves quoted titles and excludes private text and custom shelves", () => {
  const books = importBooks(
    '\uFEFFTitle,Author,Date Read,Exclusive Shelf,Bookshelves,My Review,Private Notes,My Rating\n"Red, Blue",Ash,2024/03/01,read,"secret-club, fantasy","secret\nreview",secret,4',
  );
  assert.equal(books[0].title, "Red, Blue");
  assert.equal(books[0].yearCompleted, "2024");
  assert.equal(books[0].shelf, "fantasy");
  assert.equal(books[0].rating, 4);
  assert.doesNotMatch(JSON.stringify(books), /secret/);
});

test("StoryGraph reads its own columns and excludes private text and custom tags", () => {
  const books = importBooks(
    `Title,Authors,Contributors,ISBN/UID,Format,Read Status,Last Date Read,Star Rating,Review,Tags
Atlas,"Mira Vale, Jo Reed",Ash (Narrator),9780441172719,audio,read,2024/03/01,4.25,secret,"secret club, fantasy"
Salt,Lin Brook,,38549081,paperback,did-not-finish,,,,
Fog,Lin Brook,,,digital,paused,,,,`,
    "storygraph",
  );
  const [atlas, salt, fog] = books;
  assert.equal(atlas.author, "Mira Vale");
  assert.equal(atlas.isbn, "9780441172719");
  assert.equal(atlas.type, "Audiobook");
  assert.equal(atlas.yearCompleted, "2024");
  assert.equal(atlas.rating, 4.25);
  assert.equal(atlas.shelf, "fantasy");
  assert.equal(salt.status, "Did Not Finish");
  assert.equal(salt.isbn, undefined);
  assert.equal(fog.status, "On Hold");
  assert.doesNotMatch(JSON.stringify(books), /secret|Narrator/);
  assert.throws(() => importBooks("Title,Exclusive Shelf\nAtlas,read", "storygraph"), /headers/);
});

test("Notion accepts Name, skips empty records and omits page links", () => {
  const books = importBooks(
    'Name,Status,Finished,URL\nAtlas,Done,"May 9, 2023",private\n,Reading,,private',
    "notion",
  );
  assert.equal(books.length, 1);
  assert.equal(books[0].status, "Read");
  assert.equal(books[0].yearCompleted, "2023");
  assert.doesNotMatch(JSON.stringify(books), /private/);
});

test("wrong export or empty shelf fails before building", () => {
  assert.throws(() => importBooks("Name,Status\nAtlas,Read"), /headers/);
  assert.throws(() => importBooks("Title,Exclusive Shelf\n,read"), /titles/);
});

test("unfinished books and manga keep their own labels", () => {
  const [dnf, manhwa] = importBooks(
    "Title,Exclusive Shelf,Bookshelves,Binding\nAtlas,did-not-finish,,Paperback\nTower,read,manhwa,ebook",
  );
  assert.equal(dnf.status, "Did Not Finish");
  assert.equal(dnf.type, "Books");
  assert.equal(manhwa.type, "Manga");
  assert.equal(manhwa.shelf, "comics");
});

test("a lookup only accepts the same volume by the same author", () => {
  const book = { title: "Night Owl, Vol. 4: The Return (Night Owl, #4)", author: "Mira Vale" };
  assert.ok(sameBook(book, { title: "Night Owl Vol. 4 - The Return", author_name: ["Mira Vale"] }));
  assert.ok(sameBook(book, { title: "NIGHT OWL 04", author_name: ["Mira Vale"] }));
  assert.ok(
    !sameBook(book, { title: "Night Owl, Vol. 4: Another Run", author_name: ["Mira Vale"] }),
  );
  assert.ok(!sameBook(book, { title: "Night Owl 14", author_name: ["Mira Vale"] }));
  assert.ok(!sameBook(book, { title: "Night Owl", author_name: ["Mira Vale"] }));
  assert.ok(!sameBook(book, { title: "Night Owl Vol. 4: The Return", author_name: ["Jo Reed"] }));
  assert.ok(
    sameBook(book, {
      title: "夜の梟 4",
      author_name: ["Mira Vale"],
      editions: { docs: [{ title: "Night Owl, Vol. 4: The Return" }] },
    }),
  );
  assert.ok(
    sameBook(
      { title: "Salt: A Story", author: "Jo Reed" },
      { title: "Salt", author_name: ["Jo Reed"] },
    ),
  );
});

test("import and cover matching keep distinct Hindi and Japanese titles", () => {
  const books = importBooks("Title,Author,Exclusive Shelf\nकल,Ash,read\nकला,Ash,read");
  assert.deepEqual(
    books.map(book => book.title),
    ["कल", "कला"],
  );
  assert.ok(!sameBook(books[0], { title: "काल", author_name: ["Ash"] }));
  assert.ok(!sameBook({ title: "かき", author: "Ash" }, { title: "がき", author_name: ["Ash"] }));
});

test("bracketed volume numbers distinguish books during lookup", () => {
  for (const title of ["Owl (4)", "Owl (Vol. 4)", "Owl [Volume 4]"]) {
    const book = { title, author: "Ash" };
    assert.ok(!sameBook(book, { title: "Owl (Vol. 5)", author_name: ["Ash"] }));
    assert.ok(sameBook(book, { title: "Owl, Vol. 4", author_name: ["Ash"] }));
  }
});

test("import keeps distinct volumes and groups editions of the same volume", () => {
  const books = importBooks("Name,Author\nOwl (Vol. 4),Ash\nOwl (Vol. 5),Ash\nOwl 5,Ash", "notion");
  assert.deepEqual(
    books.map(book => book.title),
    ["Owl (Vol. 4)", "Owl (Vol. 5)"],
  );
});

test("genres follow the majority of subjects", () => {
  assert.equal(genreOf(["Fiction", "Magic", "Fantasy fiction", "Mystery"]), "fantasy");
  assert.equal(genreOf(["Fiction", "History"]), "fiction");
  assert.equal(genreOf([...Array(20).fill("Fiction"), "Comic books, strips"]), "fiction");
});

test("spines leave out the series and long subtitles", () => {
  assert.equal(spineTitleOf("Owl (Vol. 0)"), "Owl 0");
  assert.equal(spineTitleOf("Owl [Vol. 1]"), "Owl 1");
  assert.equal(spineTitleOf("King of Envy (Kings of Sin, #5)"), "King of Envy");
  assert.equal(spineTitleOf("Lucia (Lucia (Novel), #2)"), "Lucia");
  assert.equal(
    spineTitleOf("Owl/Fox: Best Friends, Vol. 4: The Long Way Back Home"),
    "Owl/Fox: Best Friends, Vol. 4",
  );
});

test("a book listed twice appears once, but rereads stay", () => {
  const books = importBooks(`Title,Author,Exclusive Shelf,Date Read,My Rating
"Owl (Night, #2)",Ash,to-read,,0
"Owl (Night, #2)",Ash,read,2024/10/11,5
"Owl (Night, #2)",Ash,read,2024/10/21,4
Owl,Reed,read,2024/01/01,3
"Fox, Vol. 8",Ash,read,2022/01/01,0
FOX 8,Ash,to-read,,0
Hare,Ash,read,2021/01/01,0
Hare,Ash,read,2024/01/01,0
花。(4) (Comics),Ash,read,2023/01/01,0
花。(5) (Comics),Ash,read,2023/01/01,0`);
  assert.deepEqual(
    books.map(book => [book.title, book.author, book.rating]),
    [
      ["Owl (Night, #2)", "Ash", 4],
      ["Owl", "Reed", 3],
      ["Fox, Vol. 8", "Ash", undefined],
      ["Hare", "Ash", undefined],
      ["Hare", "Ash", undefined],
      ["花。(4) (Comics)", "Ash", undefined],
      ["花。(5) (Comics)", "Ash", undefined],
    ],
  );
});

test("an undated copy replaces the first compatible reread in place", () => {
  const books = importBooks(`Title,Author,Exclusive Shelf,Date Read,My Rating
Owl,Ash,read,2021/01/01,0
Fox,Ash,read,2022/01/01,0
Owl,Ash,read,2023/01/01,0
Owl,Ash,read,,5
Owl,Ash,read,2024/01/01,4
Owl,Ash,read,2021/01/01,3`);
  assert.deepEqual(
    books.map(book => [book.title, book.yearCompleted, book.rating]),
    [
      ["Owl", "2024", 4],
      ["Fox", "2022", undefined],
      ["Owl", "2023", undefined],
      ["Owl", "2021", 3],
    ],
  );
});

test("spines use the author's name even when the export ends it with a symbol", () => {
  const [book] = importBooks("Title,Author,Exclusive Shelf\nAtlas,Mira Vale ★,read");
  assert.equal(book.spineAuthor, "Vale");
});

test("book IDs must be a single safe artwork name", () => {
  for (const id of ["../other", "other\\file", "a%2fb"]) {
    assert.throws(
      () => importBooks(`Book Id,Title,Exclusive Shelf\n${id},Atlas,read`),
      /Invalid Book Id/,
    );
  }
});

test("CSV errors report the line without disclosing private fields", () => {
  assert.throws(
    () => importBooks("Title,Exclusive Shelf,Private Notes\nAtlas,read,private-marker,extra"),
    error => {
      assert.match(error.message, /line 2/);
      assert.doesNotMatch(error.stack + JSON.stringify(error), /private-marker/);
      return true;
    },
  );
});

test("a blank Notion status uses the finish year, but an explicit status wins", () => {
  const books = importBooks(
    `Name,Status,Finished
Atlas,   ,2024
Owl, In Progress ,2023
Hare,unknown,2022`,
    "notion",
  );
  assert.deepEqual(
    books.map(b => [b.status, b.yearCompleted]),
    [
      ["Read", "2024"],
      ["Reading", undefined],
      ["Want to Read", undefined],
    ],
  );
});

test("Goodreads spreadsheet ISBNs prefer ISBN13 and fall back to ISBN10", () => {
  const books = importBooks(`Title,Exclusive Shelf,ISBN13,ISBN,Binding,Bookshelves
Atlas,read,"=""9781234567897""","=""123456789X""",Audio CD,"manga, science fiction, fantasy"
Owl,read,"=""""","=""123456789X""",Paperback,web comic`);
  assert.deepEqual(
    books.map(b => [b.isbn, b.type, b.shelf]),
    [
      ["9781234567897", "Audiobook", "science-fiction"],
      ["123456789X", "Manga", "comics"],
    ],
  );
});

test("invalid page counts use the same spine width as missing counts", () => {
  const [missing, ...invalid] = importBooks("Name,Pages\nAtlas,\nOwl,1.5\nHare,Infinity", "notion");
  for (const book of invalid) {
    assert.equal(book.pageCount, undefined);
    assert.equal(book.spineWidthPx, missing.spineWidthPx);
  }
});

test("Excel exports preserve Windows-1252 punctuation and bare ISBN formulas", () => {
  const csv = Buffer.from(
    'Title;Author;ISBN;Exclusive Shelf\r\nCafé, noir;O\x92Neil;="012345678X";read\r\n',
    "latin1",
  );
  const [book] = importBooks(csv);
  assert.equal(book.title, "Café, noir");
  assert.equal(book.author, "O’Neil");
  assert.equal(book.isbn, "012345678X");
  assert.equal(book.status, "Read");
});

test("Notion column names can contain commas in a semicolon export", () => {
  const csv = "\uFEFFNotes, personal;Name;Finished\r\nprivate;舞;May 6, 2024\r\n";
  const [book] = importBooks(csv, "notion");
  assert.equal(book.title, "舞");
  assert.equal(book.yearCompleted, "2024");
});

test("a semicolon in a title does not make a single Notion column ambiguous", () => {
  for (const parse of [importBooks, browserImportBooks]) {
    const books = parse('Name\nRain; Again\n"Blue, Green"', "notion");
    assert.deepEqual(
      books.map(book => book.title),
      ["Rain; Again", "Blue, Green"],
    );
  }
});

test("ambiguous Notion headers cannot turn private notes into titles", () => {
  const csv = "Notes;Name;Private,Name\nfoo;secret;end,Actual";
  assert.throws(() => importBooks(csv, "notion"), /Ambiguous CSV headers/);
  const [book] = importBooks('"Notes;Name;Private",Name\nfoo;secret;end,Actual', "notion");
  assert.equal(book.title, "Actual");
});

test("browser CSV parser matches Node import on Goodreads, Notion and raw browser bytes", () => {
  for (const [file, source] of [
    ["examples/goodreads.csv", "goodreads"],
    ["examples/notion.csv", "notion"],
  ]) {
    const raw = readFileSync(file);
    const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const buffer = bytes.slice().buffer;
    assert.deepEqual(browserImportBooks(bytes, source), importBooks(raw, source));
    assert.deepEqual(browserImportBooks(buffer, source), importBooks(raw, source));
  }

  const excelBytes = new Uint8Array(
    Buffer.from(
      'Title;Author;ISBN;Exclusive Shelf\r\nCafé, noir;O\x92Neil;="012345678X";read\r\n',
      "latin1",
    ),
  );
  assert.deepEqual(browserImportBooks(excelBytes), importBooks(Buffer.from(excelBytes)));
  assert.deepEqual(browserImportBooks(excelBytes.buffer), importBooks(Buffer.from(excelBytes)));

  const bomNotion = new TextEncoder().encode(
    "\uFEFFNotes, personal;Name;Finished\r\nprivate;舞;May 6, 2024\r\n",
  );
  assert.deepEqual(
    browserImportBooks(bomNotion, "notion"),
    importBooks(Buffer.from(bomNotion), "notion"),
  );

  assert.throws(
    () => browserImportBooks("Notes;Name;Private,Name\nfoo;secret;end,Actual", "notion"),
    /Ambiguous CSV headers/,
  );
  assert.throws(
    () =>
      browserImportBooks("Title,Exclusive Shelf,Private Notes\nAtlas,read,private-marker,extra"),
    error => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /line 2/);
      assert.doesNotMatch(`${error.stack}${JSON.stringify(error)}`, /private-marker/);
      return true;
    },
  );
});
