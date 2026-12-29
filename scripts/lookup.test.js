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

test("cover downloads resolve relative redirects and reject missing destinations", async t => {
  const paths = [];
  t.mock.method(globalThis, "fetch", async url => {
    paths.push(url.pathname);
    return new Response(null, {
      status: 302,
      headers: paths.length === 1 ? { location: "../new.jpg" } : {},
    });
  });
  await assert.rejects(
    fetchCover("https://covers.openlibrary.org/books/old.jpg"),
    /Missing cover address/,
  );
  assert.deepEqual(paths, ["/books/old.jpg", "/new.jpg"]);
});

test("cover redirect loops stop after five hops", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async url => {
    if (fetch.mock.callCount() > 6) throw Error("Redirect limit exceeded");
    return Response.redirect(url);
  });
  await assert.rejects(
    fetchCover("https://covers.openlibrary.org/a.jpg"),
    /Too many cover redirects/,
  );
  assert.equal(fetch.mock.callCount(), 6);
});
