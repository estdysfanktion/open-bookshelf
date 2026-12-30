import { createImporter } from "./import.js";
import { pulledOut, pullOut, showShelves } from "./room.js?v=23";
import { setupSearch } from "./search.js?v=4";
import { clothDesign, readableTextColor } from "./spine.js";

const STATUS_ORDER = ["All", "Read", "Reading", "Want to Read", "On Hold", "Did Not Finish"];

const THEMED_SHELVES = [
  "Classics",
  "Fantasy",
  "Mystery",
  "Science Fiction",
  "History",
  "Poetry",
  "Memoir",
  "Romance",
  "Horror",
  "Comics",
  "Fiction",
  "Other",
].map(label => ({
  label,
  id: label.toLowerCase().replaceAll(" ", "-"),
  wall: "#a6a198",
}));
const THEME_BY_ID = new Map(THEMED_SHELVES.map(t => [t.id, t]));

let allBooks;
let initialBooks;
let search;
let importedLocally = false;
let retryTimer;
/** @type {Promise<ReturnType<typeof createImporter>> | undefined} */
let browserImportPromise;
const state = {
  view: "year", // "year" | "themed"
  themedMode: "grid", // "grid" | "expanded"
  focusedTheme: null, // theme id when inspecting a single themed shelf
  status: "All",
  type: "all",
  year: "all",
  rating: null,
};

const countEl = document.getElementById("book-count");
const viewTabsWrap = document.getElementById("view-tabs");
const statusWrap = document.getElementById("status-filters");
const typeSelect = document.getElementById("type-filter");
const yearSelect = document.getElementById("year-filter");
const ratingFilter = /** @type {HTMLDetailsElement} */ (document.getElementById("rating-filter"));
const ratingSummary = /** @type {HTMLElement} */ (ratingFilter.querySelector("summary"));
const ratingOptions = ratingFilter.querySelector("div");
const resetBtn = document.getElementById("reset-btn");
const shelvesRoot = document.getElementById("shelves-root");
const themeBar = document.getElementById("theme-bar");
const emptyNote = document.getElementById("empty-note");
let lastPointerType = "mouse";
let suppressNextClick = false;

const detailsDialog = document.getElementById("book-details");
const modalClose = document.getElementById("modal-close");
const modalCoverWrap = document.getElementById("modal-cover-wrap");
const modalTitle = document.getElementById("modal-title");
const modalAuthor = document.getElementById("modal-author");
const modalMeta = document.getElementById("modal-meta");

const importBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById("import-books"));
const importDialog = /** @type {HTMLDialogElement | null} */ (
  document.getElementById("import-dialog")
);
const importClose = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("import-close")
);
const importForm = /** @type {HTMLFormElement | null} */ (document.getElementById("import-form"));
const importFile = /** @type {HTMLInputElement | null} */ (document.getElementById("import-file"));
const importError = document.getElementById("import-error");
const importSubmit = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("import-submit")
);
const importRestore = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("import-restore")
);

function getYearKey(book) {
  return book.yearCompleted || "No completion date";
}

function sortYearKeys(keys) {
  const years = keys.filter(k => /^\d{4}$/.test(k)).sort((a, b) => Number(b) - Number(a));
  if (keys.includes("No completion date")) years.push("No completion date");
  return years;
}

