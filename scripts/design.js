import { hash } from "node:crypto";
import { readFileSync, renameSync, unlink, writeFileSync } from "node:fs";
import sharp from "sharp";
import {
  clothDesign,
  contrast,
  hex,
  mix,
  readableTextColor,
  rgb,
  seriesNumber,
  vivid,
} from "../src/spine.js";
import { fonts } from "./fonts.js";

export { contrast, readableTextColor, rgb };

/** The main colors of a tiny copy of the cover, most common first. */
async function palette(cover) {
  const data = await sharp(cover)
    .flatten({ background: "#fff" })
    .toColourspace("srgb")
    .resize(40, 60, { fit: "fill" })
    .raw()
    .toBuffer();
  const groups = new Map();
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const group = groups.get(key) ?? { count: 0, sums: [0, 0, 0] };
    groups.set(key, group);
    group.count++;
    group.sums[0] += r;
    group.sums[1] += g;
    group.sums[2] += b;
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map(({ count, sums }) => sums.map(sum => sum / count));
}

/** Raise the number whenever palette() can give other colors. Another version of sharp counts as a change too. */
const method = `1 ${JSON.stringify(sharp.versions)}`;

/**
 * Keeps the main colors of covers in a file, so that the next build only decodes new pictures.
 * Pass colorsOf to autoDesign, and call save at the end to keep the covers of this build.
 */
export function coverColors(file) {
  // The first line is a checksum of the method and the rest. Files that are damaged or from another method are ignored.
  const sign = body => `${hash("sha256", method + body)}\n${body}`;
  let saved;
  try {
    saved = readFileSync(file, "utf8");
  } catch {} // The first build has no file
  const body = saved?.slice(saved.indexOf("\n") + 1);
  const known = saved && saved === sign(body) ? JSON.parse(body) : {};
  const used = {};

  return {
    async colorsOf(cover) {
      const picture = readFileSync(cover);
      const key = hash("sha256", picture);
      used[key] ??= known[key] ?? (await palette(picture));
      return used[key];
    },
    save() {
      const next = sign(JSON.stringify(used));
      if (next === saved) return;
      // Renaming a finished file means that a stopped build, or two at once, cannot leave half a file.
      const unfinished = `${file}.${process.pid}.tmp`;
      try {
        writeFileSync(unfinished, next);
        renameSync(unfinished, file);
      } catch {
        // Only speed is lost: the next build decodes the covers again
        unlink(unfinished, () => {});
      }
    },
  };
}

/**
 * Move a color toward white or black until it reads well on every background color.
 * When no color can do that, the backgrounds move away from it. Returns both.
 */
function readable(ink, backs, need) {
  const worst = (color, list) => Math.min(...list.map(back => contrast(color, back)));
  const [white, black] = [
    [255, 255, 255],
    [0, 0, 0],
  ];
  const end = worst(white, backs) >= worst(black, backs) ? white : black;
  const away = end === white ? black : white;
  for (let part = 0; part <= 1; part += 0.05) {
    const calmer = backs.map(back => mix(back, away, part));
    for (let push = 0; push <= 1; push += 0.1) {
      const color = mix(ink, end, push);
      if (worst(color, calmer) >= need) return { ink: color, backs: calmer };
    }
  }
  return { ink: end, backs: backs.map(() => away) };
}

/** Make sure title and author can be read, whoever made the design. */
export function legible(design) {
  const title = readable(rgb(design.ink), design.background.map(rgb), 5.5);
  const author = readable(rgb(design.author), title.backs, 4.5);
  // The backgrounds only ever move away from the ink, so the title stays readable
  return {
    ...design,
    ink: hex(title.ink),
    author: hex(author.ink),
    background: author.backs.map(hex),
  };
}

const styles = {
  fantasy: ["cinzel", "cormorant-garamond", "eb-garamond", "playfair-display"],
  "science-fiction": ["oswald", "montserrat", "josefin-sans", "bebas-neue"],
  mystery: ["anton", "bebas-neue", "oswald", "playfair-display"],
  horror: ["anton", "bebas-neue", "cinzel"],
  romance: ["playfair-display", "pacifico", "josefin-sans", "cormorant-garamond", "caveat"],
  comics: ["bangers", "anton", "montserrat", "bebas-neue", "josefin-sans"],
};
const anyStyle = [
  "eb-garamond",
  "playfair-display",
  "josefin-sans",
  "montserrat",
  "oswald",
  "cormorant-garamond",
  "bebas-neue",
];
const capitals = new Set(["anton", "bebas-neue", "cinzel", "josefin-sans", "oswald"]);

const cloth = new Set(["classics", "fantasy", "history", "poetry"]);

/**
 * An automatic spine, made without an AI assistant. Classics, fantasy, history, poetry and books without a cover get
 * a cloth binding with foil lettering. Others show their whole front cover, small, on its main color.
 * Volumes of one series look alike. A build passes colorsOf from coverColors to reuse earlier work.
 */
export async function autoDesign(book, cover, colorsOf = palette) {
  const colors = cover ? await colorsOf(cover) : [rgb(book.spineColor)];
  if (!cover || cloth.has(book.shelf)) return clothDesign(book, colors);

  const number = seriesNumber(book.title);
  const choice = styles[book.shelf] ?? anyStyle;
  const font = choice[number % choice.length];
  const back = colors[0];
  const ink = colors
    .filter(color => contrast(color, back) >= 3)
    .sort((a, b) => vivid(b) - vivid(a))[0] ?? [128, 128, 128];
  return legible({
    style: "cover",
    place: number % 2 ? "top" : "bottom",
    font,
    caps: capitals.has(font),
    ink: hex(ink),
    author: hex(ink),
    background: [hex(back)],
  });
}

const color = { type: "string", pattern: "^#[0-9a-fA-F]{6}$" };
const part = { type: "number", minimum: 0, maximum: 1 };
/** One look-alike design, as an assistant may answer it and as art/spines.json holds it. SPINES.md explains the fields. */
export const designSchema = {
  type: "object",
  additionalProperties: false,
  required: ["font", "caps", "ink", "author", "background"],
  properties: {
    font: { type: "string", enum: Object.keys(fonts) },
    caps: { type: "boolean" },
    ink: color,
    author: color,
    background: { type: "array", minItems: 1, maxItems: 2, items: color },
    split: { type: "boolean" },
    art: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y", "size", "place"],
      properties: {
        x: part,
        y: part,
        size: { ...part, minimum: 0.05 },
        place: { type: "string", enum: ["top", "middle", "bottom"] },
      },
    },
  },
};

/** Is this design from art/spines.json usable? Assistants and people make typing mistakes. */
export function isDesign(design) {
  const isPart = value => typeof value === "number" && value >= 0 && value <= 1;
  const isColor = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  const { font, ink, author, background, art } = design ?? {};
  return (
    Object.hasOwn(fonts, font) &&
    isColor(ink) &&
    isColor(author) &&
    Array.isArray(background) &&
    background.length > 0 &&
    background.every(isColor) &&
    (!art ||
      (isPart(art.x) &&
        isPart(art.y) &&
        isPart(art.size) &&
        art.size >= 0.05 &&
        ["top", "middle", "bottom"].includes(art.place)))
  );
}
