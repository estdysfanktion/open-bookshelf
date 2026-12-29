# Regression checks

Run on Node 22 from the repository root.

```sh
npm ci
for file in scripts/*.js src/*.js; do node --check "$file" || exit 1; done
npm test
npm run build -- demo
npx --no-install playwright-core install --only-shell chromium
npm run test:room
```

On a minimal Linux runner add `--with-deps` to the browser install. After installation the checks run offline. The demo build replaces `dist/` with the public sample shelf. Tests build in temporary folders with synthetic CSV data, stubbed catalog responses and public demo art. Chromium loads the generated site through intercepted requests. No server or GPU is required.

## Evidence at d3072f7

Reviewed seven main commits from 5fc5482, both original commits of [PR #1](https://github.com/estdysfanktion/open-bookshelf/pull/1), and the GitHub issue list. No other issues, reviews, reverts or distinct remote branches supplied incidents. The PR head and squash have identical trees.

The PR explicitly reports the first four symptoms on 805 books. The lighting commit describes the fifth. The remaining eight are inferred from corrected behavior in the diffs, not additional user reports. Count each failure once across the PR, squash and tests. Exclude new options, visual preferences, documentation and general redesigns.

| Failure | Fix | Red check and evidence |
| --- | --- | --- |
| Unfinished treated as wanted | 5e14484 | Existing import test, remove did-not-finish alias |
| Manga shelf ignored | 5e14484 | Existing import test, classify by binding alone |
| Untagged books all in Other | 5e14484 | Build at fb58466 returned other instead of fantasy |
| No covers on import | 5e14484 | Build at fb58466 had no published cover |
| Lighting reloads pictures | fb58466 | Room at 7123f05 assigned the spine twice instead of once |
| Duplicate editions | 5e14484 | Existing import test, return all entries |
| Series and long subtitles crowd spine titles | 5e14484 | Existing import test, return full title |
| Symbol replaces surname | 5e14484 | New import test, take final token |
| Cat hides shelf count | c65910e | Room at 7123f05 omitted the count |
| Unused art copied to public files | c65910e | Build at 5e14484 published unused.jpg |
| Placeholder published as cover | c65910e | Build at 5e14484 published covers/8.jpg |
| Repeated requests for missing covers | c65910e | Build at 5e14484 requested a 404 again on rebuild |
| Persistent 429 retries indefinitely | c65910e | Build at 5e14484 reached the fixture cutoff of 11 attempts |

Four existing checks detected the corresponding import reversions. Nine additional cases failed under the new checks, eight with historical code and one with the surname reversion. The existing size test also caught an always-true image predicate, but could not catch bypassing validation in the downloader. Count that case only under new coverage. No CI workflow existed at baseline.

To replay, use a disposable copy with current dependencies and tests. Overlay historical production files with `git archive REV scripts src | tar xf -` in that copy, retaining the new fixtures and checks. Run `node --test scripts/build.test.js` or `npm run test:room`. For 5e14484 fetch `refs/pull/1/head` first. For import cases restore current files and apply each table reversion separately before running `node --test scripts/import.test.js`.

All 13 selected behaviors failed as expected, with no estimates added. This measures the recorded examples only. It cannot establish coverage of unreported bugs, real catalog quality, pixel appearance, other browsers or the private library. The room check observes image assignments and canvas text placement, not screenshots.
