# Open Bookshelf

Turn a Goodreads, StoryGraph or Notion export into a 3D bookshelf. Pull out a book to see its cover, click for details, or browse by year, reading status and genre. On a phone, tap once to pull a book out and again for details.

![Sample shelf with a paper lamp and a sleeping black-and-white cat](preview.png)

**You control where it lives.** Run it on your own computer or upload the finished site to your own hosting account. There is no shared service, sign-in, tracking or automatic sync. The lighting switch saves your choice of Night or Sunrise in this browser. The demo uses 48 books with sample reading statuses and dates. Your own books get spines drawn in the browser, and imports stay local unless you enable `--lookup`. The project remembers that choice when you reuse the last import.

Use **Import CSV** to try a Goodreads, StoryGraph or Notion export in the browser. The file stays on your device. Refresh the page or choose **Back to original shelf** to return to the original collection.

**All ratings** shows exact ratings and counts for the current filters. A four-star selection excludes higher ratings. Fractional ratings appear separately, and **Unrated** shows books without a score.

## Try the sample shelf

Install [Node.js 22 or newer](https://nodejs.org/) and [Git](https://git-scm.com/downloads). Open a terminal and run these commands one at a time.

```sh
git clone https://github.com/estdysfanktion/open-bookshelf.git
cd open-bookshelf
npm ci
npm start
```

Open [your bookshelf](http://127.0.0.1:4173) in a recent browser. Keep the terminal open while browsing. Press **Ctrl+C** to stop before running another command.

Prefer a download? Choose **Code → Download ZIP** on GitHub, unzip it and open a terminal in the extracted folder. Start with `npm ci`.

Press **/** or choose **Search** to browse the full library alphabetically. Type a title or author, use the arrow keys to select a book and press Enter to open its details. Escape returns to the shelf.

## Bring your books

Keep your export outside the repository. Replace the quoted example path with the path to your CSV file. You can drag the file into most terminals to paste its path.

### Goodreads (default)

Use the website. The app has no export button.

1. Sign in and open [Import and export](https://www.goodreads.com/review/import), also found in **My Books** under **Tools**.
2. Choose **Export Library**. A large library can take a few minutes.
3. Download the CSV from the link that appears.
4. From the project folder run the following command.

```sh
npm start -- "/path/to/goodreads_library_export.csv"
```

From then on, `npm start` alone rebuilds the same shelf with the saved settings, including `--lookup`. To turn lookups off, run the import again with the CSV path and omit `--lookup`. `npm run demo` shows the sample shelf again. Add `--title "My books"` to change the name at the top.

The importer expects `Title` and `Exclusive Shelf`. It also reads author, date read, page count, personal rating, binding and recognized genres from Bookshelves. See the [example export](examples/goodreads.csv).

### StoryGraph

1. Sign in on the [StoryGraph website](https://app.thestorygraph.com), open your profile menu and choose **Manage Account**.
2. Under **Manage Your Data**, choose **Export StoryGraph Library**.
3. Choose **Generate export**.
4. Download the CSV when it is ready. The link may arrive by email.
5. From the project folder run the following command.

```sh
npm start -- "/path/to/storygraph_export.csv" storygraph
```

The importer expects `Title` and `Read Status`. It also reads the first author, last date read, star rating, format, ISBN and recognized genres from Tags. StoryGraph exports have no page counts, so those spines share one thickness. See the [example export](examples/storygraph.csv).

### Add covers and genres (optional)

Goodreads and StoryGraph exports have no covers or dedicated genre column. Your Bookshelves or Tags can supply genres. For StoryGraph, add `storygraph` after the file path. Add `--lookup` to fetch both from [Open Library](https://openlibrary.org).

```sh
npm start -- "/path/to/goodreads_library_export.csv" --lookup
```

Open Library gets available ISBNs. If that search finds no cover, it can also get the title and author surname. Titles containing Japanese, Chinese or Korean characters, plus some comics and numbered books without covers, can trigger series searches on [AniList](https://anilist.co) and [MangaDex](https://mangadex.org). The shelf may show an English, alternate or romanized title and use a series cover when a volume cover is missing. Lookups never send ratings, dates, reviews or reading status.

The first run can take a few minutes. Later runs reuse results in `cache/` and can retry failed requests. Deleting that folder also clears the saved import settings. If covers are missing, `missing-covers.txt` lists the file names to use for your own pictures. Goodreads links work when the export includes a numeric `Book Id`. Open Library fills in missing genres. A manga match can override your genre.

### Notion

Open the books database as a full page. Use **••• → Export → Markdown & CSV** and unzip the download. Choose the CSV containing the books. An ordinary page of text needs to be converted to a database first. [Notion export guide](https://www.notion.com/help/export-your-content)

```sh
npm start -- "/path/to/books.csv" notion
```

Only `Name` or `Title` is required. Rename columns in a copy of the CSV to match the [Notion example](examples/notion.csv) if needed.

| Optional column | Example |
| --- | --- |
| Author | Mira Vale |
| Status | Read, Reading, On Hold, Want to Read or Did Not Finish |
| Finished | 2025-03-08 or just 2025 |
| Pages | 314 |
| Rating | 4 |
| Genre | Fantasy |
| Type | Book, Manga or Audiobook |
| ISBN | 9780441172719 |

If the same book is listed more than once, the shelf prefers Read, followed by Reading, followed by all other statuses. Within each group, a rated copy wins, then the latest finish date. Books finished in different years count as rereads and stay.

For all sources, recognized genres are classics, fantasy, mystery, science-fiction, history, poetry, memoir, romance, horror, comics and fiction. The first match wins. Tags or formats such as manga, manhwa, manhua, webtoon or web comic set the type to Manga unless the format indicates audio. Other labels are discarded. Unknown reading statuses become Want to Read. Missing status with a finish year counts as Read.

## How I made mine

This is my take on an idea I saw on X (see [Credits](#credits)). It's one way to do it, so treat it as a starting point and change whatever you like.

The artwork in the demo took more work than the code might suggest.

- **Front covers** came from public sources, mostly Open Library, Apple Books, Amazon and Google Books.
- **33 of the 48 spines** are photos of real books found online, cropped and straightened one by one.
- **The other 15 spines** were designed with AI because I couldn't find a usable photo. For most of them it looked at the front cover and picked matching fonts, colors and details, and a script drew the result. They won't match the printed books.
- **The code** was written with AI coding agents too.

Good spine photos are hard to find, so expect gaps. **Your own import won't look like the demo straight away.** The first time you run `npm start` interactively with covers for your books, it asks about spines unless you already have `art/spines.json`.

### Setting up your own

1. Import your CSV with `--lookup`. The covers make the biggest difference, and the spines take their colors from them.
2. Fill the gaps from `missing-covers.txt` and replace any cover you don't like.
3. Choose your spines (below), or photograph your own books straight on in even light and crop to the edges.

To add artwork, make a folder called `art` in the project and save JPG pictures there. Your pictures replace looked-up ones and stay when you rebuild.

```
art/covers/44767458.jpg
art/spines/44767458.jpg
```

For Goodreads and Notion, a nonempty `Book Id` can contain only letters, numbers, underscores and hyphens. Other characters stop the import. If you see `Invalid Book Id`, correct the ID or clear that cell in a copy of the CSV.

Use the ID exactly as written for the JPG filename, including capitalization. If the ID is blank or missing, lowercase the original title, replace each run of characters other than letters and digits with a dash and trim outer dashes, as in `winter-atlas.jpg`.

### Choose your spines

**Look-alike** • The closest to the preview. An AI assistant looks for a photo of the real spine. When there is none, it makes its best guess from the front cover: similar lettering, matching colors and often a piece of the artwork. Open an assistant that can work with files on your computer, such as Claude Code, Codex or Gemini CLI, in the project folder and tell it:

> Read SPINES.md and make look-alike spines for my books.

It uses your own subscription and sends covers and titles to that assistant. With Claude Code, `npm run spines` shows instructions. Run `npm run spines 12` to guess up to 12 spines from covers or `npm run spines all` for all remaining eligible books.

**Automatic** • Free, instant and the default. Classics, fantasy, history and poetry get a cloth binding with gold or silver lettering. Other books show their whole front cover in small on a matching color. Books without a cover get cloth too.

You can mix them. Any book without a look-alike keeps its automatic spine.

Covers belong to their publishers and artists. Check that you're comfortable with that before putting them on a public site.

## Choose where to keep it

**Only on your computer** • Use the start command above. It listens only on your computer. Each run replaces the shelf in `dist/`. Your original CSV stays untouched.

**On your own website** • Run one of these commands to build a folder called `dist` without starting the local viewer. Use `npm run build` alone to reuse the last import settings. With an explicit CSV path, include `--lookup` to keep downloaded covers and inferred genres, even if they are cached.

```sh
npm run build -- "/path/to/goodreads_library_export.csv"
npm run build -- "/path/to/storygraph_export.csv" storygraph
npm run build -- "/path/to/books.csv" notion
```

**Check `dist/data/books.json` before sharing.** Anyone who can access the site can download the entire file, including titles, authors, ratings, completion years and reading status. The filenames of custom covers and spines can also reveal book IDs or original titles. Remove sensitive rows or columns from a copy of your CSV and rebuild if needed. Reviews, notes, account identifiers and page links have no dedicated import fields. Check for personal text inside the fields you keep.

After a successful build, choose one option.

Count the files in `dist` before choosing a host. Each separate cover and spine photo adds a file.

- **[Netlify Drop](https://app.netlify.com/drop)** • Sign in to your account and drag the `dist` folder into the upload area.
- **[Cloudflare Pages](https://developers.cloudflare.com/pages/get-started/direct-upload/)** • In your own dashboard, create a Pages project with Direct Upload and upload `dist`. The dashboard takes up to 1,000 files. For more, or to update with one command, use the terminal. The first two commands are only needed once.

  ```sh
  npx wrangler login
  npx wrangler pages project create my-bookshelf --production-branch main --force
  npx wrangler pages deploy dist --project-name my-bookshelf --branch main
  ```
- **Your existing web server** • Copy the contents of `dist` into a folder served by your web server. Keep the `data` folder alongside `index.html`.

Upload only the finished site. Never upload the original CSV or the whole project. The page asks search engines to stay away, but anyone with the link can open it. To update the shelf, export again, rebuild and replace the files on your host. To remove an online copy, delete it through that host. Deleting your local folder leaves the hosted copy in place.

## Development

Run `npm test` to check the importers and spine designs. Edit the viewer in `src/` and restart to rebuild. Generated files, CSV exports outside the three sample paths and ZIP archives are ignored by Git. Use made-up data in bug reports. The sample book artwork in `examples/demo` and the screenshot belong to their respective rights holders and are excluded from the code license.

## Credits

[This post by @numenorrean on X](https://x.com/numenorrean/status/2136405428468932627) inspired Open Bookshelf. Digital shelves have a long history. [Delicious Monster’s Delicious Library](https://www.wired.com/2004/10/swiss-cheese-pl/) was showing collections on virtual shelves in 2004.

Built with [Three.js](https://threejs.org/) and [CSV Parse](https://csv.js.org/parse/). Spine fonts come from [Fontsource](https://fontsource.org/). The build includes the licenses of Three.js and the fonts.

[MIT license](LICENSE)
