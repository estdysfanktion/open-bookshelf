# Open Bookshelf

Turn a Goodreads or Notion export into a 3D bookshelf. Pull out a book to see its cover, click for details, or browse by year, reading status and genre. On a phone, tap once to pull a book out and again for details.

![Sample shelf with a paper lamp and a sleeping black-and-white cat](preview.png)

**You control where it lives.** Run it on your own computer or upload the finished site to your own hosting account. There is no shared service, sign-in, tracking or automatic sync. The lighting switch saves your choice of Night or Sunrise in this browser. The demo uses 48 books with sample reading statuses and dates. Your own books get spines drawn in the browser, and an import sends nothing to an outside service unless you add `--lookup`.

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

1. Open [Goodreads Import/Export](https://www.goodreads.com/review/import) while signed in.
2. Choose **Export Library** and download the CSV when it is ready.
3. From the project folder run the following command.

```sh
npm start -- "/path/to/goodreads_library_export.csv"
```

From then on, `npm start` alone rebuilds the same shelf. `npm run demo` shows the sample shelf again. Add `--title "My books"` to change the name at the top.

The importer expects `Title` and `Exclusive Shelf`. It also reads author, date read, page count, personal rating, binding and recognized genres from Bookshelves. See the [example export](examples/goodreads.csv).

### Add covers and genres (optional)

Goodreads exports contain no covers and no genres. Add `--lookup` to fetch both from [Open Library](https://openlibrary.org).

```sh
npm start -- "/path/to/goodreads_library_export.csv" --lookup
```

This sends each book's ISBN to Open Library. Books without a match are searched by title and author surname. Manga and manhwa are also searched by series name on [AniList](https://anilist.co) and [MangaDex](https://mangadex.org), and Japanese and Korean titles are replaced by the English ones. A volume without its own cover gets the cover of the series. Ratings, dates, reviews and reading status stay on your computer. Without `--lookup` nothing is sent.

The first run can take a few minutes. Results are saved in `cache/`, so later runs only ask about new books. Delete that folder to start over. Books without a cover are listed in `missing-covers.txt`, with the file name to save a picture under and a link to the book on Goodreads. Genres are a best guess. Your own Goodreads shelves win when they match a genre.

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

If the same book is listed more than once, the shelf shows one copy: a finished one first, then a rated one, then the latest. Books finished in different years count as rereads and stay.

For both sources, recognized genres are classics, fantasy, mystery, science-fiction, history, poetry, memoir, romance, horror, comics and fiction. The first match wins. Shelves or bindings named manga, manhwa or webtoon set the type to Manga. Other labels are discarded. Unknown reading statuses become Want to Read. Missing status with a finish year counts as Read.

## How I made mine

This is my take on an idea I saw on X (see [Credits](#credits)). It's one way to do it, so treat it as a starting point and change whatever you like.

The artwork in the demo took more work than the code might suggest.

- **Front covers** came from public sources, mostly Open Library, Apple Books, Amazon and Google Books.
- **33 of the 48 spines** are photos of real books found online, cropped and straightened one by one.
- **The other 15 spines** were designed with AI because I couldn't find a usable photo. For most of them it looked at the front cover and picked matching fonts, colors and details, and a script drew the result. They won't match the printed books.
- **The code** was written with AI coding agents too.

Good spine photos are hard to find, so expect gaps. **Your own import won't look like the demo straight away.** After the first import with `--lookup` you choose how the spines should look.

### Setting up your own

1. Import your CSV with `--lookup`. The covers make the biggest difference, and the spines take their colors from them.
2. Fill the gaps from `missing-covers.txt` and replace any cover you don't like.
3. Choose your spines (below), or photograph your own books straight on in even light and crop to the edges.

To add artwork, make a folder called `art` in the project and save JPG pictures there. Your pictures replace looked-up ones and stay when you rebuild.

```
art/covers/44767458.jpg
art/spines/44767458.jpg
```

The number is the `Book Id` from your Goodreads export. For Notion, use the title in lowercase with dashes, such as `winter-atlas.jpg`. If you use an AI coding agent, this is a good job to hand over.

### Choose your spines

**Look-alike** • The closest to the preview. An AI assistant looks for a photo of the real spine. When there is none, it makes its best guess from the front cover: similar lettering, matching colors and often a piece of the artwork. Open an assistant that can work with files on your computer, such as Claude Code, Codex or Gemini CLI, in the project folder and tell it:

> Read SPINES.md and make look-alike spines for my books.

It uses your own subscription and sends covers and titles to that assistant. With Claude Code you can also run `npm run spines` yourself. That only does the guessing from covers.

**Automatic** • Free, instant and the default. Classics, fantasy, history and poetry get a cloth binding with gold or silver lettering. Other books show their whole front cover in small on a matching color. Books without a cover get cloth too.

You can mix them. Any book without a look-alike keeps its automatic spine.

Covers belong to their publishers and artists. Check that you're comfortable with that before putting them on a public site.

## Choose where to keep it

**Only on your computer** • Use the start command above. It listens only on your computer. Each run replaces the shelf in `dist/`. Your original CSV stays untouched.

**On your own website** • Run one of these commands to build a folder called `dist` without starting the local viewer.

```sh
npm run build -- "/path/to/goodreads_library_export.csv"
npm run build -- "/path/to/books.csv" notion
```

**Check `dist/data/books.json` before sharing.** Anyone who can access the site can download the entire file, including titles, authors, ratings, completion years and reading status. Remove sensitive rows or columns from a copy of your CSV and rebuild if needed. Reviews, notes, account identifiers and page links have no dedicated import fields. Check for personal text inside the fields you keep.

After a successful build, choose one option.

A shelf of 800 books has about 900 files.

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

Run `npm test` to check the importers and spine designs. Edit the viewer in `src/` and restart to rebuild. Generated files, CSV exports outside the two sample paths and ZIP archives are ignored by Git. Use made-up data in bug reports. The sample book artwork in `examples/demo` and the screenshot belong to their respective rights holders and are excluded from the code license.

## Credits

[This post by @numenorrean on X](https://x.com/numenorrean/status/2136405428468932627) inspired Open Bookshelf. Digital shelves have a long history. [Delicious Monster’s Delicious Library](https://www.wired.com/2004/10/swiss-cheese-pl/) was showing collections on virtual shelves in 2004.

Built with [Three.js](https://threejs.org/) and [CSV Parse](https://csv.js.org/parse/). Spine fonts come from [Fontsource](https://fontsource.org/). The build includes the licenses of Three.js and the fonts.

[MIT license](LICENSE)
