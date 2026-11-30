#!/usr/bin/env node
// Serves DIST_DIR under /weight-app/ on PORT, like GitHub Pages. Used only by the compiled-artifact checks.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
// Port 4280: WebKit blocks 4190 (ManageSieve) as a restricted port, which made every WebKit navigation hang.
const PORT = Number(process.env.PORT ?? 4280), BASE = '/weight-app/', ROOT = resolve(process.env.DIST_DIR ?? 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.startsWith(BASE)) { res.writeHead(302, { Location: BASE }); return res.end(); }
  let rest = decodeURIComponent(url.pathname.slice(BASE.length));
  if (!rest || rest.endsWith('/')) rest += 'index.html';
  const f = join(ROOT, normalize(rest).replace(/^(\.\.[/\\])+/, ''));
  try {
    if (!f.startsWith(ROOT) || !(await stat(f)).isFile()) throw new Error();
    res.writeHead(200, { 'Content-Type': TYPES[extname(f)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(await readFile(f));
  } catch { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>404</title><p>Not found</p>'); }
}).listen(PORT, () => console.log(`serving ${ROOT} at http://localhost:${PORT}${BASE}`));
