import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { autoDesign, coverColors, isDesign, legible, readableTextColor } from "./design.js";
import { copyFonts } from "./fonts.js";
import { importBooks } from "./import.js";
import { lookUp } from "./lookup.js";
import { lookUpManga } from "./manga.js";

const readJson = file => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined);

/** What to build: the file on the command line, or the last one when there is none. "demo" is the sample shelf. */
function options() {
  const {
    values,
    positionals: [file, source = "goodreads"],
  } = parseArgs({
    allowPositionals: true,
    options: { lookup: { type: "boolean" }, title: { type: "string" } },
  });
  if (file === "demo") return {};
  const last = readJson("cache/last.json");
  if (!file) return { ...last, ...values };
  return { file: resolve(file), source, ...values };
}

const { file, source, lookup, title = "Open Bookshelf" } = options();
if (file && !existsSync(file)) {
  console.error(`Cannot find ${file}. Check the path, or run npm run demo for the sample shelf.`);
  process.exit(1);
}
const books = file
  ? importBooks(readFileSync(file), source)
  : readJson("examples/demo/books.json").books;
if (file) {
  mkdirSync("cache", { recursive: true });
  writeFileSync("cache/last.json", JSON.stringify({ file, source, lookup, title }));
  console.log("Building from " + file);
}
if (file && lookup) {
  await lookUp(books);
  await lookUpManga(books);
}

for (const folder of ["art", "covers", "demo", "fonts"])
  rmSync("dist/" + folder, { recursive: true, force: true });
/** Put a picture in the site. Only pictures that are used go along. */
function copyPicture(from, to) {
  mkdirSync(dirname("dist/" + to), { recursive: true });
  copyFileSync(from, "dist/" + to);
}
if (file) {
  const designs = readJson("art/spines.json") ?? {};
  const colors = coverColors("cache/cover-colors.json");
  for (const book of books) {
    // Your own pictures win. art/ sits outside dist, so they survive every build.
    for (const kind of ["cover", "spine"]) {
      const picture = `art/${kind}s/${book.artName}.jpg`;
      if (!existsSync(picture)) continue;
      copyPicture(picture, picture);
      book[kind + "Image"] = picture;
    }
    if (book.coverImage?.startsWith("covers/"))
      copyPicture(book.coverImage.replace("covers/", "cache/"), book.coverImage);
    if (book.spineImage) continue;
    const design = designs[book.artName];
    if (design && !isDesign(design))
      console.log(
        `The design for ${book.artName} in art/spines.json has a mistake. ${book.title} gets an automatic spine.`,
      );
    book.spine = isDesign(design)
      ? legible(design)
      : await autoDesign(book, book.coverImage && "dist/" + book.coverImage, colors.colorsOf);
    book.spineColor = book.spine.background[0];
  }
  colors.save();
} else {
  cpSync("examples/demo", "dist/demo", {
    recursive: true,
    filter: path => !path.endsWith(".json"),
  });
}

// Fallback covers and spines use the final background, which can change during design.
for (const book of books) {
  book.textColor = readableTextColor(book.spineColor, book.textColor);
}

if (file && lookup) {
  const missing = books.filter(book => !book.coverImage);
  console.log(`Found ${books.length - missing.length} covers.`);
  rmSync("missing-covers.txt", { force: true });
  if (missing.length) {
    writeFileSync(
      "missing-covers.txt",
      "Save a JPG under the name on the left and build again.\n\n" +
        missing
          .map(
            book =>
              `art/covers/${book.artName}.jpg  ${book.title}${source === "goodreads" ? "  https://www.goodreads.com/book/show/" + book.artName : ""}\n`,
          )
          .join(""),
    );
    console.log(`${missing.length} books have no cover. See missing-covers.txt.`);
  }
}

copyFonts("dist/fonts/");
mkdirSync("dist/data", { recursive: true });
for (const name of ["styles.css", "app.js", "room.js", "search.js", "spine.js", "import.js"])
  copyFileSync(`src/${name}`, `dist/${name}`);
const safeTitle = title.replace(/[&<>]/g, letter => `&#${letter.charCodeAt(0)};`);
writeFileSync(
  "dist/index.html",
  readFileSync("src/index.html", "utf8").replaceAll("Open Bookshelf", () => safeTitle),
);
for (const name of ["three.module.js", "three.core.js"])
  copyFileSync(`node_modules/three/build/${name}`, `dist/${name}`);
copyFileSync("node_modules/three/LICENSE", "dist/three-LICENSE.txt");
copyFileSync("node_modules/csv-parse/dist/esm/sync.js", "dist/csv-parse-sync.js");
copyFileSync("node_modules/csv-parse/LICENSE", "dist/csv-parse-LICENSE.txt");
writeFileSync(
  "dist/data/books.json",
  JSON.stringify({ books: books.map(({ isbn, artName, ...book }) => book) }, null, 2),
);
console.log(
  "Built " + books.length + " books in dist/. Anyone with access can read dist/data/books.json.",
);

export { books };
