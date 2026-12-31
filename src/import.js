const colors = [
  "#29463c",
  "#8c3941",
  "#24456a",
  "#583954",
  "#a34f2b",
  "#253342",
  "#22645f",
  "#704824",
];
const genres = [
  "classics",
  "fantasy",
  "mystery",
  "science-fiction",
  "history",
  "poetry",
  "memoir",
  "romance",
  "horror",
  "comics",
  "fiction",
];

/** @param {string} value */
function statusOf(value) {
  switch (value.toLowerCase()) {
    case "read":
    case "finished":
    case "done":
      return "Read";
    case "currently-reading":
    case "reading":
    case "in progress":
      return "Reading";
    case "on hold":
    case "paused":
    case "on-hold":
      return "On Hold";
    case "did-not-finish":
    case "did not finish":
    case "dnf":
    case "abandoned":
      return "Did Not Finish";
    default:
      return "Want to Read";
  }
}

/**
 * The title as printed on a spine: no series in brackets, and no subtitle if that makes it very long.
 * @param {string} title
 */
export function spineTitleOf(title) {
  const short =
    unbracketVolumes(title)
      .replace(/\s*(\([^()]*(\([^()]*\))?[^()]*\)|\[[^[\]]*\])/g, "")
      .replace(/ +/g, " ")
      .trim() || title;
  return short.length > 40 && short.lastIndexOf(": ") > 0
    ? short.slice(0, short.lastIndexOf(": "))
    : short;
}

/**
 * Keep standalone volume numbers like (9) or [Vol. 9] when removing series notes.
 * @param {string} title
 */
