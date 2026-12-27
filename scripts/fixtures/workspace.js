import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";

// Builds replace output and remember the last import. Never use the reader's folders.
export function workspace(t) {
  const dir = mkdtempSync(".shelf-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["src", "node_modules", "examples"]) {
    symlinkSync(resolve(name), resolve(dir, name), "junction");
  }
  return dir;
}
