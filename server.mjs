import http from 'node:http';
import { readFile, readdir, mkdir, rename, writeFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cases, readCase } from './src/cases.mjs';
import { pasted, unavailable } from './src/inspect.mjs';
import { publicUrl } from './src/public-web.mjs';
import { gatewayBase } from './src/connectors.mjs';
import { runRoom } from './src/room.mjs';
const root = fileURLToPath(new URL('./', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};
const err = (status, message) => Object.assign(new Error(message), { status });
async function readJson(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw err(415, 'Use a JSON request.');
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > 65000) throw err(413, 'The input is too long. Paste a shorter offer.');
    chunks.push(c);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw err(400, 'The request was not valid JSON.');
  }
  if (!data || Array.isArray(data) || typeof data !== 'object') throw err(400, 'Choose an inspection mode.');
  return data;
}
async function assets() {
  const files = new Map();
  async function walk(path, prefix) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(join(path, entry.name), prefix + entry.name + '/');
      else if (entry.isFile() && types[extname(entry.name)])
        files.set(prefix + entry.name, join(path, entry.name));
    }
  }
  await walk(join(root, 'public'), '/');
  files.set('/', join(root, 'public', 'index.html'));
  for (const f of ['numhack.md', 'winter-draw.txt', 'studio-grant.txt'])
    files.set('/specimens/' + f, join(root, 'data/sources', f));
  return files;
}
async function reserve(dir) {
  const day = new Date().toISOString().slice(0, 10),
    path = join(dir, 'budget.json');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let previous;
  try {
    previous = JSON.parse(await readFile(path, 'utf8'));
    if (!Number.isSafeInteger(previous.count) || previous.count < 0) throw new Error('Invalid budget');
  } catch (e) {
    if (e.code !== 'ENOENT')
      throw err(503, 'The room could not verify its usage limit. Try a recorded case.');
  }
  const count = previous?.day === day ? previous.count : 0;
  if (count >= 12)
    throw err(
      429,
      'The live room has reached its 12-check UTC daily limit. Recorded cases and pasted text still work.',
    );
  await writeFile(path + '.tmp', JSON.stringify({ day, count: count + 1 }), { mode: 0o600 });
  await rename(path + '.tmp', path);
}

export async function createDesk({ env = process.env, room = runRoom } = {}) {
  const files = await assets();
  const live = env.FP_LIVE === '1';
  const config = live
    ? {
        gateway: gatewayBase(env.FP_TAVILY_GATEWAY, 'tavily'),
        modelGateway: env.FP_MODEL_GATEWAY ? gatewayBase(env.FP_MODEL_GATEWAY, 'ollama') : null,
        model: env.FP_MODEL || null,
      }
    : null;
  if (config?.modelGateway && !config.model)
    throw new Error('Set FP_MODEL to the model enabled for the optional reader.');
  let busy = false;
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
    );
    const json = (status, body) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify(body));
    };
    try {
      const path = new URL(req.url, 'http://desk.invalid').pathname;
      if (path === '/api/desk' && req.method === 'GET') return json(200, { live, cases, policy: '1.0' });
      if (path === '/api/inspect') {
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          throw err(405, 'Use POST to inspect an offer.');
        }
        if (req.headers['sec-fetch-site'] === 'cross-site')
          throw err(403, 'Open the inspection desk to submit an offer.');
        if (req.headers.origin) {
          let host;
          try {
            host = new URL(req.headers.origin).host;
          } catch {
            throw err(403, 'Invalid request origin.');
          }
          if (
            ![
              req.headers.host,
              String(req.headers['x-forwarded-host'] ?? '')
                .split(',')[0]
                .trim(),
            ].includes(host)
          )
            throw err(403, 'Open the inspection desk to submit an offer.');
        }
        const body = await readJson(req);
        if (body.mode === 'case') {
          const r = readCase(body.caseId);
          if (!r) throw err(404, 'That case is not on file.');
          return json(200, r);
        }
        if (body.mode === 'paste') {
          if (typeof body.text !== 'string' || body.text.trim().length < 8)
            throw err(422, 'Paste the headline and at least one line of terms.');
          if (Buffer.byteLength(body.text) > 20000) throw err(413, 'Use at most 20 KB of offer text.');
          return json(200, pasted(body.text));
        }
        if (body.mode !== 'url') throw err(400, 'Choose Offer link or Paste text.');
        let url;
        try {
          url = publicUrl(body.url);
        } catch (e) {
          throw err(422, e.message);
        }
        if (!live)
          return json(
            200,
            unavailable(
              url.hostname,
              'This desk is in demo mode. A live URL check needs a Fly Sprite with its Tavily connector enabled. No page was fetched.',
            ),
          );
        if (busy) throw err(429, 'The reading room is busy. Retry in a moment or open a recorded case.');
        busy = true;
        try {
          await reserve(env.FP_STATE_DIR ?? join(homedir(), '.local/state/fine-print'));
          try {
            return json(200, await room(url.href, config));
          } catch (e) {
            return json(200, unavailable(url.hostname, e.message));
          }
        } finally {
          busy = false;
        }
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw err(405, 'Method not supported.');
      if (!files.has(path)) throw err(404, 'No such page or source file.');
      const file = files.get(path),
        bytes = await readFile(file);
      res.writeHead(200, {
        'content-type': types[extname(file)],
        'content-length': bytes.length,
        'cache-control': path.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (e) {
      if (!res.headersSent)
        json(e.status || 500, {
          error: e.status ? e.message : 'The inspection could not be completed. No verdict was issued.',
        });
      else res.end();
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 60;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await createDesk();
  const port = Number(process.env.PORT ?? 8080);
  server.listen(port, '0.0.0.0', () =>
    console.log(
      `Fine Print inspection desk listening on ${port} (${process.env.FP_LIVE === '1' ? 'Sprite connector configured' : 'offline demo'}).`,
    ),
  );
}
