import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** Spine fonts: name in the design, then the weight to use. */
export const fonts = {
  "bebas-neue": 400,
  anton: 400,
  oswald: 600,
  montserrat: 700,
  "josefin-sans": 600,
  inter: 700,
  "playfair-display": 700,
  "eb-garamond": 600,
  cinzel: 700,
  "cormorant-garamond": 700,
  caveat: 700,
  pacifico: 400,
  bangers: 400,
};

/** Copy the fonts into the site, so visitors need no font service. The browser only downloads the ones it draws with. */
export function copyFonts(folder) {
  mkdirSync(folder, { recursive: true });
  let css = "";
  for (const [name, weight] of Object.entries(fonts)) {
    const from = `node_modules/@fontsource/${name}/`;
    css += readFileSync(`${from}${weight}.css`, "utf8")
      .replace(/font-family: '[^']*'/g, `font-family: 'spine-${name}'`)
      .replace(/, url\([^)]*\.woff\) format\('woff'\)/g, "")
      .replace(/url\(\.\/files\/([^)]*)\)/g, (_, file) => {
        copyFileSync(`${from}files/${file}`, folder + file);
        return `url(${file})`;
      });
    copyFileSync(from + "LICENSE", `${folder}${name}-LICENSE.txt`);
  }
  writeFileSync(folder + "fonts.css", css);
}
