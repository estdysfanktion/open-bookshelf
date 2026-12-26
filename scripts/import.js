import { parse } from "csv-parse/sync";

const colors = ["#29463c", "#8c3941", "#24456a", "#583954", "#a34f2b", "#253342", "#22645f", "#704824"];
const genres = ["classics", "fantasy", "mystery", "science-fiction", "history", "poetry", "memoir"];

function statusOf(value) {
  switch (value.toLowerCase()) {
    case "read": case "finished": case "done": return "Read";
    case "currently-reading": case "reading": case "in progress": return "Reading";
    case "on hold": case "paused": case "on-hold": return "On Hold";
    default: return "Want to Read";
  }
}

export function importBooks(csv, source = "goodreads") {
  const notion = source === "notion";
  if (!notion && source !== "goodreads") throw Error("Choose goodreads or notion.");
  const rows = parse(csv, {
    bom: true, skip_empty_lines: true,
    columns: headers => headers.map(key => key.trim().toLowerCase()),
  });
  const titleKey = notion && !("title" in (rows[0] ?? {})) ? "name" : "title";
  if (!rows.length || !(titleKey in rows[0]) || (!notion && !("exclusive shelf" in rows[0]))) {
    throw Error("Check the CSV headers and source against examples/" + source + ".csv");
  }

  // Only these fields reach the site. Never copy a whole row or an arbitrary shelf name.
  const books = [];
  for (const row of rows) {
    const title = row[titleKey].trim();
    if (!title) continue;
    const author = (row.author || row.authors || "").trim();
    const date = row["date read"] || row.finished || row["year completed"] || "";
    const year = date.match(/\b(?:19|20)\d\d\b/)?.[0];
    const status = statusOf((row[notion ? "status" : "exclusive shelf"] || (year ? "read" : "")).trim());
    const format = (row.binding || row.type || "").toLowerCase();
    const tags = (row[notion ? "genre" : "bookshelves"] || "").toLowerCase()
      .split(",").map(tag => tag.trim().replaceAll(" ", "-"));
    const pages = Number(row["number of pages"] || row.pages);
    const rating = Number(row["my rating"] || row.rating);
    const seed = [...title].reduce((n, c) => (31 * n + c.codePointAt(0)) >>> 0, 7);
    books.push({
      id: String(books.length + 1), title, author, status,
      type: format.includes("audio") ? "Audiobook" : format === "manga" ? "Manga" : "Books",
      shelf: tags.find(tag => genres.includes(tag)) || "other",
      yearCompleted: status === "Read" ? year : undefined,
      pageCount: Number.isSafeInteger(pages) && pages > 0 ? pages : undefined,
      rating: rating >= 1 && rating <= 5 ? rating : undefined,
      spineTitle: title, spineAuthor: author.split(/\s+/).at(-1),
      spineWidthPx: 20 + Math.min(28, Math.round((pages > 0 ? pages : 250) / 22)),
      spineHeightPx: 192 + seed % 66, spineColor: colors[seed % colors.length], textColor: "#fff5db",
    });
  }
  if (!books.length) throw Error("No nonempty book titles found.");
  return books;
}
