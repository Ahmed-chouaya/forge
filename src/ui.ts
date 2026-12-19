import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { basename, resolve, sep } from "node:path";
import { listRepos } from "./config.ts";
import { evidenceDir, readRuns } from "./runs.ts";
import { stats } from "./stats.ts";

const page = fileURLToPath(new URL("./ui.html", import.meta.url));
const EVIDENCE_FILES: Record<string, string> = { "screenshot.png": "image/png", "video.webm": "video/webm" };

function json(res: import("node:http").ServerResponse, value: unknown) {
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

export function serveUi(port: number) {
  const server = createServer((req, res) => {
    if (req.method !== "GET") {
      res.writeHead(405).end("read-only");
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const repos = listRepos();
    const repoAt = (i: string | null) => (i !== null && /^\d+$/.test(i) ? repos[Number(i)] : undefined);
    try {
      if (url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(readFileSync(page));
      } else if (url.pathname === "/api/repos") {
        json(res, repos.map((root, i) => ({ i, root, name: basename(root), exists: existsSync(root), stats: existsSync(root) ? stats(root) : null })));
      } else if (url.pathname === "/api/runs") {
        const root = repoAt(url.searchParams.get("repo"));
        if (!root) return void res.writeHead(404).end("unknown repo");
        json(res, readRuns(root).slice(-200).reverse());
      } else if (url.pathname.startsWith("/evidence/")) {
        const [, , i, runId, featureDir, file] = url.pathname.split("/").map(decodeURIComponent);
        const root = repoAt(i ?? null);
        const type = file ? EVIDENCE_FILES[file] : undefined;
        if (!root || !type || !runId || !featureDir) return void res.writeHead(404).end();
        const base = resolve(evidenceDir(root));
        const target = resolve(base, runId, featureDir, file);
        if (!target.startsWith(base + sep) || !existsSync(target)) return void res.writeHead(404).end();
        res.writeHead(200, { "content-type": type, "content-length": statSync(target).size });
        createReadStream(target).pipe(res);
      } else {
        res.writeHead(404).end();
      }
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });
  server.listen(port, "127.0.0.1", () => console.log(`forge ui: http://127.0.0.1:${port}`));
  return server;
}
