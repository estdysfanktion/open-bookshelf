# Product principles

Open Bookshelf turns a reading history into a shelf you can browse and keep. A useful first shelf should take one export, even if it has no pictures.

## Start with the reader’s data

- Accept Goodreads and Notion CSVs without connecting an account. Leave the original alone so readers can rebuild from a fresh export.
- Keep unfinished books visible. Group duplicate editions so they don’t crowd the shelf, but preserve reads from different years. A reader looking back through the years should see a favorite each time it returns.
- Make artwork optional. An offline import gets a spine for every book. Readers can improve a few favorites at a time, and their own pictures survive rebuilds.

## Keep the reader in control

- A fresh import works locally without sign-in, tracking or sync. Catalog lookups require a choice. Reusing an import also reuses that choice. Keep ratings, dates and reading status out of lookup requests.
- Ask separately about assistant-made spines. That work can share covers and titles and use the reader’s subscription.
- Publishing is a separate decision. Anyone with access to the finished site can download the whole library, even books hidden by filters.

See the [import and lookup rules](../README.md#bring-your-books) and [what publishing exposes](../README.md#choose-where-to-keep-it).

## Support browsing and finding

Year and genre offer two ways to rediscover books. Combine status, type and year filters to narrow the shelves, with one Reset to undo them. Search always covers the entire library so a forgotten filter can’t hide a known book.

## Open questions for Zakir

- Should an unfamiliar status be flagged instead of silently becoming Want to Read?
- Should two reads of the same book in one year ever get separate places?
