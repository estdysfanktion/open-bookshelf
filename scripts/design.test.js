import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { clothDesign, readableTextColor } from "../src/spine.js";
import { autoDesign, contrast, isDesign, legible, rgb } from "./design.js";
import { isCover } from "./lookup.js";

const picture = (width, height, background) =>
  sharp({ create: { width, height, channels: 3, background } })
    .jpeg()
    .toBuffer();
const book = {
  title: "Owl Winter, Vol. 3",
  author: "Mira Vale",
  shelf: "comics",
  spineColor: "#777777",
  textColor: "#777777",
};

test("title and author stay readable, whatever the colors are", async () => {
  const designs = [
    legible({ ink: "#808080", author: "#ffffff", background: ["#ffffff", "#000000"] }),
    legible({ ink: "#ffee00", author: "#112233", background: ["#ffffff"] }),
    await autoDesign(book),
    await autoDesign(book, await picture(200, 300, "#7f8a80")),
    await autoDesign({ ...book, shelf: "fantasy" }, await picture(200, 300, "#f3e33a")),
  ];
  for (const { ink, author, background } of designs) {
    for (const back of background) {
      assert.ok(contrast(rgb(ink), rgb(back)) > 4.4, `${ink} on ${back}`);
      assert.ok(contrast(rgb(author), rgb(back)) > 4.4, `${author} on ${back}`);
    }
  }
});

test("a mistake in a design is noticed", () => {
  const design = {
    font: "anton",
    caps: true,
    ink: "#ffffff",
    author: "#ffffff",
    background: ["#000000"],
  };
  assert.ok(isDesign(design));
  for (const wrong of [
    { font: "comic sans" },
    { ink: "white" },
    { background: "#000000" },
    { art: { x: 2, y: 0, size: 0.3, place: "top" } },
  ]) {
    assert.equal(isDesign({ ...design, ...wrong }), false);
  }
});

test("volumes of one series share a font", async () => {
  const other = await autoDesign({ ...book, title: "Owl Winter, Vol. 12" });
  assert.equal((await autoDesign(book)).font, other.font);
});

test("tiny placeholder pictures are not covers", async () => {
  assert.equal(await isCover(await picture(60, 40, "#fff")), false);
  assert.equal(await isCover(await picture(98, 147, "#fff")), true);
});

test("browser cloth spines and fallback text contrast match coverless CLI builds", async () => {
  assert.deepEqual(clothDesign(book), await autoDesign(book));
  assert.equal(readableTextColor("#ffffff", "#fff5db"), "#000000");
  assert.equal(readableTextColor("#111111", "#fff5db"), "#fff5db");
});
