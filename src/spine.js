// Draws a book spine from its design. Automatic designs come from clothDesign or scripts/design.js and have a style: "cloth" or "cover".
// Look-alike designs come from art/spines.json: colors, lettering and often a piece of the cover.
import { searchKey } from "./search.js?v=6";

/** @param {number[]} color */
const luminance = color => {
  const [r, g, b] = color.map(value =>
    value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/**
 * @param {number[]} a
 * @param {number[]} b
 */
export const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};
/** @param {string} value */
export const rgb = value => [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16));
/** @param {number[]} color */
export const hex = color =>
  `#${color.map(value => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
/**
 * @param {number[]} a
 * @param {number[]} b
 * @param {number} part
 */
export const mix = (a, b, part) => a.map((value, i) => value + (b[i] - value) * part);
/** @param {number[]} color */
export const vivid = color => Math.max(...color) - Math.min(...color);

const foils = [
  [226, 190, 112],
  [222, 222, 216],
]; // Gold and silver

/**
 * Stable hash of a book's series so volumes of one series share binding and lettering.
 * @param {string} title
 */
export function seriesNumber(title) {
  const base =
    title.match(/\(([^()]*?),? #/)?.[1] ?? title.replace(/[\s,]*(?:vol\S* *)?\d.*$/i, "");
  const series = searchKey(base)
    .replaceAll("×", " x ")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
  return [...series].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 7);
}

/**
 * Automatic cloth binding with foil lettering, usable offline without cover images.
 * @param {{ title: string, spineColor: string }} book
 * @param {number[][]} [colors]
 */
export function clothDesign(book, colors = [rgb(book.spineColor)]) {
  const number = seriesNumber(book.title);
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

/**
 * Pick readable fallback text color for a spine/card background.
 * @param {string} spineColor
 * @param {string} textColor
 */
export function readableTextColor(spineColor, textColor) {
  const background = rgb(spineColor);
  if (contrast(background, rgb(textColor)) >= 4.5) return textColor;
  return contrast(background, [0, 0, 0]) >= 4.5 ? "#000000" : "#ffffff";
}

/** Split at the space that gives the most even halves. */
function twoLines(text) {
  const cuts = [...text.matchAll(/ /g)].map(match => match.index);
  if (!cuts.length) return [text];
  const cut = cuts.reduce((best, at) =>
    Math.abs(text.length / 2 - at) < Math.abs(text.length / 2 - best) ? at : best,
  );
  return [text.slice(0, cut), text.slice(cut + 1)];
}

/** The largest setting of the text that fits, in one or two lines. */
function fit(pen, text, fontAt, length, breadth, biggest) {
  let best;
  for (const lines of [[text], twoLines(text)]) {
    pen.font = fontAt(100);
    const boxes = lines.map(line => pen.measureText(line));
    const wide = Math.max(...boxes.map(box => box.width)) / 100;
    const up = Math.max(...boxes.map(box => box.actualBoundingBoxAscent)) / 100;
    const down = Math.max(...boxes.map(box => box.actualBoundingBoxDescent)) / 100;
    const tall = (up + down) * lines.length + 0.12 * (lines.length - 1);
    const size = Math.min(length / wide, breadth / tall, biggest);
    // Two lines only when the letters get clearly bigger
    if (!best || size > best.size * 1.15)
      best = {
        size,
        lines,
        up: up * size,
        step: (up + down + 0.12) * size,
        length: wide * size,
        tall: tall * size,
        font: fontAt(size),
      };
  }
  return best;
}

/** The font for this design. Letters it lacks, such as Japanese, come from the next font in the list. */
const fontOf = design => size => `${size}px "spine-${design.font}", "spine-inter", sans-serif`;

const wording = ({ spineTitle, spineAuthor, spine }) =>
  [spineTitle, spineAuthor].map(text => (spine.caps ? text.toUpperCase() : text));

const loadImage = src =>
  new Promise(done => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => done();
    image.src = src;
  });

/** Load what the drawing needs. Without the font or picture the spine is still drawn, only plainer. */
export async function spineParts(book) {
  const { spine, coverImage } = book;
  const [cover] = await Promise.all([
    (spine.art || spine.style === "cover") && coverImage ? loadImage(coverImage) : undefined,
    document.fonts.load(fontOf(spine)(40), wording(book).join(" ")).catch(() => {}),
  ]);
  return cover;
}

/** Darker toward both edges, like light falling on a rounded spine. */
function shade(pen, w, h) {
  const light = pen.createLinearGradient(0, 0, w, 0);
  for (const [at, dark] of [
    [0, 0.19],
    [0.2, 0.05],
    [0.45, 0],
    [0.8, 0.01],
    [1, 0.05],
  ])
    light.addColorStop(at, `rgba(0,0,0,${dark})`);
  pen.fillStyle = light;
  pen.fillRect(0, 0, w, h);
}

/** Text runs from top to bottom. y is where it starts. */
function write(pen, block, w, y, color) {
  pen.save();
  pen.translate(w / 2, y + block.length / 2);
  pen.rotate(Math.PI / 2);
  pen.font = block.font;
  pen.fillStyle = color;
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  block.lines.forEach((line, i) =>
    pen.fillText(line, 0, -block.tall / 2 + block.up + i * block.step),
  );
  pen.restore();
}

/** Woven cloth with foil lines, and raised bands or diamonds on some bindings. */
function drawCloth(pen, { ink, binding }, w, h) {
  for (let y = 0; y < h; y += 0.7) {
    pen.fillStyle =
      Math.round(y / 0.7) % 2
        ? `rgba(255,255,255,${0.12 * Math.random()})`
        : `rgba(0,0,0,${0.14 * Math.random()})`;
    pen.fillRect(0, y, w, 0.35);
  }
  for (let x = 0; x < w; x += 0.7) {
    pen.fillStyle = `rgba(0,0,0,${0.14 * Math.random()})`;
    pen.fillRect(x, 0, 0.35, h);
  }
  for (const [end, inward] of [
    [0, 1],
    [h, -1],
  ]) {
    const line = (at, thick) => pen.fillRect(0, end + inward * at * h - thick / 2, w, thick);
    pen.fillStyle = ink;
    line(0.05, 1.4);
    line(0.062, 0.5);
    if (binding === 0) {
      line(0.13, 0.6);
      pen.save();
      pen.translate(w / 2, end + inward * h * 0.096);
      pen.rotate(Math.PI / 4);
      pen.fillRect(-w * 0.08, -w * 0.08, w * 0.16, w * 0.16);
      pen.restore();
    } else if (binding === 2) {
      const y = end + inward * h * 0.13;
      const band = pen.createLinearGradient(0, y - 4, 0, y + 5);
      for (const [at, tone] of [
        [0, "rgba(255,255,255,0)"],
        [0.35, "rgba(255,255,255,.3)"],
        [1, "rgba(0,0,0,.5)"],
      ])
        band.addColorStop(at, tone);
      pen.fillStyle = band;
      pen.fillRect(0, y - 4, w, 9);
    }
  }
}

/** An automatic spine: a cloth binding, or the whole front cover in small. */
function drawAutomatic(pen, book, cover, w, h) {
  const { spine } = book;
  const [title, author] = wording(book);
  pen.fillStyle = spine.background[0];
  pen.fillRect(0, 0, w, h);
  let [top, bottom] = [h * 0.045, h * 0.955];
  if (spine.style === "cloth") {
    drawCloth(pen, spine, w, h);
    const edge = spine.binding === 1 ? 0.09 : 0.16;
    [top, bottom] = [h * edge, h * (1 - edge)];
  } else if (cover) {
    const scale = Math.min((w * 0.8) / cover.width, (h * 0.26) / cover.height);
    const [cw, ch] = [cover.width * scale, cover.height * scale];
    const y = spine.place === "top" ? h * 0.035 : h * 0.965 - ch;
    pen.fillStyle = "rgba(0,0,0,.3)";
    pen.fillRect((w - cw) / 2 + 0.8, y + 1, cw, ch);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(cover, (w - cw) / 2, y, cw, ch);
    if (spine.place === "top") top = y + ch + h * 0.03;
    else bottom = y - h * 0.03;
  }
  const room = bottom - top;
  const second = author && fit(pen, author, fontOf(spine), room * 0.3, w * 0.5, w * 0.3);
  const first = fit(
    pen,
    title,
    fontOf(spine),
    room - (second ? second.length + room * 0.06 : 0),
    w * 0.7,
    w * 0.56,
  );
  write(pen, first, w, top, spine.ink);
  if (second) write(pen, second, w, bottom - second.length, spine.author);
  shade(pen, w, h);
}

export function drawSpine(pen, book, cover, w, h) {
  if (book.spine.style) return drawAutomatic(pen, book, cover, w, h);
  const { spine } = book;
  const [title, author] = wording(book);
  const margin = h * 0.045;
  const gap = h * 0.035;
  const place = cover && w >= 16 ? spine.art.place : undefined;
  const artHeight = place ? Math.min(w * 1.15, h * 0.22) : 0;
  const room = h - 2 * margin - gap - artHeight - (place === "middle" ? gap : 0);
  const second = author && fit(pen, author, fontOf(spine), room * 0.36, w * 0.6, w * 0.34);
  const first = fit(
    pen,
    title,
    fontOf(spine),
    room - (second ? second.length : 0),
    w * 0.74,
    w * 0.62,
  );
  const top = margin + (place === "top" ? artHeight : 0);
  const bottom = h - margin - (place === "bottom" ? artHeight : 0);
  const middle = (top + first.length + bottom - (second ? second.length : 0)) / 2;

  const colors = spine.background;
  pen.fillStyle = colors[0];
  if (colors.length > 1 && !spine.split) {
    const fade = pen.createLinearGradient(0, 0, 0, h);
    colors.forEach((color, i) => fade.addColorStop(i / (colors.length - 1), color));
    pen.fillStyle = fade;
  }
  pen.fillRect(0, 0, w, h);
  if (spine.split && colors[1]) {
    pen.fillStyle = colors[1];
    pen.fillRect(0, middle, w, h - middle);
  }
  if (place) {
    const { x, y, size } = spine.art;
    const scale = Math.min(1, cover.height / ((size * cover.width * artHeight) / w));
    const [cw, ch] = [size * cover.width * scale, (size * cover.width * scale * artHeight) / w];
    const within = (center, piece, whole) =>
      Math.min(Math.max(center * whole - piece / 2, 0), whole - piece);
    pen.drawImage(
      cover,
      within(x, cw, cover.width),
      within(y, ch, cover.height),
      cw,
      ch,
      0,
      { top: 0, middle: middle - artHeight / 2, bottom: h - artHeight }[place],
      w,
      artHeight,
    );
  }
  shade(pen, w, h);
  write(pen, first, w, top, spine.ink);
  if (second) write(pen, second, w, bottom - second.length, spine.author);
}
