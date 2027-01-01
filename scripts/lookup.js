import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { searchKey } from "../src/search.js";
import { unbracketVolumes } from "./import.js";

// Kept outside dist so rebuilding is quick and does not ask Open Library again
export const cache = "cache/";
export const headers = { "User-Agent": "open-bookshelf" };

export const plain = text =>
  searchKey(text)
    .replaceAll("×", " x ")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
const withoutBrackets = title =>
  unbracketVolumes(title)
    .replace(/\([^()]*\)|\[[^[\]]*\]/g, " ")
    .trim();
// "Dune: Deluxe Edition (Dune, #1)" becomes "dune deluxe edition", and "Owl, Vol. 06: Home" becomes "owl 6 home"
const fullTitle = title =>
  plain(withoutBrackets(title))
    .replace(/ vol(?:ume)? (?=\d)/, " ")
    .replace(/\b0+(?=\d)/g, "");
// "owl 6" and "owl 6 home" are the same volume. "owl 6 home" and "owl 6 away" are not.
const sameTitle = (a, b) =>
  a === b ||
  [
    [a, b],
    [b, a],
  ].some(([long, short]) => / \d+$/.test(short) && long.startsWith(short + " "));
// The part before a colon is only safe without a number. Otherwise volume 4 could get the cover of volume 1.
const shortTitle = title =>
  /\d/.test(fullTitle(title)) ? fullTitle(title) : fullTitle(title.split(":")[0]);
// Search for the whole series, because volumes are numbered in many ways. Apostrophes stay, or Open Library misses the book.
const searchTitle = title =>
  withoutBrackets(title)
    .replace(/["\\]/g, " ")
    .replace(/(?<=\S),? +(?:vol(?:ume)?\.? *)?\d+\b.*$/i, "")
    .split(/: /)[0]
    .trim();
const surname = book => plain(book.author).split(" ").at(-1);
const keyOf = book => book.isbn || shortTitle(book.title) + "|" + surname(book);

/** Is this search result the same book? A missing cover is better than a wrong one. */
export function sameBook(book, doc) {
  // A translated book is listed under its original title, with the English one on the edition
  const found = [doc, ...(doc.editions?.docs ?? [])].map(entry => fullTitle(entry.title ?? ""));
  return (
    !!surname(book) &&
    [fullTitle(book.title), shortTitle(book.title)].some(
      title => title && found.some(other => other && sameTitle(title, other)),
    ) &&
    (doc.author_name ?? []).some(name => plain(name).split(" ").includes(surname(book)))
  );
}

function validSubjects(value) {
  return Array.isArray(value) ? value.filter(subject => typeof subject === "string") : [];
}

// Ties go to the genre listed first
const patterns = {
  comics: /comic|graphic novel|manga|manhwa|webtoon/,
  poetry: /poetry|poems/,
  memoir: /memoir|autobiograph|biography/,
  fantasy: /fantasy|magic|fairies|wizards/,
  "science-fiction": /science fiction|dystopia|space opera/,
  mystery: /myster|detective|thriller|suspense|crime/,
  romance: /romance|love stories|romantasy/,
  horror: /horror|ghost stories|gothic/,
  classics: /classic|great_books/,
  history: /^history|history$/,
};

/** Pick the genre most of the subjects agree on. Fiction is for novels that fit nowhere else. */
export function genreOf(subjects) {
  const list = subjects.map(subject => subject.toLowerCase());
  const fiction = list.some(subject => /\bfiction\b/.test(subject));
  let best,
    most = 0;
  for (const [genre, pattern] of Object.entries(patterns)) {
    if (fiction && ["history", "memoir"].includes(genre)) continue;
    const hits = list.filter(subject => pattern.test(subject)).length;
    // Many classics also have a comic version, so a few of those subjects say little
    if (genre === "comics" && hits < list.length * 0.12) continue;
    if (hits > most) [best, most] = [genre, hits];
  }
  return best ?? (fiction ? "fiction" : undefined);
}

export const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

/** Run a few jobs at once and show how far they are. Returns how many failed. */
export async function runAll(items, limit, job, label) {
  const queue = [...items];
  const total = queue.length;
  let failed = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (queue.length) {
        try {
          await job(queue.shift());
        } catch {
          failed++;
        }
        done++;
        if (process.stdout.isTTY) process.stdout.write(`\r${label}: ${done} of ${total}`);
      }
    }),
  );
  if (total) console.log(process.stdout.isTTY ? "" : `${label}: ${total}`);
  return failed;
}

