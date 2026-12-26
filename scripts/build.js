import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { importBooks } from "./import.js";

const [file = "examples/goodreads.csv", source = "goodreads"] = process.argv.slice(2);
const books = importBooks(readFileSync(file, "utf8"), source);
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
