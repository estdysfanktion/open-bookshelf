import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unbracketVolumes } from "./import.js";
import { cache, chunks, headers, pacer, plain, runAll, saveCovers } from "./lookup.js";

const asian = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Hangul}]/u;

/**
 * Split a Goodreads manga title into its parts.
 * "あせとせっけん 9 [Ase to sekken 9] (Sweat and Soap, #9)" has the series "あせとせっけん", volume 9 and
 * the other names "Sweat and Soap" and "Ase to sekken".
 */
export function parseTitle(title) {
  const text = unbracketVolumes(title.normalize("NFKC").replace(/【[^】]*】|#[\d.]+-[\d.]+/g, " "));
  const names = [];
  let bare = text.replace(/\[(?:webtoon|novel|manga)\]|\(novel\)/gi, "");
  for (let before; before !== bare; ) {
    before = bare;
    bare = bare.replace(/\(([^()]*)\)|\[([^[\]]*)\]/g, (_, round, square) => {
      if (round) names.unshift(round);
      else if (square) names.push(square);
      return " ";
    });
  }
  const split = name =>
    name
      .trim()
      .match(
        /^(.*?\S)[\s,:]*(?:(?:vol(?:ume)?\.?|season|tome|band)\s*|#|\s|(?<=[^\w\s]))(\d+)(?:\s*:.*)?$/i,
      );
  const series = name => (split(name)?.[1] ?? name).replace(/[\s,]+$/, "").trim();
  const volume = split(bare)?.[2] ?? names.map(split).find(Boolean)?.[2];
  return {
    series: series(bare),
    volume: volume === undefined ? undefined : Number(volume),
    names: names.map(series).filter(name => name && !asian.test(name) && !/edition$/i.test(name)),
  };
}

const query = `media(type: MANGA, isAdult: false, search: `;
const fields = `{ id title { english romaji native } synonyms genres popularity coverImage { extraLarge } staff(perPage: 6) { nodes { name { full native } } } }`;

const aniList = pacer("anilist", 2100); // AniList allows 30 requests per minute
const mangaDex = pacer("mangadex", 250); // MangaDex allows 5 requests per second

async function getJson(pace, url, options, tries = 4) {
  await pace.turn();
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000), ...options });
  if (response.status === 429 && tries > 1) {
    // Too fast. Wait as long as the site asks, then try again.
    pace.hold(1000 * (Number(response.headers.get("retry-after")) || 30) + 1000);
    return getJson(pace, url, options, tries - 1);
  }
  if (!response.ok) throw Error(url + " answered " + response.status);
  return response.json();
}

/** Ask AniList for several names at once. Returns one list of candidates per name. */
async function askAniList(names) {
  const body = JSON.stringify({
    query:
      "{" +
      names
        .map((name, i) => `r${i}: Page(perPage: 5) { ${query}${JSON.stringify(name)}) ${fields} }`)
        .join(" ") +
      "}",
  });
  const { data } = await getJson(aniList, "https://graphql.anilist.co", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body,
  });
  return names.map((_, i) => data["r" + i].media);
}

/**
 * Choose between manga that share a name. A shared author counts most, then a main title over a nickname, then popularity.
 * Returns nothing when no candidate has one of the names.
 */
export function bestMatch(names, author, candidates) {
  const wanted = new Set(names.map(plain));
  const people = new Set(
    plain(author)
      .split(" ")
      .filter(part => part.length > 1),
  );
  return candidates
    .map(manga => {
      const { title, synonyms, staff, popularity } = manga;
      const main = [title.native, title.english, title.romaji]
        .filter(Boolean)
        .map(plain)
        .filter(name => wanted.has(name));
      const shared = [...main, ...synonyms.map(plain).filter(name => wanted.has(name))];
      const sameAuthor = staff.nodes.some(({ name }) =>
        plain(`${name.full} ${name.native ?? ""}`)
          .split(" ")
          .some(part => people.has(part)),
      );
      // One common word such as "Lucia" proves little by itself
      const sure = sameAuthor || popularity >= 500 || shared.some(name => !/^[a-z]+$/.test(name));
      return {
        manga,
        fits: shared.length && sure,
        score: (sameAuthor ? 2e9 : 0) + (main.length ? 1e9 : 0) + popularity,
      };
    })
    .filter(({ fits }) => fits)
    .sort((a, b) => b.score - a.score)[0]?.manga;
}

