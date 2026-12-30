# Product principles

Anyone should be able to turn a collection into a personal 3D library to browse and share. One export should be enough, even without pictures.

## Approved direction

These are product decisions. The [setup guide](../README.md) describes what works today.

- **Let readers try their own books first.** Open an export in the browser without installation, terminal commands or registration. Keep the collection in the browser unless the reader chooses to share data.
- **Charge for convenience.** Keep the full experience free and open source for people who host it themselves. Offer optional accounts with paid hosting, storage and automatic syncing.
- **Welcome a first collection.** A reader with a stack of books should be able to start as easily as someone with an existing export.
- **Offer curated choices.** Let readers combine shelf materials, room styles, lighting, decorations and arrangements without having to design a room from scratch.
- **Make editions recognizable.** Use real covers and readily available spine photos that match the edition. Otherwise draw a spine inspired by the cover. Follow the [artwork priorities](DESIGN.md#make-books-recognizable-at-spine-width) for custom and missing images.
- **Share by link.** Visitors can browse without an account. Leave out feeds, followers and likes.

Use Library Bookshelf to try ideas. Bring improvements here once they work reliably for other readers and collections.

## Start with the reader’s data

- Accept Goodreads, StoryGraph and Notion CSVs without connecting an account. Leave the original alone so readers can rebuild from a fresh export.
- Keep unfinished books visible. Group duplicate editions so they don’t crowd the shelf, but preserve reads from different years. A reader looking back through the years should see a favorite each time it returns.
- Make artwork optional. An offline import gets a spine for every book. Readers can improve a few favorites at a time, and their own pictures survive rebuilds.

## Keep the reader in control

- A fresh import works locally without sign-in, tracking or sync. Catalog lookups require a choice. Reusing an import also reuses that choice. Keep ratings, dates and reading status out of lookup requests.
- Ask separately about assistant-made spines. That work can share covers and titles and use the reader’s subscription.
- Publishing is a separate decision. Anyone with access to the finished site can download the whole library, even books hidden by filters.

See the [import and lookup rules](../README.md#bring-your-books) and [what publishing exposes](../README.md#choose-where-to-keep-it).

## Support browsing and finding

Year and genre offer two ways to rediscover books. Combine status, type and year filters to narrow the shelves, with one Reset to undo them. Search always covers the entire library so a forgotten filter can’t hide a known book.

## Goals

Baseline from the documented workflow on 29 December 2026. Timing checks use separate starting points for importing a collection and reopening a finished shelf.

| Outcome | Target | Check | Baseline |
| --- | --- | --- | --- |
| First personal shelf | Under 60 seconds | Time from selecting an export until a reader can pull out their first book. | Browser import unavailable |
| Setup | No technical steps | Have a first-time reader import and browse without installing tools or using a terminal. | Requires Node.js and terminal commands |
| Collection building | 8 of 8 methods | Add a known book by each method below and find it on the shelf. | 2 supported, Goodreads and Notion |
| Visible spines | 100% | Inspect every displayed book, including books without covers, for a visible spine. | Unmeasured |
| Returning to a shelf | Under 3 seconds | Time from opening an existing shelf until a book responds to selection. | Unmeasured |
| Account-free browsing | No registration | Create a local shelf and open a shared link as a signed-out visitor. | Local browsing works without registration |
| Privacy | Zero collection data sent without consent | Inspect network requests during import and browsing with external services disabled. | Unverified |
| Sharing | Under 30 seconds | From a finished shelf, time how long it takes to obtain a link that opens for a signed-out visitor. | Manual hosting required, time unmeasured |

## Development order

1. **Browser import.** Start with Goodreads, StoryGraph and Notion exports, without installation or registration.
2. **Collection building.** Add manual title search, Hardcover, LibraryThing, generic spreadsheets and barcode scanning.
3. **Visual quality.** Improve covers and spines and add curated room and shelf options.
4. **Sharing.** Make it easy to share a finished shelf by link.
5. **Managed service.** Offer optional accounts, paid hosting, storage and automatic syncing.

## Open questions for Zakir

- Should an unfamiliar status be flagged instead of silently becoming Want to Read?
- Should two reads of the same book in one year ever get separate places?

## Offline goal checks

The Chromium room test times opening and selecting a demo book and importing
a sample CSV through opening its first book. It checks every demo book has a
visible slot and artwork or fallback text in the non-WebGL view. During local
imports any attempted external HTTP request fails the test. These measurements
cover the fixtures and do not estimate load times for a reader's full library.
