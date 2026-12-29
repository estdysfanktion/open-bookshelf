import sharp from "sharp";
import { fonts } from "./fonts.js";
import { plain } from "./lookup.js";

const luminance = color => {
  const [r, g, b] = color.map(value =>
    value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
export const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const hex = color =>
  "#" + color.map(value => Math.round(value).toString(16).padStart(2, "0")).join("");
const mix = (a, b, part) => a.map((value, i) => value + (b[i] - value) * part);

/** Colors of a tiny copy of the cover. */
async function pixels(cover, width, height) {
  const data = await sharp(cover)
    .flatten({ background: "#fff" })
    .toColourspace("srgb")
    .resize(width, height, { fit: "fill" })
    .raw()
    .toBuffer();
  return Array.from({ length: width * height }, (_, i) => [...data.subarray(i * 3, i * 3 + 3)]);
}

/** The main colors of a cover, most common first. */
async function palette(cover) {
  const groups = Map.groupBy(await pixels(cover, 40, 60), color =>
    color.map(value => value >> 5).join(),
  );
  return [...groups.values()]
    .sort((a, b) => b.length - a.length)
    .slice(0, 12)
    .map(group =>
      [0, 1, 2].map(i => group.reduce((sum, color) => sum + color[i], 0) / group.length),
    );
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
const foils = [
  [226, 190, 112],
  [222, 222, 216],
]; // Gold and silver
const vivid = color => Math.max(...color) - Math.min(...color);

/**
 * An automatic spine, made without an AI assistant. Classics, fantasy, history, poetry and books without a cover get
 * a cloth binding with foil lettering. Others show their whole front cover, small, on its main color.
 * Volumes of one series look alike.
 */
export async function autoDesign(book, cover) {
  const series = plain(
    book.title.match(/\(([^()]*?),? #/)?.[1] ?? book.title.replace(/[\s,]*(?:vol\S* *)?\d.*$/i, ""),
  );
  const number = [...series].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) >>> 0, 7);
  const colors = cover ? await palette(cover) : [rgb(book.spineColor)];

  if (!cover || cloth.has(book.shelf)) {
    const binding = number % 3;
    const foil = foils[number % 2];
    let back = colors.slice(0, 8).sort((a, b) => vivid(b) - vivid(a))[0];
    while (contrast(foil, back) < 5.5) back = mix(back, [10, 10, 14], 0.1);
    const font = ["eb-garamond", "cinzel", "playfair-display"][binding];
    return {
      style: "cloth",
      binding,
      font,
      caps: font === "cinzel",
      ink: hex(foil),
      author: hex(foil),
      background: [hex(back)],
    };
  }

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
