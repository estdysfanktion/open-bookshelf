import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { importBooks } from "./import.js";
import { lookUp } from "./lookup.js";
import { lookUpManga } from "./manga.js";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { lookup: { type: "boolean" } } });
const [file, source = "goodreads"] = positionals;
const books = file
  ? importBooks(readFileSync(file, "utf8"), source)
  : JSON.parse(readFileSync("examples/demo/books.json", "utf8")).books;
if (file && values.lookup) {
  await lookUp(books);
  await lookUpManga(books);
}
// Your own pictures win. art/ sits outside dist, so they survive every build.
rmSync("dist/art", { recursive: true, force: true });
if (file && existsSync("art")) {
  cpSync("art", "dist/art", { recursive: true });
  for (const book of books) {
    for (const kind of ["cover", "spine"]) {
      const picture = `art/${kind}s/${book.artName}.jpg`;
      if (existsSync(picture)) book[kind + "Image"] = picture;
    }
  }
}
if (file && values.lookup) console.log("Found " + books.filter(book => book.coverImage).length + " covers.");
// Your own shelf should not carry leftover demo artwork
rmSync("dist/demo", { recursive: true, force: true });
if (!file) cpSync("examples/demo", "dist/demo", { recursive: true, filter: path => !path.endsWith(".json") });
rmSync("dist/covers", { recursive: true, force: true });
mkdirSync("dist/covers", { recursive: true });
for (const { coverImage } of books) {
  if (coverImage?.startsWith("covers/")) copyFileSync(coverImage.replace("covers/", "cache/"), "dist/" + coverImage);
}
mkdirSync("dist/data", { recursive: true });
for (const name of ["index.html", "styles.css", "app.js", "room.js", "search.js"]) {
  copyFileSync("src/" + name, "dist/" + name);
}
for (const name of ["three.module.js", "three.core.js"]) {
  copyFileSync("node_modules/three/build/" + name, "dist/" + name);
}
copyFileSync("node_modules/three/LICENSE", "dist/three-LICENSE.txt");
writeFileSync("dist/data/books.json", JSON.stringify({ books: books.map(({ isbn, artName, ...book }) => book) }, null, 2));
console.log("Built " + books.length + " books in dist/. Anyone with access can read dist/data/books.json.");