export function unbracketVolumes(title) {
  return title.replace(/[([]\s*(?:vol(?:ume)?\.?|#)?\s*(\d+)\s*[)\]]/gi, " $1 ");
}

/**
 * Decode CSV bytes as UTF-8, falling back to Windows-1252 for spreadsheet exports.
 * @param {string | ArrayBuffer | ArrayBufferView} csv
 */
function decodeCsv(csv) {
  if (typeof csv === "string") return csv;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(csv);
  } catch {
    return new TextDecoder("windows-1252").decode(csv);
  }
}

/**
 * Keep one copy when a library lists several editions of a book. A finished copy wins, then a rated one, then the latest.
 * Copies finished in different years are rereads and all stay.
 * @template {{ title: string, author: string, status: string, yearCompleted?: string, rating?: number }} T
 * @param {{ date: string, book: T }[]} entries
 * @returns {T[]}
 */
function withoutDuplicates(entries) {
  /** @type {{ date: string, book: T }[]} */
  const kept = [];
  /** @type {Map<string, number[]>} */
  const byTitleAndAuthor = new Map();
  for (const entry of entries) {
    const { book } = entry;
    const title = unbracketVolumes(book.title).replace(/\s*\([^()]*\)/g, "");
    const key = `${title}|${book.author}`
      .normalize("NFC")
      .toLowerCase()
      .replaceAll("×", " x ")
      .replace(/\bvol(ume)?\b/g, "")
      .replace(/[^\p{L}\p{N}\p{M}|]+/gu, " ")
      .replace(/ ?\| ?/, "|");
    const indices = byTitleAndAuthor.get(key);
    // A replacement can change the year, so check the current copies in their original order.
    const index = indices?.find(i => {
      const year = kept[i].book.yearCompleted;
      return !year || !book.yearCompleted || year === book.yearCompleted;
    });
    if (index === undefined) {
      if (indices) indices.push(kept.length);
      else byTitleAndAuthor.set(key, [kept.length]);
      kept.push(entry);
      continue;
    }
    const worth = (/** @type {{ book: T, date: string }} */ { book, date }) => [
      ["Reading", "Read"].indexOf(book.status),
      book.rating ? 1 : 0,
      Date.parse(date) || 0,
    ];
    const [now, before] = [worth(entry), worth(kept[index])];
    const differs = now.findIndex((value, i) => value !== before[i]);
    if (differs >= 0 && now[differs] > before[differs]) kept[index] = entry;
  }
  return kept.map(({ book }) => book);
}

/**
 * Build an `importBooks` function backed by either Node's `csv-parse/sync` or its browser ESM build.
 * @param {{ parse: Function, CsvError: new (...args: any[]) => Error }} parser
 */
export function createImporter({ parse, CsvError }) {
  /**
   * @param {string | ArrayBuffer | ArrayBufferView} csv
   * @param {string} [source]
   */
  function importBooks(csv, source = "goodreads") {
    const notion = source === "notion";
    const storygraph = source === "storygraph";
    if (!notion && !storygraph && source !== "goodreads")
      throw Error("Choose goodreads, storygraph or notion.");
    const statusKey = notion ? "status" : storygraph ? "read status" : "exclusive shelf";
    const text = decodeCsv(csv);
    // A separator in a private column name can make both interpretations look valid.
    /** @param {string} delimiter */
    function matchesHeader(delimiter) {
      try {
        /** @type {string[][]} */
        const [header] = parse(text, { bom: true, skip_empty_lines: true, delimiter, to: 1 });
        const keys = header?.map(key => key.trim().toLowerCase()) ?? [];
        // A single Name or Title column gives no evidence of a delimiter.
        if (keys.length < 2) return false;
        return notion
          ? keys.includes("name") || keys.includes("title")
          : keys.includes("title") && keys.includes(statusKey);
      } catch (error) {
        if (!(error instanceof CsvError)) throw error;
        return false;
      }
    }
    const semicolon = text.includes(";") && matchesHeader(";");
    if (semicolon && matchesHeader(",")) {
      throw Error("Ambiguous CSV headers. Quote column names containing commas or semicolons.");
    }
    const delimiter = semicolon ? ";" : ",";
    /** @type {Record<string, string>[]} */
    let rows;
    try {
      rows = parse(text, {
        bom: true,
        skip_empty_lines: true,
        delimiter,
        columns: (/** @type {string[]} */ headers) => headers.map(key => key.trim().toLowerCase()),
      });
    } catch (error) {
      if (!(error instanceof CsvError)) throw error;
      /** @type {any} */
      const csvError = error;
      // Some spreadsheets leave the quotes in ="012345678X" unescaped.
      if (
        csvError.code === "INVALID_OPENING_QUOTE" &&
        "field" in csvError &&
        csvError.field === "=" &&
        (csvError.column === "isbn" || csvError.column === "isbn13")
      ) {
        const formula = new RegExp(`(^|${delimiter})="([0-9Xx-]*)"(?=${delimiter}|$)`, "gm");
        const cleaned = text.replace(formula, "$1$2");
        if (cleaned !== text) return importBooks(cleaned, source);
      }
      // The parser error can include the entire row, including private notes.
      throw Error(`Invalid CSV near line ${csvError.lines}. Check quoting and column counts.`);
    }
    const titleKey = notion && !("title" in (rows[0] ?? {})) ? "name" : "title";
    if (!rows.length || !(titleKey in rows[0]) || (!notion && !(statusKey in rows[0]))) {
      throw Error(`Check the CSV headers and source against examples/${source}.csv`);
    }

    // Only these fields reach the site, except isbn and artName, which build.js removes. Never copy a whole row or an arbitrary shelf name.
    const entries = [];
    for (const row of rows) {
      const title = row[titleKey].trim();
      if (!title) continue;
      const bookId = row["book id"]?.trim();
      if (bookId && !/^[\p{L}\p{N}_-]+$/u.test(bookId))
        throw Error("Invalid Book Id. Use letters, numbers, underscores or hyphens.");
      const authors = (row.author || row.authors || "").trim();
      // StoryGraph lists every author. Keep the first, as Goodreads does, so lookups and spines use one name.
      const author = storygraph ? authors.split(",")[0].trim() : authors;
      const date =
        row["date read"] || row["last date read"] || row.finished || row["year completed"] || "";
      const year = date.match(/\b(?:19|20)\d\d\b/)?.[0];
      const status = statusOf(row[statusKey]?.trim() || (year ? "read" : ""));
      const format = (row.binding || row.format || row.type || "").toLowerCase();
      const tags = (row[notion ? "genre" : storygraph ? "tags" : "bookshelves"] || "")
        .toLowerCase()
        .split(",")
        .map(tag => tag.trim().replaceAll(" ", "-"));
      const manga = [format, ...tags].some(label =>
        /^(manga|manhwa|manhua|webtoon|web[- ]comic)s?$/.test(label.trim()),
      );
      const pages = Number(row["number of pages"] || row.pages);
      const pageCount = Number.isSafeInteger(pages) && pages > 0 ? pages : undefined;
      const score = (row["my rating"] || row["star rating"] || row.rating || "").trim();
      // Notion select labels can use stars instead of a numeric score.
      const stars = notion && score.replaceAll("\uFE0F", "").match(/^([⭐★]{1,5})(½?)$/u);
      const rating = stars ? stars[1].length + (stars[2] ? 0.5 : 0) : Number(score);
      const seed = [...title].reduce((n, c) => (31 * n + (c.codePointAt(0) ?? 0)) >>> 0, 7);
      entries.push({
        date,
        book: {
          id: String(entries.length + 1),
          title,
          author,
          status,
          isbn:
            (row.isbn13 || "").replace(/[^\dX]/gi, "") ||
            (row.isbn || "").replace(/[^\dX]/gi, "") ||
            // StoryGraph puts its own ID here for books without an ISBN.
            row["isbn/uid"]?.trim().match(/^(?:\d{9}[\dX]|\d{13})$/i)?.[0] ||
            undefined,
          // Names the pictures in art/covers and art/spines
          artName:
            bookId ||
            title
              .toLowerCase()
              .replace(/[^\p{L}\p{N}]+/gu, "-")
              .replace(/^-|-$/g, ""),
          type: format.includes("audio") ? "Audiobook" : manga ? "Manga" : "Books",
          shelf: tags.find(tag => genres.includes(tag)) || (manga ? "comics" : "other"),
          yearCompleted: status === "Read" ? year : undefined,
          pageCount,
          rating: rating >= 1 && rating <= 5 ? rating : undefined,
          spineTitle: spineTitleOf(title),
          spineAuthor: author.split(/\s+/).findLast(part => /\p{L}/u.test(part)) ?? "",
          spineWidthPx: 20 + Math.min(28, Math.round((pageCount ?? 250) / 22)),
          spineHeightPx: 192 + (seed % 66),
          spineColor: colors[seed % colors.length],
          textColor: "#fff5db",
        },
      });
    }
    if (!entries.length) throw Error("No nonempty book titles found.");
    return withoutDuplicates(entries);
  }

  return importBooks;
}