/**
 * Keep to a site's limit by starting requests at least `gap` ms apart. Call `turn` right before every request.
 * `hold` takes a "too busy" answer and makes all coming requests wait as long as the site asks, or `seconds`.
 * The cache keeps when the next request may start, so a new command also waits when it follows another one closely.
 */
export function pacer(site, gap) {
  const file = `${cache}asked-${site}.txt`;
  let next = 0;
  let line = Promise.resolve();
  const waitUntil = time => {
    next = Math.max(next, time);
    const now = Date.now();
    writeFileSync(file, `${now} ${now + Math.ceil(next - performance.now())}`);
  };
  // A damaged file or a clock set back counts as asked just now. An hour is the longest a new command trusts.
  const savedWait = () => {
    if (!existsSync(file)) return 0;
    const [, saved, until] = /^(\d{13}) (\d{13})$/.exec(readFileSync(file, "utf8")) ?? [];
    const now = Date.now();
    return Number(saved) <= now ? Math.min(Number(until) - now, 3_600_000) : gap;
  };
  const turn = async () => {
    next = Math.max(next, performance.now() + savedWait());
    // Look again after every wait, because a busy site can ask for more in the meantime
    while (performance.now() < next) {
      const wait = next - performance.now();
      if (wait > 60_000)
        console.log(
          `\n${site} is busy and asks to wait ${Math.ceil(wait / 60_000)} minutes. You can also press Ctrl+C and run the same command again later.`,
        );
      await sleep(Math.min(wait, 2 ** 31 - 1)); // The longest a timer can wait
    }
    waitUntil(performance.now() + gap);
  };
  return {
    // One at a time, so requests stay apart even when the computer wakes from sleep
    turn: () => (line = line.catch(() => {}).then(turn)),
    hold(response, seconds) {
      const wait = Number(response.headers.get("retry-after")) || seconds;
      waitUntil(performance.now() + 1000 * wait + 1000);
    },
  };
}

const openLibrary = pacer("open-library", 1100); // Open Library allows about one search per second

async function search(q) {
  await openLibrary.turn();
  const params = new URLSearchParams({
    q,
    limit: "200",
    fields:
      "title,author_name,cover_i,subject,isbn,editions,editions.title,editions.isbn,editions.cover_i",
  });
  const response = await fetch("https://openlibrary.org/search.json?" + params, {
    headers,
    signal: AbortSignal.timeout(60_000),
  });
  if (response.status === 429) openLibrary.hold(response, 2);
  if (!response.ok) throw Error("Open Library answered " + response.status);
  return (await response.json()).docs;
}

// Open Library can redirect to Internet Archive storage. Check each destination before fetching.
const coverHosts = new Set([
  "covers.openlibrary.org",
  "uploads.mangadex.org",
  "s4.anilist.co",
  "archive.org",
]);
export async function fetchCover(address) {
  let url = new URL(address);
  const signal = AbortSignal.timeout(60_000);
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (
      url.protocol !== "https:" ||
      url.port ||
      (!coverHosts.has(url.hostname) && !url.hostname.endsWith(".archive.org"))
    ) {
      throw Error("Unexpected cover address");
    }
    const response = await fetch(url, { headers, signal, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!location) throw Error("Missing cover address");
    url = new URL(location, url);
  }
  throw Error("Too many cover redirects");
}

/**
 * Download covers that are not in the cache yet. Takes [file name, address] pairs and returns how many failed.
 * Covers that do not exist are remembered, so the next build does not ask again.
 */
export async function saveCovers(covers, label) {
  const file = cache + "no-cover.json";
  const gone = new Set(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);
  const failed = await runAll(
    [...covers].filter(([name]) => !gone.has(name) && !existsSync(cache + name)),
    5,
    async ([name, url]) => {
      const response = await fetchCover(url);
      if (!response.ok && response.status !== 404) throw Error("No cover");
      const picture = response.ok && Buffer.from(await response.arrayBuffer());
      if (picture && (await isCover(picture))) writeFileSync(cache + name, picture);
      else gone.add(name);
    },
    label,
  );
  writeFileSync(file, JSON.stringify([...gone]));
  return failed;
}