function readHashRoute() {
  const raw = (location.hash || "").replace(/^#\/?/, "");
  if (!raw || raw === "year") {
    state.view = "year";
    state.focusedTheme = null;
    return;
  }
  if (raw === "themed") {
    state.view = "themed";
    state.focusedTheme = null;
    return;
  }
  if (raw.startsWith("themed/")) {
    state.view = "themed";
    state.focusedTheme = raw.slice("themed/".length);
  }
}

function writeHashRoute() {
  const desired =
    state.view === "themed"
      ? state.focusedTheme
        ? `#themed/${state.focusedTheme}`
        : "#themed"
      : "";
  if (location.hash !== desired) {
    history.replaceState(null, "", desired || location.pathname + location.search);
  }
}

function buildStatusPills() {
  const counts = { All: allBooks.length };
  for (const b of allBooks) {
    counts[b.status] = (counts[b.status] || 0) + 1;
  }
  statusWrap.innerHTML = "";
  for (const st of STATUS_ORDER) {
    if (st !== "All" && !counts[st]) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (state.status === st ? " active" : "");
    btn.textContent = `${st} (${counts[st] || 0})`;
    btn.addEventListener("click", () => {
      if (state.status === st) return; // Already showing these books
      state.status = st;
      render();
    });
    statusWrap.appendChild(btn);
  }
}

function buildYearOptions() {
  const keys = sortYearKeys([...new Set(allBooks.map(getYearKey))]);
  yearSelect.innerHTML = '<option value="all">All years</option>';
  for (const k of keys) {
    const opt = document.createElement("option");
    opt.value = k;
    opt.textContent = k;
    yearSelect.appendChild(opt);
  }
}

function ratingLabel(value) {
  if (value === null) return "All ratings";
  if (value === 0) return "Unrated";
  if (value === 1) return "1 star";
  const stars = String(value).replace(/\.5$/, "½").replace(/\.75$/, "¾").replace(/\.25$/, "¼");
  return `${stars} stars`;
}

function renderRatings(books) {
  const counts = new Map();
  for (const book of books) {
    const rating = book.rating ?? 0;
    counts.set(rating, (counts.get(rating) ?? 0) + 1);
  }
  const ratings = new Set([5, 4, 3, 2, 1, 0, ...allBooks.map(book => book.rating ?? 0)]);
  ratingOptions.replaceChildren();
  for (const value of [null, ...[...ratings].sort((a, b) => b - a)]) {
    const label = ratingLabel(value);
    const selected = state.rating === value;
    if (selected) {
      ratingSummary.textContent = value && Number.isInteger(value) ? "★".repeat(value) : label;
      ratingSummary.setAttribute("aria-label", `Rating: ${label}`);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(selected));
    const count = document.createElement("span");
    count.textContent = String(value === null ? books.length : (counts.get(value) ?? 0));
    button.append(label, count);
    button.onclick = () => {
      state.rating = value;
      ratingFilter.open = false;
      ratingSummary.focus({ preventScroll: true });
      render();
    };
    ratingOptions.append(button);
  }
}

document.addEventListener("click", event => {
  if (event.target instanceof Node && !ratingFilter.contains(event.target))
    ratingFilter.open = false;
});
ratingFilter.addEventListener("focusout", event => {
  if (event.relatedTarget instanceof Node && !ratingFilter.contains(event.relatedTarget))
    ratingFilter.open = false;
});

function filteredBooks() {
  return allBooks.filter(b => {
    if (state.status !== "All" && b.status !== state.status) return false;
    if (state.type !== "all" && b.type !== state.type) return false;
    if (state.year !== "all" && getYearKey(b) !== state.year) return false;
    return true;
  });
}

function openModal(book) {
  modalTitle.textContent = book.title;
  modalAuthor.textContent = book.author || "Unknown author";

  const card = document.createElement("div");
  card.className = "modal-cover-fallback";
  card.style.background = book.spineColor;
  card.style.color = book.textColor;
  card.textContent = book.title;
  modalCoverWrap.replaceChildren(card);
  if (book.coverImage) {
    const image = new Image();
    image.alt = "";
    image.onload = () => {
      if (card.isConnected) card.replaceWith(image);
    };
    image.src = book.coverImage;
  }
  const theme = THEME_BY_ID.get(book.shelf);
  const rows = [
    ["Type", book.type],
    ["Status", book.status],
    ...(theme ? [["Shelf", theme.label]] : []),
    ["Finished", book.yearCompleted || "No date"],
    ["Pages", book.pageCount ? String(book.pageCount) : "Unknown"],
    ["Rating", book.rating || "Unknown"],
  ];
  modalMeta.innerHTML = "";
  for (const [k, v] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    modalMeta.append(dt, dd);
  }

  detailsDialog.showModal();
  detailsDialog.scrollTop = 0;
}

function closeModal() {
  detailsDialog.close();
}

/** Order books inside a themed shelf: Reading first, then Read, then On Hold, then Want to Read, then Did Not Finish. */
function sortThemeBooks(list) {
  const rank = { Reading: 0, Read: 1, "On Hold": 2, "Want to Read": 3, "Did Not Finish": 4 };
  return [...list].sort((a, b) => {
    const ra = rank[a.status] ?? 5;
    const rb = rank[b.status] ?? 5;
    if (ra !== rb) return ra - rb;
    return 0; // preserve exported order
  });
}

/** One section per year. Books without a finish date are grouped by status instead. */
function yearSections(shown) {
  const groups = Map.groupBy(shown, getYearKey);
  return sortYearKeys([...groups.keys()]).flatMap(year => {
    const list = groups.get(year);
    if (/^\d{4}$/.test(year)) return [{ label: year, books: list, note: countText(list) }];
    const byStatus = Map.groupBy(list, book => book.status);
    return ["Reading", "On Hold", "Read", "Want to Read", "Did Not Finish"]
      .filter(status => byStatus.has(status))
      .map(status => {
        const books = byStatus.get(status);
        return {
          label: status === "Read" ? "Read, no date" : status,
          books,
          note: countText(books),
        };
      });
  });
}

const countText = list => `${list.length} ${list.length === 1 ? "book" : "books"}`;

function openTheme(id) {
  const previous = state.focusedTheme;
  state.focusedTheme = id;
  writeHashRoute();
  render();
  if (previous) {
    const label = THEME_BY_ID.get(previous)?.label;
    [...shelvesRoot.querySelectorAll("button.shelf-label")]
      .find(btn => btn.textContent === label)
      ?.focus();
    return;
  }
  themeBar.firstElementChild.focus();
  window.scrollTo({ top: 0, behavior: "instant" });
}

/** One compartment per theme, or all books of every theme, or only the opened theme. */
function themeSections(shown) {
  const groups = Map.groupBy(shown, book => (THEME_BY_ID.has(book.shelf) ? book.shelf : "other"));
  if (state.focusedTheme !== null && !groups.has(state.focusedTheme)) {
    state.focusedTheme = null;
    writeHashRoute();
  }
  const single = !state.focusedTheme && state.themedMode === "grid";
  return THEMED_SHELVES.filter(
    theme => groups.has(theme.id) && (!state.focusedTheme || theme.id === state.focusedTheme),
  ).map(theme => ({
    label: theme.label,
    wall: theme.wall,
    books: sortThemeBooks(groups.get(theme.id)),
    note: countText(groups.get(theme.id)),
    single,
    onOpen: state.focusedTheme ? undefined : () => openTheme(theme.id),
  }));
}

/** The line above the themed shelves: switch between one shelf per theme and all books, or go back. */
function renderThemeBar() {
  themeBar.hidden = state.view !== "themed";
  themeBar.replaceChildren();
  const button = (text, active, onClick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (active ? " active" : "");
    btn.textContent = text;
    if (!state.focusedTheme) btn.setAttribute("aria-pressed", String(active));
    btn.addEventListener("click", onClick);
    themeBar.append(btn);
  };
  if (state.focusedTheme) {
    button("← All themes", false, () => openTheme(null));
    return;
  }
  for (const [mode, text] of [
    ["grid", "One shelf each"],
    ["expanded", "All books"],
  ]) {
    button(text, state.themedMode === mode, () => {
      state.themedMode = mode;
      render();
      themeBar.querySelector(".active").focus();
    });
  }
}

/** Mouse: a click opens the details. Touch: the first tap pulls the book out, the second opens the details. */
function onBookClick(item) {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (lastPointerType === "touch" && pulledOut() !== item) pullOut(item);
  else openModal(item.book);
}

function render() {
  // Wait for the library before deciding whether a linked shelf exists.
  if (!allBooks) return;
  pullOut(null);

  // Sync view tabs active state
  for (const tab of viewTabsWrap.querySelectorAll(".view-tab")) {
    const active = tab.dataset.view === state.view;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-pressed", active ? "true" : "false");
  }

  // Sync status pill active state
  for (const btn of statusWrap.querySelectorAll(".pill")) {
    const label = btn.textContent.replace(/\s*\(\d+\)$/, "");
    btn.classList.toggle("active", label === state.status);
    btn.setAttribute("aria-pressed", String(label === state.status));
  }

  const isFiltered =
    state.status !== "All" || state.type !== "all" || state.year !== "all" || state.rating !== null;
  resetBtn.hidden = !isFiltered;

  const matches = filteredBooks();
  renderRatings(matches);
  const shown =
    state.rating === null ? matches : matches.filter(book => (book.rating ?? 0) === state.rating);
  countEl.textContent = isFiltered
    ? `Showing ${shown.length} ${shown.length === 1 ? "book" : "books"}`
    : "";

  const sections = state.view === "themed" ? themeSections(shown) : yearSections(shown);
  if (!isFiltered && state.view === "year" && allBooks[0]?.displayPosition != null) {
    for (const section of sections) section.arranged = true;
  }
  renderThemeBar();
  emptyNote.hidden = shown.length > 0;
  showShelves(sections);
}

// View tab switching
for (const tab of viewTabsWrap.querySelectorAll(".view-tab")) {
  tab.addEventListener("click", () => {
    const nextView = tab.dataset.view;
    if (nextView === state.view && !state.focusedTheme) return;
    state.view = nextView;
    state.focusedTheme = null;
    writeHashRoute();
    render();
  });
}

window.addEventListener("hashchange", () => {
  readHashRoute();
  render();
});

// Track input modality so touch uses tap-to-reveal / horizontal finger-scrub while mouse keeps instant hover
document.addEventListener(
  "pointerdown",
  e => {
    lastPointerType = e.pointerType || "mouse";
  },
  { passive: true },
);

// Mouse and keyboard: the book under the pointer, or in focus, comes out
shelvesRoot.addEventListener("pointerover", e => {
  if (e.pointerType !== "touch") pullOut(e.target.shelfItem ?? null);
});
shelvesRoot.addEventListener("pointerleave", e => {
  if (e.pointerType !== "touch") pullOut(null);
});
shelvesRoot.addEventListener("keydown", event => {
  if (!event.target.shelfItem || event.altKey || event.ctrlKey || event.metaKey) return;
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const books = [...shelvesRoot.querySelectorAll(".book-slot")].filter(button => button.shelfItem);
  books[books.indexOf(event.target) + step]?.focus();
});
shelvesRoot.addEventListener("focusin", e => {
  if (e.target.matches(":focus-visible")) pullOut(e.target.shelfItem ?? null);
});
shelvesRoot.addEventListener("click", e => {
  if (!e.target.shelfItem) return;
  if (e.detail === 0) openModal(e.target.shelfItem.book);
  else onBookClick(e.target.shelfItem);
});

// Tap anywhere outside an open book to smoothly tuck it back into the shelf
document.addEventListener("click", e => {
  if (pulledOut() && !e.target.closest(".book-slot") && !detailsDialog.open) {
    pullOut(null);
  }
});

// Horizontal finger-scrub across a shelf row: smoothly glide across spines to reveal covers one by one
let touchStartX = 0;
let touchStartY = 0;
let touchTracking = false;
let touchScrubbing = false;

shelvesRoot.addEventListener(
  "touchstart",
  e => {
    if (e.touches.length !== 1) {
      touchTracking = false;
      return;
    }
    const slot = e.target.closest(".book-slot");
    if (!slot) {
      touchTracking = false;
      return;
    }
    lastPointerType = "touch";
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchTracking = true;
    touchScrubbing = false;
  },
  { passive: true },
);

shelvesRoot.addEventListener(
  "touchmove",
  e => {
    if (!touchTracking || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = Math.abs(t.clientX - touchStartX);
    const dy = Math.abs(t.clientY - touchStartY);

    if (!touchScrubbing) {
      if (dy > 10 && dy >= dx) {
        // Vertical page scroll: yield completely to native scrolling and tidy up any open book
        touchTracking = false;
        pullOut(null);
        return;
      }
      if (dx > 8 && dx > dy * 1.15) {
        touchScrubbing = true;
        suppressNextClick = true;
        shelvesRoot.classList.add("is-scrubbing");
      }
    }

    if (touchScrubbing) {
      e.preventDefault();
      const el = document.elementFromPoint(t.clientX, t.clientY);
      const slot = el && el.closest(".book-slot");
      if (slot) pullOut(slot.shelfItem);
    }
  },
  { passive: false },
);

function endTouchScrub() {
  if (touchScrubbing) {
    shelvesRoot.classList.remove("is-scrubbing");
    setTimeout(() => {
      suppressNextClick = false;
    }, 350);
  }
  touchTracking = false;
  touchScrubbing = false;
}

shelvesRoot.addEventListener("touchend", endTouchScrub, { passive: true });
shelvesRoot.addEventListener("touchcancel", endTouchScrub, { passive: true });

typeSelect.addEventListener("change", () => {
  state.type = typeSelect.value;
  render();
});

yearSelect.addEventListener("change", () => {
  state.year = yearSelect.value;
  render();
});

resetBtn.addEventListener("click", () => {
  state.status = "All";
  state.type = "all";
  state.year = "all";
  state.rating = null;
  typeSelect.value = "all";
  yearSelect.value = "all";
  statusWrap.firstElementChild.focus();
  render();
});

modalClose.addEventListener("click", closeModal);
detailsDialog.addEventListener("click", e => {
  if (e.target !== detailsDialog) return;
  const rect = detailsDialog.getBoundingClientRect();
  if (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  )
    closeModal();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    if (ratingFilter.open) {
      ratingFilter.open = false;
      ratingSummary.focus();
      return;
    }
    if (detailsDialog.open || importDialog?.open) return; // Native Escape restores focus to the opener.
    if (pulledOut()) pullOut(null);
    else if (state.view === "themed" && state.focusedTheme) {
      openTheme(null);
    }
  }
});

/** Load a library into the shelves, filters and search dialog. */
function loadBooks(books, { resetFilters = false } = {}) {
  allBooks = books;
  for (const book of allBooks) {
    if (book.pageCount > 0)
      book.spineWidthPx = Math.max(10, Math.min(96, Math.round(4 + 0.073 * book.pageCount)));
  }
  if (resetFilters) {
    if (detailsDialog.open) closeModal();
    state.status = "All";
    state.type = "all";
    state.year = "all";
    state.rating = null;
    state.focusedTheme = null;
    /** @type {HTMLSelectElement} */ (typeSelect).value = "all";
    /** @type {HTMLSelectElement} */ (yearSelect).value = "all";
    writeHashRoute();
  }
  if (!search) search = setupSearch(allBooks, openModal);
  else search.setBooks(allBooks);
  buildStatusPills();
  buildYearOptions();
  render();
}

function getBrowserImporter() {
  browserImportPromise ??= import(new URL("./csv-parse-sync.js", import.meta.url).href).then(
    ({ parse, CsvError }) => createImporter({ parse, CsvError }),
  );
  return browserImportPromise;
}

/**
 * Match offline CLI builds: cloth spines, readable fallback text, and no internal fields.
 * @param {ReturnType<ReturnType<typeof createImporter>>} books
 */
function prepareBrowserBooks(books) {
  return books.map(({ isbn: _isbn, artName: _artName, ...book }) => {
    const spine = clothDesign(book);
    const spineColor = spine.background[0];
    return {
      ...book,
      spine,
      spineColor,
      textColor: readableTextColor(spineColor, book.textColor),
    };
  });
}

function showImportError(message) {
  if (!importError) return;
  importError.textContent = message;
  importError.hidden = !message;
}

function closeImportDialog() {
  importDialog?.close();
}

importBtn?.addEventListener("click", () => {
  if (!importDialog) return;
  showImportError("");
  if (importFile) importFile.value = "";
  if (importRestore) importRestore.hidden = !importedLocally || !initialBooks;
  importDialog.showModal();
});
importClose?.addEventListener("click", closeImportDialog);
importDialog?.addEventListener("click", e => {
  if (e.target !== importDialog) return;
  const rect = importDialog.getBoundingClientRect();
  if (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  )
    closeImportDialog();
});
importRestore?.addEventListener("click", () => {
  if (!initialBooks) return;
  importedLocally = false;
  loadBooks(initialBooks, { resetFilters: true });
  closeImportDialog();
  window.scrollTo({ top: 0, behavior: "instant" });
});
importForm?.addEventListener("submit", async e => {
  e.preventDefault();
  const file = importFile?.files?.[0];
  if (!file) {
    showImportError("Choose a CSV file.");
    return;
  }
  const source = String(new FormData(importForm).get("source") || "goodreads");
  showImportError("");
  if (importSubmit) importSubmit.disabled = true;
  try {
    const [bytes, importBooks] = await Promise.all([file.arrayBuffer(), getBrowserImporter()]);
    const prepared = prepareBrowserBooks(importBooks(bytes, source));
    importedLocally = true;
    clearTimeout(retryTimer);
    loadBooks(prepared, { resetFilters: true });
    closeImportDialog();
    window.scrollTo({ top: 0, behavior: "instant" });
  } catch (err) {
    showImportError(err instanceof Error ? err.message : "Could not import CSV.");
  } finally {
    if (importSubmit) importSubmit.disabled = false;
  }
});

/** Load the books and draw the shelves. Tries again every 5 s until it works. */
async function init() {
  try {
    readHashRoute();
    const res = await fetch("data/books.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    initialBooks = data.books || [];
    if (importedLocally) return;
    loadBooks(initialBooks);
  } catch (err) {
    if (importedLocally) return;
    countEl.textContent = "Could not load the books.";
    console.error(err);
    retryTimer = setTimeout(init, 5000);
  }
}

init();
