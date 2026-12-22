// A small local server: node tools/serve.mjs [port], then http://127.0.0.1:<port>/ambient/ (a subpath, as on GitHub Pages).
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPE = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

/** @param {{port?: number, base?: string, swap?: (path: string) => string|null}} [o] swap: another file for a path (the tests' WAVs) */
export function serve({ port = 0, base = '/ambient/', swap = () => null } = {}) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/') { res.writeHead(302, { location: base }); res.end(); return; }
    const rel = path.startsWith(base) ? normalize(path.slice(base.length) || 'index.html') : '..';
    const file = swap(rel) || join(ROOT, rel);
    if (rel.startsWith('..') || rel.split(sep).some((x) => x.startsWith('.')) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const { size } = statSync(file);
    const head = { 'content-type': TYPE[extname(file)] || 'text/plain; charset=utf-8', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (m && +m[1] < size) {
      const from = +m[1], to = m[2] ? Math.min(+m[2], size - 1) : size - 1;
      res.writeHead(206, { ...head, 'content-range': `bytes ${from}-${to}/${size}`, 'content-length': to - from + 1 });
      createReadStream(file, { start: from, end: to }).pipe(res);
    } else {
      res.writeHead(200, { ...head, 'content-length': size });
      createReadStream(file).pipe(res);
    }
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}${base}`, close: () => server.close() })); });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) serve({ port: Number(process.argv[2]) || 8620 }).then((s) => console.log(s.url));