/** Open Library also holds tiny "No image available" pictures. */
export async function isCover(picture) {
  const { width, height } = await sharp(picture).metadata();
  return width >= 80 && height >= 100;
}

/**
 * Add covers and missing genres from Open Library. Only runs with --lookup.
 * Sends ISBNs, or title and author surname when there is no ISBN match. Nothing else about the books leaves the computer.
 */
export async function lookUp(books) {
  mkdirSync(cache, { recursive: true });
  const known = existsSync(cache + "books.json")
    ? JSON.parse(readFileSync(cache + "books.json", "utf8"))
    : {};
  const searchAll = (groups, query, match) =>
    runAll(
      groups,
      3,
      async group => {
        const docs = await search(query(group));
        for (const book of group) {
          const hit = match(book, docs);
          if (hit) known[keyOf(book)] = hit;
        }
        writeFileSync(cache + "books.json", JSON.stringify(known));
      },
      "Searches of up to 50 books",
    );

  const fresh = books.filter(book => !known[keyOf(book)]).length;
  if (fresh)
    console.log(
      "Asking Open Library about " + fresh + " new books. The first run can take a few minutes.",
    );
  let failed = await searchAll(
    chunks(
      books.filter(book => book.isbn && !known[keyOf(book)]),
      50,
    ),
    group => "isbn:(" + group.map(book => book.isbn).join(" OR ") + ")",
    (book, docs) => {
      const doc = docs.find(doc => doc.isbn?.includes(book.isbn));
      if (!doc) return {}; // A completed search with no match can fall back to title.
      const edition = doc.editions?.docs.find(edition => edition.isbn?.includes(book.isbn));
      return { cover: edition?.cover_i ?? doc.cover_i, subjects: validSubjects(doc.subject) };
    },
  );
  failed += await searchAll(
    chunks(
      books.filter(book => {
        // Leave failed ISBN requests uncached so the next build retries them.
        if (book.isbn && !known[book.isbn]) return false;
        const { cover, triedTitle } = known[keyOf(book)] ?? {};
        return !cover && !triedTitle && shortTitle(book.title) && surname(book);
      }),
      10,
    ),
    group =>
      group
        .map(book => `(title:"${searchTitle(book.title)}" AND author:"${surname(book)}")`)
        .join(" OR "),
    (book, docs) => {
      // Remember misses as well, so the next build does not ask again
      const same = docs.filter(doc => sameBook(book, doc));
      const subjects = [
        ...validSubjects(known[keyOf(book)]?.subjects),
        ...same.flatMap(doc => validSubjects(doc.subject)),
      ];
      return { cover: same.find(doc => doc.cover_i > 0)?.cover_i, subjects, triedTitle: true };
    },
  );

  const covers = new Set(
    books.map(book => known[keyOf(book)]?.cover).filter(id => Number.isSafeInteger(id) && id > 0),
  );
  failed += await saveCovers(
    [...covers].map(id => [
      id + ".jpg",
      `https://covers.openlibrary.org/b/id/${id}-L.jpg?default=false`,
    ]),
    "Covers",
  );

  for (const book of books) {
    const { cover, subjects: saved } = known[keyOf(book)] ?? {};
    const subjects = validSubjects(saved);
    if (covers.has(cover) && existsSync(cache + cover + ".jpg"))
      book.coverImage = `covers/${cover}.jpg`;
    // Numbered volumes are nearly always comics, and those with a Japanese or Korean title are manga
    const volume = /\bvol(ume|\.)? ?\d/i.test(book.title);
    const asian =
      /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Hangul}]/u.test(book.title) &&
      /\p{N}/u.test(book.title) &&
      !/\bnovel\b/i.test(book.title);
    if (book.shelf === "other")
      book.shelf = genreOf(subjects) ?? (volume || asian ? "comics" : "other");
    if (
      book.shelf === "comics" &&
      book.type === "Books" &&
      (asian || subjects.some(subject => /manga|manhwa/i.test(subject)))
    )
      book.type = "Manga";
  }
  if (failed)
    console.log(failed + " requests failed. Run the same command again to retry just those.");
}
