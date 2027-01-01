// Fold common accents without erasing vowel signs or kana voicing marks.
export const searchKey = text =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .normalize("NFC")
    .toLowerCase();
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function setupSearch(books, openDetails) {
  const button = document.getElementById("search-books");
  button.disabled = false;
  const dialog = document.createElement("dialog");
  dialog.className = "library-search";
  dialog.setAttribute("aria-label", "Search all books");
  dialog.innerHTML = `
    <header>
      <input type="search" autofocus placeholder="Search by title or author" aria-label="Title or author"
        autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="matches" aria-autocomplete="list">
      <small role="status"></small>
      <button aria-label="Close search">×</button>
    </header>
    <div class="search-body">
      <div id="matches" role="listbox" aria-label="Books"></div>
      <section aria-label="Selected book">
        <button class="search-cover" aria-label="Open book details"></button>
        <div>
          <button class="search-title"></button>
          <p></p><small></small>
        </div>
      </section>
      <p class="no-matches" hidden>No matching books</p>
    </div>`;
  document.body.append(dialog);
  const input = dialog.querySelector("input");
  const count = dialog.querySelector("header small");
  const list = dialog.querySelector("#matches");
  const preview = dialog.querySelector("section");
  const cover = preview.querySelector(".search-cover");
  const title = preview.querySelector(".search-title");
  const buildEntries = list =>
    [...list]
      .sort(
        (a, b) =>
          collator.compare(a.title, b.title) || collator.compare(a.author ?? "", b.author ?? ""),
      )
      .map((book, index) => ({
        book,
        id: `match-${index}`,
        key: searchKey(`${book.title} ${book.author ?? ""}`),
      }));
  let entries = buildEntries(books);

  let matches = [];
  let selected;

  function buildRow({ book, id }) {
    const row = document.createElement("div");
    row.id = id;
    row.setAttribute("role", "option");
    const name = document.createElement("span");
    name.textContent = book.title;
    const author = document.createElement("small");
    author.textContent = book.author;
    row.append(name, author);
    return row;
  }

  // Rows are added as the reader nears them. An empty block stands in for the
  // rest, so the scrollbar covers every match. A row is at least this tall.
  const rowHeight = 44;
  const unseen = document.createElement("div");
  let shown = 0;
  function addRows(amount) {
    const next = matches.slice(shown, shown + amount);
    for (const entry of next) {
      entry.row ??= buildRow(entry);
      entry.row.setAttribute("aria-posinset", String(++shown));
      entry.row.setAttribute("aria-setsize", String(matches.length));
    }
    unseen.before(...next.map(entry => entry.row));
    unseen.style.height = (matches.length - shown) * rowHeight + "px";
  }
  /** Add rows, and stay at the end of the list if the reader is there. */
  function growList(amount) {
    const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
    addRows(amount);
    if (atEnd) list.scrollTop = list.scrollHeight;
  }
  // The rest is built in small batches while the browser is idle. A jump or a
  // drag then finds the whole list ready, as does the browser's own search.
  const whenIdle = window.requestIdleCallback ?? (run => setTimeout(run, 30));
  let waiting = false;
  function buildRest() {
    if (waiting || !dialog.open || shown >= matches.length) return;
    waiting = true;
    whenIdle(() => {
      waiting = false;
      if (dialog.open) growList(100);
      buildRest();
    });
  }
  function fillView() {
    if (!dialog.open || shown >= matches.length) return;
    const bottom = list.scrollTop + list.clientHeight;
    const gap = bottom + 1000 - unseen.offsetTop;
    if (gap <= 0) return;
    growList(Math.ceil(gap / rowHeight));
  }
  list.addEventListener("scroll", fillView);
  new ResizeObserver(fillView).observe(list);
  // Only the scrollbar is outside the rows. Rows added while it is dragged
  // would change the list's height and stop the drag early.
  list.addEventListener("pointerdown", event => {
    if (event.target === list) addRows(matches.length);
  });

  function select(entry) {
    selected?.row.setAttribute("aria-selected", "false");
    selected = entry;
    preview.hidden = !entry;
    if (!entry) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    if (!entry.row?.isConnected) addRows(50);
    const { row, book } = entry;
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
    title.textContent = book.title;
    preview.querySelector("p").textContent = book.author;
    preview.querySelector("small").textContent = [
      book.status,
      book.yearCompleted,
      book.pageCount && book.pageCount + " pages",
      book.rating,
    ]
      .filter(Boolean)
      .join(" · ");
    cover.setAttribute(
      "aria-label",
      "Open details for " + book.title + (book.author ? " by " + book.author : ""),
    );
    cover.style.color = book.textColor;
    cover.textContent = book.coverImage ? "" : book.title;
    cover.style.backgroundImage = book.coverImage ? `url("${book.coverImage}")` : "none";
    cover.style.backgroundSize = "cover";
    cover.style.backgroundColor = book.spineColor;
  }

  function filter() {
    // Animate only visible rows. The shelf itself stays still during search.
    const motion = matches.length > 0 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const visible = new Map();
    if (motion) {
      for (const { row } of matches.slice(0, shown)) {
        if (row.offsetTop > list.scrollTop + list.clientHeight) break;
        if (row.offsetTop + row.offsetHeight >= list.scrollTop)
          visible.set(row, row.offsetTop - list.scrollTop);
      }
    }
    const terms = searchKey(input.value).trim().split(/\s+/);
    matches = entries.filter(({ key }) => terms.every(term => key.includes(term)));
    list.replaceChildren(unseen);
    shown = 0;
    addRows(50);
    list.scrollTop = 0;
    count.textContent = matches.length + " of " + entries.length;
    dialog.querySelector(".no-matches").hidden = !!matches.length;
    select(matches[0]);
    buildRest();
    if (!motion) return;
    for (const { row } of matches.slice(0, shown)) {
      if (row.offsetTop > list.clientHeight) break;
      row.getAnimations().forEach(animation => animation.cancel());
      const previous = visible.get(row);
      if (previous === row.offsetTop) continue;
      const start =
        previous === undefined
          ? { opacity: 0 }
          : { transform: "translateY(" + (previous - row.offsetTop) + "px)" };
      row.animate([start, { opacity: 1, transform: "none" }], {
        duration: 145,
        easing: "ease-out",
      });
    }
  }

  // On phones the software keyboard can cover the lower part of a full-screen dialog.
  function fitKeyboard() {
    if (dialog.open && window.visualViewport) {
      dialog.style.maxHeight = window.visualViewport.height + "px";
    }
  }
  window.visualViewport?.addEventListener("resize", fitKeyboard);

  function open() {
    input.value = "";
    select(undefined);
    matches = [];
    list.replaceChildren(); // Or the browser lays out every row of last time first
    dialog.showModal();
    filter();
    input.focus();
    fitKeyboard();
  }
  function details() {
    if (!selected) return;
    dialog.close();
    openDetails(selected.book);
  }
  button.onclick = open;
  dialog.querySelector("header button").onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target === dialog) dialog.close();
  };
  title.onclick = details;
  cover.onclick = details;
  input.oninput = filter;
  list.onclick = event => {
    const row = event.target.closest('[role="option"]');
    if (!row) return;
    const entry = matches.find(item => item.row === row);
    if (selected === entry) details();
    else select(entry);
  };
  input.onkeydown = event => {
    if (event.isComposing || !selected) return;
    if (event.key === "Enter") {
      event.preventDefault();
      details();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = matches.indexOf(selected) + (event.key === "ArrowDown" ? 1 : -1);
    if (matches[next]) select(matches[next]);
  };
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  document.addEventListener("keydown", event => {
    if (
      event.key !== "/" ||
      dialog.open ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      document.querySelector("dialog[open]") ||
      event.target.closest("input,textarea,select,[contenteditable]")
    )
      return;
    event.preventDefault();
    open();
  });

  return {
    setBooks(nextBooks) {
      entries = buildEntries(nextBooks);
      matches = [];
      select(undefined);
      if (dialog.open) filter();
    },
  };
}
