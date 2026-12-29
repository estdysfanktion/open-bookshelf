import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const baseline = JSON.parse(readFileSync("baseline.json", "utf8"));
const counts = new Map();

function finding(key, detail) {
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  if (count > (baseline[key] ?? 0)) {
    console.error(key, detail);
    process.exitCode = 1;
  }
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0 && result.status !== (command === "tsc" ? 2 : 1))
    throw new Error(result.stderr || result.stdout || command);
  return result;
}

const lint = run("biome", ["lint", "--reporter=json", "--max-diagnostics=none", "."]);
const { diagnostics, summary } = JSON.parse(lint.stdout);
if (summary.skipped || summary.diagnosticsNotPrinted || (lint.status && !summary.errors)) {
  throw new Error(lint.stderr || "Incomplete Biome report");
}
for (const { category, location } of diagnostics) {
  if (!category.startsWith("lint/"))
    throw new Error(JSON.stringify({ category, path: location.path }));
  finding(`${location.path} ${category}`, `at line ${location.start.line}`);
}

const types = run("tsc", ["--pretty", "false"]);
if (types.stderr || (types.status && !types.stdout.trim()))
  throw new Error(types.stderr || "tsc failed");
for (const line of types.stdout.split(/\r?\n/)) {
  if (!line || /^\s/.test(line)) continue;
  const match = /^(.+)\(\d+,\d+\): error (TS\d+):/.exec(line);
  if (!match) throw new Error(line);
  finding(`${match[1]} ${match[2]}`, line);
}
