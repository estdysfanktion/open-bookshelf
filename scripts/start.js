import { existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { books } from "./build.js";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const types = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(req.url.split("?")[0]);
  } catch {
    return res.writeHead(400).end();
  }
  const file = path === "/" ? "/index.html" : path;
  if (
    req.headers.host !== "127.0.0.1:4173" ||
    !/^\/(demo\/(?:cover|spine)-[0-9]+\.jpg|covers\/[\w-]+\.(?:jpg|png)|art\/(?:covers|spines)\/[^/\\]+\.jpg|index\.html|styles\.css|app\.js|search\.js|room\.js|spine\.js|import\.js|csv-parse-sync\.js|fonts\/[\w-]+\.(?:css|woff2)|three\.(module|core)\.js|data\/books\.json)$/.test(
      file,
    )
  ) {
    return res.writeHead(404).end();
  }
  try {
    const body = await readFile("dist" + file);
    res
      .writeHead(200, { "Content-Type": types[extname(file)], "Cache-Control": "no-store" })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
});

/** After the first import with covers, ask once how the spines should look. The automatic ones are already in place. */
async function askAboutSpines() {
  const asked = "cache/asked-about-spines";
  const mine = books.some(book => book.artName && book.coverImage);
  if (!mine || !process.stdin.isTTY || existsSync(asked) || existsSync("art/spines.json")) return;
  console.log(`
How should your spines look?

  1  Look-alike, closest to the preview. An AI assistant looks for each real spine
     and otherwise makes its best guess from the front cover. Uses your own subscription.
  2  Automatic. Cloth bindings and small covers, ready right now and free.
`);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question("Type 1 or 2 and press Enter (2): ");
  prompt.close();
  writeFileSync(asked, "");
  console.log(
    answer.trim() === "1"
      ? `
Your shelf has automatic spines until the look-alikes are ready. Open an AI assistant that can
work with files on this computer, such as Claude Code, Codex or Gemini CLI, in this folder. Tell it:

  Read SPINES.md and make look-alike spines for my books.
`
      : "\nChanged your mind later? SPINES.md explains the look-alike spines.\n",
  );
}

await askAboutSpines();
server.listen(4173, "127.0.0.1", () =>
  console.log("Open http://127.0.0.1:4173 and press Ctrl+C here to stop."),
);
