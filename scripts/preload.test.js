import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

/** The addresses a module always loads. Dynamic imports are left out, as they load on demand. */
function staticImports(file) {
  const folder = file.startsWith("three.") ? "node_modules/three/build/" : "src/";
  const code = readFileSync(folder + file, "utf8");
  return ts
    .createSourceFile(file, code, ts.ScriptTarget.Latest)
    .statements.filter(line => ts.isImportDeclaration(line) || ts.isExportDeclaration(line))
    .flatMap(({ moduleSpecifier }) =>
      moduleSpecifier && ts.isStringLiteral(moduleSpecifier) ? moduleSpecifier.text : [],
    );
}

test("the page preloads every script once, at the address that imports it", () => {
  const html = readFileSync("src/index.html", "utf8");
  const preloads = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)]
    .map(([, address]) => address)
    .sort();
  const [, entry] = html.match(/<script src="([^"]+)" type="module"/);

  const loaded = new Set([entry]);
  for (const address of loaded)
    for (const found of staticImports(address.split("?")[0])) loaded.add(found.replace("./", ""));
  loaded.delete(entry);

  assert.deepEqual(preloads, [...loaded].sort());
  const files = preloads.map(address => address.split("?")[0]);
  assert.deepEqual(files, [...new Set(files)], "a script has two addresses and downloads twice");
});
