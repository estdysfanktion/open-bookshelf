import "./build.js";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const types = { ".jpg": "image/jpeg", ".png": "image/png", ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const server = createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(req.url.split("?")[0]);
  } catch {
    return res.writeHead(400).end();
  }
  const file = path === "/" ? "/index.html" : path;
  if (req.headers.host !== "127.0.0.1:4173" || !/^\/(demo\/(?:cover|spine)-[0-9]+\.jpg|covers\/[\w-]+\.(?:jpg|png)|art\/(?:covers|spines)\/[^/\\]+\.jpg|index\.html|styles\.css|app\.js|search\.js|room\.js|three\.(module|core)\.js|data\/books\.json)$/.test(file)) {
    return res.writeHead(404).end();
  }
  try {
    const body = await readFile("dist" + file);
    res.writeHead(200, { "Content-Type": types[extname(file)], "Cache-Control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(4173, "127.0.0.1", () => console.log("Open http://127.0.0.1:4173 and press Ctrl+C here to stop."));
