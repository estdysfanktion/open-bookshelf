import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { importBooks } from "./import.js";

const [file, source = "goodreads"] = process.argv.slice(2);
const books = file
  ? importBooks(readFileSync(file, "utf8"), source)
  : JSON.parse(readFileSync("examples/demo/books.json", "utf8")).books;
// Your own shelf should not carry leftover demo artwork
rmSync("dist/demo", { recursive: true, force: true });
if (!file) cpSync("examples/demo", "dist/demo", { recursive: true, filter: path => !path.endsWith(".json") });
mkdirSync("dist/data", { recursive: true });
for (const name of ["index.html", "styles.css", "app.js", "room.js", "search.js"]) {
  copyFileSync("src/" + name, "dist/" + name);
}
for (const name of ["three.module.js", "three.core.js"]) {
  copyFileSync("node_modules/three/build/" + name, "dist/" + name);
}
copyFileSync("node_modules/three/LICENSE", "dist/three-LICENSE.txt");
writeFileSync("dist/data/books.json", JSON.stringify({ books }, null, 2));
console.log("Built " + books.length + " books in dist/. Anyone with access can read dist/data/books.json.");
