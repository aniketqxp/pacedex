// Local fixture server: actual Worker routes, synthetic in-memory data, no provider connections.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import worker from '../src/worker.js';
import { createDemoEnv } from './lib/fixtures.mjs';

const root = resolve(fileURLToPath(new URL('../public/', import.meta.url)));
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const banner = '<div role="status" style="position:sticky;top:0;z-index:99999;background:#ffe08a;color:#231800;padding:10px;text-align:center;font:700 14px system-ui">Synthetic local fixture &middot; no provider connection</div>';
const assets = { async fetch(request) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return new Response('Bad path', { status: 400 }); }
  const path = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (path !== root && !path.startsWith(root + sep)) return new Response('Not found', { status: 404 });
  try {
    let content = await readFile(path);
    if (pathname === '/' || pathname === '/index.html') content = Buffer.from(content.toString('utf8').replace(/<body([^>]*)>/i, `<body$1>${banner}`));
    return new Response(content, { headers: { 'Content-Type': mime[extname(path).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' } });
  } catch { return new Response('Not found', { status: 404 }); }
} };

export async function createLocalServer() {
  const env = await createDemoEnv(assets);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 1024 * 1024) { res.writeHead(413); res.end('Request too large'); return; } chunks.push(chunk); }
      const body = Buffer.concat(chunks);
      const request = new Request(url, { method: req.method, headers: req.headers, ...(['GET', 'HEAD'].includes(req.method) ? {} : { body }) });
      const response = await worker.fetch(request, env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch { if (!res.headersSent) res.writeHead(500); res.end('Local fixture error'); }
  });
  return { server, env };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 8791);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535');
  const { server } = await createLocalServer();
  server.listen(port, '127.0.0.1', () => console.log(`Synthetic local fixture: http://127.0.0.1:${port}/#key=local-demo (no provider connection)`));
}
