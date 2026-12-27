# Look-alike spines

A guide for the AI assistant that helps someone with their spines. The goal is a shelf like the one in `preview.png`: real spines where you can find them, and a good guess where you can't.

## Before you start

Ask before using `--lookup`. It can send ISBNs, titles, author surnames and series names to other sites. Import the books with permission for lookups or use local covers. The spine commands rebuild with the saved import settings. See [README.md](README.md). Then ask the person:

1. **Which books?** All of them, or a few first to see if they like the style. Start with a few when in doubt.
2. **Search for real spines, or only guess from the covers?** Searching looks best but is slow, and most books have no usable photo. Searching for favorites and guessing the rest is a good middle way.

Say roughly how much of their subscription or budget it could use before you do a large number. Titles and authors can be private, so tell them that searching sends those to other sites.

## 1. Look for the real spine

Search for a straight photo of the spine of the same edition. Crop it to the edges of the spine, straighten it and save it upright as a JPG, with the title running from top to bottom:

    art/spines/<id>.jpg

For either source, use the `Book Id` if present. Otherwise use the original title in lowercase with dashes as described in [README.md](README.md#setting-up-your-own). Only use a photo you are sure about. A wrong or blurry spine is worse than a guess. Stop when a site blocks you.

## 2. Guess the rest from the front cover

**With Claude Code** a command does this: `npm run spines 12` for a few, `npm run spines all` for the rest. 800 books cost about $5 at API prices.

**With another assistant** run `npm run spines sheets`. This makes `cache/sheets/001.jpg` and so on, with up to six numbered covers each. The `.json` file with the same number tells which book is which. Look at every sheet and add one design per book to `art/spines.json`, under its id:

```json
{
  "44767458": {
    "font": "cinzel",
    "caps": true,
    "ink": "#f2e6c8",
    "author": "#d9a441",
    "background": ["#1d2b3a", "#0e1620"],
    "art": { "x": 0.5, "y": 0.4, "size": 0.3, "place": "middle" }
  }
}
```

- **font** is the closest to the lettering on the cover: `bebas-neue`, `anton`, `oswald`, `montserrat`, `josefin-sans`, `inter`, `playfair-display`, `eb-garamond`, `cinzel`, `cormorant-garamond`, `caveat`, `pacifico` or `bangers`. **caps** gives all capitals.
- **ink** and **author** are the colors of the title and the author, taken from the cover.
- **background** is one or two colors from the cover. Two fade from top to bottom. Add `"split": true` for two blocks.
- **art** is a piece of the cover. `x` and `y` are its center and `size` is its width, as fractions of the cover. The lines on the sheet mark every 0.1. The piece is a little taller than it is wide. **place** is `top`, `middle` or `bottom`.

What makes a good one:

- Frame the most recognizable face, animal or object whole. Leave `art` out when there is none.
- Keep all lettering out of the art, even half a letter. This goes wrong most often.
- Give volumes of one series the same font and place, with the colors of their own cover.
- Make neighbors differ.

## 3. Look at the result

Run `npm start` and look at the shelf. Colors that are hard to read are corrected automatically. Fix art with cut-off letters. Show the person the result and ask what to change.

To restore an automatic spine, remove the book’s entry from `art/spines.json` and move any matching JPG out of `art/spines/`. Rebuild with `npm start`.