/** All volume covers of a series on MangaDex, which links its entries to AniList. */
async function volumeCovers({ id, romaji, native, english }) {
  for (const title of [romaji, english, native].filter(Boolean)) {
    const { data } = await getJson(
      mangaDex,
      "https://api.mangadex.org/manga?" + new URLSearchParams({ title, limit: "20" }),
    );
    const manga = data.find(entry => entry.attributes.links?.al === String(id));
    if (!manga) continue;
    const covers = await getJson(
      mangaDex,
      "https://api.mangadex.org/cover?" +
        new URLSearchParams({ "manga[]": manga.id, limit: "100" }),
    );
    return covers.data
      .filter(({ attributes }) => String(attributes.volume ?? "").trim())
      .map(({ attributes: { volume, locale, fileName } }) => ({
        volume: String(volume),
        locale,
        url: `https://uploads.mangadex.org/covers/${manga.id}/${fileName}.512.jpg`,
      }));
  }
  return [];
}

/**
 * Give manga and manhwa an English title and a cover. Runs after the Open Library lookup.
 * Sends series names to AniList and MangaDex. Uses the series cover when the volume has none.
 */
export async function lookUpManga(books) {
  mkdirSync(cache, { recursive: true });
  const file = cache + "manga.json";
  const known = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const save = () => writeFileSync(file, JSON.stringify(known));
  // An ordinary novel can share its name with a manga, so only ask about likely ones
  const wanted = books
    .filter(
      book =>
        asian.test(book.title) ||
        (!book.coverImage && (book.shelf === "comics" || /\D \d+$/.test(book.title))),
    )
    .map(book => ({ book, ...parseTitle(book.title) }));

  // Try the original name first and then the names in brackets
  const series = Map.groupBy(wanted, item => item.series);
  let failed = 0;
  for (const round of [0, 1, 2]) {
    const open = [...series]
      .filter(([name]) => !known[name])
      .map(([name, items]) => ({
        name,
        author: items[0].book.author,
        names: [...new Set([name, ...items.flatMap(item => item.names)])],
      }))
      .filter(({ names }) => names[round]);
    failed += await runAll(
      chunks(open, 6),
      1,
      async group => {
        const answers = await askAniList(group.map(({ names }) => names[round]));
        group.forEach(({ name, names, author }, i) => {
          const hit = bestMatch(names, author, answers[i]);
          if (hit)
            known[name] = {
              id: hit.id,
              ...hit.title,
              genres: hit.genres,
              cover: hit.coverImage.extraLarge,
            };
        });
        save();
      },
      "Manga names",
    );
  }
  for (const name of series.keys()) if (!failed) known[name] ??= {};

  // Older caches stored both unnumbered covers and volume zero as numeric 0.
  for (const { series, volume } of wanted) {
    if (volume === 0 && known[series]?.volumes?.some(cover => cover.volume === 0))
      delete known[series].volumes;
  }
  failed += await runAll(
    [...series.keys()].filter(name => known[name]?.id && !known[name].volumes),
    3,
    async name => {
      known[name].volumes = await volumeCovers(known[name]);
      save();
    },
    "Manga volumes",
  );
  save();

  const downloads = new Map();
  for (const item of wanted) {
    const found = known[item.series] ?? {};
    if (!item.book.coverImage && found.id) {
      const locale = /\p{Script=Hangul}/u.test(item.series)
        ? "ko"
        : asian.test(item.series)
          ? "ja"
          : "en";
      const covers = (found.volumes ?? []).filter(
        cover => cover.volume != null && Number(cover.volume) === item.volume,
      );
      const volume =
        [locale, "en", "ja"]
          .map(wish => covers.find(cover => cover.locale === wish))
          .find(Boolean) ?? covers[0];
      const url = volume?.url ?? found.cover;
      if (
        typeof url !== "string" ||
        !Number.isSafeInteger(found.id) ||
        found.id <= 0 ||
        (volume && (typeof volume.locale !== "string" || !/^[a-zA-Z0-9-]+$/.test(volume.locale)))
      )
        continue;
      const extension = url.endsWith(".png") ? ".png" : ".jpg";
      item.file = `manga-${found.id}${volume ? `-${volume.locale}-${item.volume}` : ""}${extension}`;
      downloads.set(item.file, url);
    }
  }
  failed += await saveCovers(downloads, "Manga covers");

  for (const { book, series, volume, names, file } of wanted) {
    const found = known[series] ?? {};
    if (file && existsSync(cache + file)) book.coverImage = "covers/" + file;
    const novel = /\bnovel\b/i.test(book.title);
    if (found.id && novel) book.shelf = found.genres.includes("Fantasy") ? "fantasy" : "romance";
    if (found.id && !novel) [book.type, book.shelf] = ["Manga", "comics"];
    const english = (found.english ?? names[0] ?? found.romaji)?.replace(/。/g, "").trim();
    if (asian.test(book.title) && english)
      book.title = book.spineTitle = english + (volume === undefined ? "" : " " + volume);
  }
  if (failed)
    console.log(failed + " manga requests failed. Run the same command again to retry just those.");
}
