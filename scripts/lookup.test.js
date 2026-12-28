import test from "node:test";
import assert from "node:assert/strict";
import { fetchCover } from "./lookup.js";

test("cover downloads check both the original host and redirects", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url.hostname, options.redirect]);
    return Response.redirect("https://unrelated.invalid/cover.jpg");
  });
  await assert.rejects(fetchCover("https://s4.anilist.co.invalid/a.jpg"), /Unexpected cover/);
  await assert.rejects(fetchCover("https://covers.openlibrary.org/a.jpg"), /Unexpected cover/);
  assert.deepEqual(requests, [["covers.openlibrary.org", "manual"]]);
});
