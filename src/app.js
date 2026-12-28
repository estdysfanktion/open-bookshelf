import { pulledOut, pullOut, showShelves } from "./room.js?v=19";

import { setupSearch } from "./search.js?v=3";

const STATUS_ORDER = ["All", "Read", "Reading", "Want to Read", "On Hold", "Did Not Finish"];

const THEMED_SHELVES = ["Classics", "Fantasy", "Mystery", "Science Fiction", "History", "Poetry", "Memoir", "Romance", "Horror", "Comics", "Fiction", "Other"].map((label) => ({
  label, id: label.toLowerCase().replaceAll(" ", "-"), wall: "#a6a198",
}));
const THEME_BY_ID = new Map(THEMED_SHELVES.map((t) => [t.id, t]));

let allBooks;
const state = {
  view: "year",          // "year" | "themed"
  themedMode: "grid",    // "grid" | "expanded"
  focusedTheme: null,    // theme id when inspecting a single themed shelf
  status: "All",
  type: "all",
  year: "all",
};

const countEl = document.getElementById("book-count");
const viewTabsWrap = document.getElementById("view-tabs");
const statusWrap = document.getElementById("status-filters");
const typeSelect = document.getElementById("type-filter");
const yearSelect = document.getElementById("year-filter");
const resetBtn = document.getElementById("reset-btn");
const shelvesRoot = document.getElementById("shelves-root");
const themeBar = document.getElementById("theme-bar");
const emptyNote = document.getElementById("empty-note");
let lastPointerType = "mouse";
let suppressNextClick = false;

const modalBackdrop = document.getElementById("detail-backdrop");
const modalClose = document.getElementById("modal-close");
const modalCoverWrap = document.getElementById("modal-cover-wrap");
const modalTitle = document.getElementById("modal-title");
const modalAuthor = document.getElementById("modal-author");
const modalMeta = document.getElementById("modal-meta");

function getYearKey(book) {
  return book.yearCompleted || "No completion date";
}

function sortYearKeys(keys) {
  const years = keys.filter((k) => /^\d{4}$/.test(k)).sort((a, b) => Number(b) - Number(a));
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


function filteredBooks() {
  return allBooks.filter((b) => {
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
    image.alt = book.title;
    image.onload = () => { if (card.isConnected) card.replaceWith(image); };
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

  modalBackdrop.hidden = false;
  modalClose.focus();
}

function closeModal() {
  modalBackdrop.hidden = true;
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
  return sortYearKeys([...groups.keys()]).flatMap((year) => {
    const list = groups.get(year);
    if (/^\d{4}$/.test(year)) return [{ label: year, books: list, note: countText(list) }];
    const byStatus = Map.groupBy(list, (book) => book.status);
    return ["Reading", "On Hold", "Read", "Want to Read", "Did Not Finish"].filter((status) => byStatus.has(status)).map((status) => {
      const books = byStatus.get(status);
      return { label: status === "Read" ? "Read, no date" : status, books, note: countText(books) };
    });
  });
}

const countText = (list) => `${list.length} ${list.length === 1 ? "book" : "books"}`;

function openTheme(id) {
  state.focusedTheme = id;
  writeHashRoute();
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}

/** One compartment per theme, or all books of every theme, or only the opened theme. */
function themeSections(shown) {
  const groups = Map.groupBy(shown, (book) => (THEME_BY_ID.has(book.shelf) ? book.shelf : "other"));
  if (state.focusedTheme !== null && !groups.has(state.focusedTheme)) {
    state.focusedTheme = null;
    writeHashRoute();
  }
  const single = !state.focusedTheme && state.themedMode === "grid";
  return THEMED_SHELVES.filter((theme) => groups.has(theme.id) && (!state.focusedTheme || theme.id === state.focusedTheme)).map((theme) => ({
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
    btn.addEventListener("click", onClick);
    themeBar.append(btn);
  };
  if (state.focusedTheme) {
    button("← All themes", false, () => openTheme(null));
    return;
  }
  for (const [mode, text] of [["grid", "One shelf each"], ["expanded", "All books"]]) {
    button(text, state.themedMode === mode, () => { state.themedMode = mode; render(); });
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
    tab.setAttribute("aria-selected", active ? "true" : "false");
  }

  // Sync status pill active state
  for (const btn of statusWrap.querySelectorAll(".pill")) {
    const label = btn.textContent.replace(/\s*\(\d+\)$/, "");
    btn.classList.toggle("active", label === state.status);
  }

  const isFiltered = state.status !== "All" || state.type !== "all" || state.year !== "all";
  resetBtn.hidden = !isFiltered;

  const shown = filteredBooks();
  countEl.textContent = `${shown.length} / ${allBooks.length} books`;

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
document.addEventListener("pointerdown", (e) => {
  lastPointerType = e.pointerType || "mouse";
}, { passive: true });

// Mouse and keyboard: the book under the pointer, or in focus, comes out
shelvesRoot.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "touch") pullOut(e.target.shelfItem ?? null);
});
shelvesRoot.addEventListener("pointerleave", (e) => {
  if (e.pointerType !== "touch") pullOut(null);
});
shelvesRoot.addEventListener("focusin", (e) => {
  if (e.target.matches(":focus-visible")) pullOut(e.target.shelfItem ?? null);
});
shelvesRoot.addEventListener("click", (e) => {
  if (e.target.shelfItem) onBookClick(e.target.shelfItem);
});

// Tap anywhere outside an open book to smoothly tuck it back into the shelf
document.addEventListener("click", (e) => {
  if (pulledOut() && !e.target.closest(".book-slot") && modalBackdrop.hidden) {
    pullOut(null);
  }
});

// Horizontal finger-scrub across a shelf row: smoothly glide across spines to reveal covers one by one
let touchStartX = 0;
let touchStartY = 0;
let touchTracking = false;
let touchScrubbing = false;

shelvesRoot.addEventListener("touchstart", (e) => {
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
}, { passive: true });

shelvesRoot.addEventListener("touchmove", (e) => {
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
}, { passive: false });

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
  typeSelect.value = "all";
  yearSelect.value = "all";
  render();
});

modalClose.addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (e) => {
  if (e.target === modalBackdrop) closeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!modalBackdrop.hidden) closeModal();
    else if (pulledOut()) pullOut(null);
    else if (state.view === "themed" && state.focusedTheme) {
      state.focusedTheme = null;
      writeHashRoute();
      render();
    }
  }
});

/** Load the books and draw the shelves. Tries again every 5 s until it works. */
async function init() {
  try {
    readHashRoute();
    const res = await fetch("data/books.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    allBooks = data.books || [];
    for (const book of allBooks) {
      if (book.pageCount > 0) book.spineWidthPx = Math.max(10, Math.min(96, Math.round(4 + .073 * book.pageCount)));
    }
    if (document.getElementById("search-books").disabled) setupSearch(allBooks, openModal);
    buildStatusPills();
    buildYearOptions();
    render();
  } catch (err) {
    countEl.textContent = "Could not load the books.";
    console.error(err);
    setTimeout(init, 5000);
  }
}

init();
