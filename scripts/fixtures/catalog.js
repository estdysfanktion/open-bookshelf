// Preloaded only in the synthetic import process. No requests leave the test.
import timers from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

// Waits end at once, but the clock moves on as if they took their time
const clock = performance.now.bind(performance);
let waited = 0;
performance.now = () => clock() + waited;
timers.setTimeout = async ms => {
  waited += ms;
};
syncBuiltinESMExports();
let attempts = 0,
  missing = 0;
globalThis.fetch = async input => {
  const url = new URL(input);
  switch (url.hostname) {
    case "openlibrary.org":
      if (process.env.FAIL_ISBN && url.searchParams.get("q").startsWith("isbn:")) {
        return new Response(null, { status: 503 });
      }
      return Response.json({
        docs: [
          { isbn: ["1234567890"], cover_i: 7, subject: ["Magic"] },
          { isbn: ["9876543210"], cover_i: 8 },
          { isbn: ["1234567891"], cover_i: 9 },
        ],
      });
    case "covers.openlibrary.org":
      if (url.pathname.includes("/9-")) {
        missing++;
        return new Response(null, { status: 404 });
      }
      if (url.pathname.includes("/7-"))
        return new Response(readFileSync("examples/demo/cover-1.jpg"));
      return new Response(
        await sharp({ create: { width: 40, height: 60, channels: 3, background: "white" } })
          .jpeg()
          .toBuffer(),
      );
    case "graphql.anilist.co":
      // Stop an unbounded retry regression even if the caller swallows errors.
      if (++attempts > 10) throw Error("Retry limit exceeded");
      return new Response(null, { status: 429 });
    default:
      throw Error("Unexpected request");
  }
};
process.on("exit", () => {
  writeFileSync("requests.json", JSON.stringify({ attempts, missing }));
});
