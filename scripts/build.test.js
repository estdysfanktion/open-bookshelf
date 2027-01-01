import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { workspace } from "./fixtures/workspace.js";

test("reusing a Notion import retries a failed ISBN search", t => {
  const cwd = workspace(t);
  writeFileSync(cwd + "/books.csv", "Name,Author,ISBN\nAtlas,Ash,1234567890");
  const build = ["--import", resolve("scripts/fixtures/catalog.js"), resolve("scripts/build.js")];
  const cover = () => JSON.parse(readFileSync(cwd + "/dist/data/books.json")).books[0].coverImage;
  execFileSync(process.execPath, [...build, "books.csv", "notion", "--lookup"], {
    cwd,
    env: { ...process.env, FAIL_ISBN: "1" },
  });
  assert.equal(cover(), undefined);
  execFileSync(process.execPath, build, { cwd });
  assert.equal(cover(), "covers/7.jpg");
});

test("Goodreads import through the published site files", async t => {
  const cwd = workspace(t);
  writeFileSync(
    cwd + "/books.csv",
    `Book Id,Title,Author,Exclusive Shelf,ISBN,Bookshelves
1,Atlas,Ash,read,1234567890,
2,Salt,Reed,read,9876543210,
3,Tower,Lee,did-not-finish,,manhwa
4,Sea,Reed,read,1234567891,`,
  );
  mkdirSync(cwd + "/art/covers", { recursive: true });
  writeFileSync(cwd + "/art/covers/unused.jpg", "private");
  const build = () =>
    execFileSync(
      process.execPath,
      [
        "--import",
        resolve("scripts/fixtures/catalog.js"),
        resolve("scripts/build.js"),
        "books.csv",
        "goodreads",
        "--lookup",
      ],
      { cwd, timeout: 15000 },
    );
  const requests = () => JSON.parse(readFileSync(cwd + "/requests.json"));
  build();
  await t.test("persistent rate limits retry and then finish", () => {
    const { attempts } = requests();
    assert.ok(attempts >= 2 && attempts <= 10, `${attempts} attempts`);
  });
  const { books } = JSON.parse(readFileSync(cwd + "/dist/data/books.json"));
  const find = title => books.find(book => book.title === title);
  await t.test("subjects reach untagged books", () => assert.equal(find("Atlas").shelf, "fantasy"));
  await t.test("the published cover matches the downloaded picture", () => {
    assert.deepEqual(
      readFileSync(cwd + "/dist/" + find("Atlas").coverImage),
      readFileSync("examples/demo/cover-1.jpg"),
    );
  });
  await t.test("placeholder images stay out of the shelf", () =>
    assert.equal(find("Salt").coverImage, undefined),
  );
  await t.test("a rebuild skips known missing covers", () => {
    assert.equal(requests().missing, 1);
    build();
    assert.equal(requests().missing, 0);
  });
  await t.test("unrelated artwork stays private", () =>
    assert.ok(!existsSync(cwd + "/dist/art/covers/unused.jpg")),
  );
  await t.test("a custom cover replaces the downloaded file in the published site", () => {
    writeFileSync(cwd + "/art/covers/1.jpg", readFileSync("examples/demo/cover-2.jpg"));
    build();
    assert.ok(existsSync(cwd + "/dist/art/covers/1.jpg"));
    assert.ok(!existsSync(cwd + "/dist/covers/7.jpg"));
  });
});

test("catalog IDs and volume locales cannot select files outside the cover cache", t => {
  const cwd = workspace(t);
  mkdirSync(cwd + "/cache");
  writeFileSync(
    cwd + "/books.csv",
    "Title,Exclusive Shelf,ISBN,Bookshelves\nAtlas,read,123,\nTower 1,read,456,manga",
  );
  writeFileSync(cwd + "/private.jpg", "private");
  writeFileSync(cwd + "/private-1.jpg", "private");
  writeFileSync(
    cwd + "/cache/books.json",
    JSON.stringify({ 123: { cover: "../private" }, 456: {} }),
  );
  writeFileSync(
    cwd + "/cache/manga.json",
    JSON.stringify({
      Tower: {
        id: 1,
        volumes: [
          { volume: 1, locale: "/../../private", url: "https://uploads.mangadex.org/a.jpg" },
        ],
      },
    }),
  );
  execFileSync(
    process.execPath,
    [
      "--import",
      resolve("scripts/fixtures/catalog.js"),
      resolve("scripts/build.js"),
      "books.csv",
      "--lookup",
    ],
    { cwd },
  );
  const { books } = JSON.parse(readFileSync(cwd + "/dist/data/books.json"));
  assert.ok(books.every(book => !book.coverImage));
});

test("fallback titles stay readable when a custom design changes the background", t => {
  const cwd = workspace(t);
  writeFileSync(cwd + "/books.csv", "Book Id,Title,Author,Exclusive Shelf\n1,Atlas,Ash,read");
  mkdirSync(cwd + "/art");
  writeFileSync(
    cwd + "/art/spines.json",
    JSON.stringify({
      1: { font: "anton", caps: true, ink: "#000000", author: "#000000", background: ["#ffffff"] },
    }),
  );
  execFileSync(process.execPath, [resolve("scripts/build.js"), "books.csv"], { cwd });
  const [book] = JSON.parse(readFileSync(cwd + "/dist/data/books.json")).books;
  assert.equal(book.spineColor, "#ffffff");
  assert.equal(book.textColor, "#000000");
});

test("saved cover colors follow the pictures and survive a damaged file", async t => {
  const cwd = workspace(t);
  writeFileSync(
    `${cwd}/books.csv`,
    "Book Id,Title,Author,Exclusive Shelf\n1,Atlas,Ash,read\n2,Salt,Reed,read",
  );
  mkdirSync(`${cwd}/art/covers`, { recursive: true });
  const cover = (id, demo) =>
    writeFileSync(`${cwd}/art/covers/${id}.jpg`, readFileSync(`examples/demo/cover-${demo}.jpg`));
  const file = `${cwd}/cache/cover-colors.json`;
  const build = () => {
    execFileSync(process.execPath, [resolve("scripts/build.js"), "books.csv"], { cwd });
    return readFileSync(`${cwd}/dist/data/books.json`, "utf8");
  };
  const saved = () => JSON.parse(readFileSync(file, "utf8").split("\n")[1]);
  cover(1, 1);
  cover(2, 2);
  const first = build();
  const good = readFileSync(file, "utf8");

  await t.test("an unchanged build reuses the file as it is", () => {
    const { ino } = statSync(file);
    assert.equal(build(), first);
    assert.equal(statSync(file).ino, ino);
  });
  await t.test("damaged and wrong files are rebuilt", () => {
    for (const bad of ["", "{}", "null", good.slice(0, -9), good.replace(/\d\.\d/, "9.9")]) {
      writeFileSync(file, bad);
      assert.equal(build(), first);
      assert.equal(readFileSync(file, "utf8"), good);
    }
  });
  await t.test("a new picture under the same name gets its own colors", () => {
    cover(1, 3);
    const changed = build();
    assert.notEqual(changed, first);
    rmSync(file);
    assert.equal(build(), changed);
  });
  await t.test("colors of removed covers are dropped", () => {
    rmSync(`${cwd}/art/covers/2.jpg`);
    build();
    assert.equal(Object.keys(saved()).length, 1);
    assert.deepEqual(readdirSync(`${cwd}/cache`).sort(), ["cover-colors.json", "last.json"]);
  });
});
