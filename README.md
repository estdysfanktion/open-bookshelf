# Open Bookshelf

Turn a Goodreads or Notion export into a 3D bookshelf. Pull out a book to see its cover, click for details, or browse by year, reading status and genre. On a phone, tap once to pull a book out and again for details.

![Sample shelf with a paper lamp and a sleeping black-and-white cat](preview.png)

**You control where it lives.** Run it on your own computer or upload the finished site to your own hosting account. There is no shared service, sign-in, tracking or automatic sync. The lighting switch saves your choice of Night or Sunrise in this browser. The demo uses 48 books with sample reading statuses and dates. Your CSV imports use locally drawn lettering and never send book titles to an artwork service.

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

The importer expects `Title` and `Exclusive Shelf`. It also reads author, date read, page count, personal rating, binding and recognized genres from Bookshelves. See the [example export](examples/goodreads.csv).

### Notion

Open the books database as a full page. Use **••• → Export → Markdown & CSV** and unzip the download. Choose the CSV containing the books. An ordinary page of text needs to be converted to a database first. [Notion export guide](https://www.notion.com/help/export-your-content)

```sh
npm start -- "/path/to/books.csv" notion
```

Only `Name` or `Title` is required. Rename columns in a copy of the CSV to match the [Notion example](examples/notion.csv) if needed.

| Optional column | Example |
| --- | --- |
| Author | Mira Vale |
| Status | Read, Reading, On Hold or Want to Read |
| Finished | 2025-03-08 or just 2025 |
| Pages | 314 |
| Rating | 4 |
| Genre | Fantasy |
| Type | Book, Manga or Audiobook |

For both sources, recognized genres are classics, fantasy, mystery, science-fiction, history, poetry and memoir. The first match wins. Other labels are discarded. Unknown reading statuses become Want to Read. Missing status with a finish year counts as Read.

## Choose where to keep it

**Only on your computer** • Use the start command above. It listens only on your computer. Each run replaces the shelf in `dist/`. Running `npm start` without a file restores the demo. Your original CSV stays untouched.

**On your own website** • Run one of these commands to build a folder called `dist` without starting the local viewer.

```sh
npm run build -- "/path/to/goodreads_library_export.csv"
npm run build -- "/path/to/books.csv" notion
```

**Check `dist/data/books.json` before sharing.** Anyone who can access the site can download the entire file, including titles, authors, ratings, completion years and reading status. Remove sensitive rows or columns from a copy of your CSV and rebuild if needed. Reviews, notes, account identifiers and page links have no dedicated import fields. Check for personal text inside the fields you keep.

After a successful build, choose one option.

- **[Netlify Drop](https://app.netlify.com/drop)** • Sign in to your account and drag the `dist` folder into the upload area.
- **[Cloudflare Pages](https://developers.cloudflare.com/pages/get-started/direct-upload/)** • In your own dashboard, create a Pages project with Direct Upload and upload `dist`.
- **Your existing web server** • Copy the contents of `dist` into a folder served by your web server. Keep the `data` folder alongside `index.html`.

Upload only the finished site. Never upload the original CSV or the whole project. To update the shelf, export again, rebuild and replace the files on your host. To remove an online copy, delete it through that host. Deleting your local folder leaves the hosted copy in place.

## Development

Run `npm test` to check the importers. Edit the viewer in `src/` and restart to rebuild. Generated files, CSV exports outside the two sample paths and ZIP archives are ignored by Git. Use made-up data in bug reports. The sample book artwork in `examples/demo` and the screenshot belong to their respective rights holders and are excluded from the code license.

## Credits

[This post by @numenorrean on X](https://x.com/numenorrean/status/2136405428468932627) inspired Open Bookshelf. Digital shelves have a long history. [Delicious Monster’s Delicious Library](https://www.wired.com/2004/10/swiss-cheese-pl/) was showing collections on virtual shelves in 2004. The origin of the recent social media trend is unclear.

Built with [Three.js](https://threejs.org/) and [CSV Parse](https://csv.js.org/parse/). The build includes the Three.js license.

[MIT license](LICENSE)
