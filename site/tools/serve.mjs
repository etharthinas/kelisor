#!/usr/bin/env node
// Local authoring server for the Kelisor map editor. Serves the editor and
// reads/writes world/geography/map.json. Binds to localhost only.
//
//   node site/tools/serve.mjs        (PORT=xxxx to change the port)

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const EDITOR = path.join(here, 'map-editor');
const MAP = path.join(ROOT, 'world/geography/map.json');
const LEXICON = path.join(ROOT, 'world/language/lexicon');
const PORT = Number(process.env.PORT) || 4800;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

// Pretty JSON, but with coordinate pairs and short string arrays on one line,
// so the file stays readable and diffs cleanly. Terrain rows stay one per line.
function formatMap(data) {
  const num = '-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?';
  return JSON.stringify(data, null, 2)
    .replace(new RegExp(`\\[\\s*(${num}),\\s*(${num})\\s*\\]`, 'g'), '[$1, $2]')
    .replace(/\[\s*(?:"[^"\n]{0,40}",?\s*)+\]/g, (m) => JSON.stringify(JSON.parse(m)).replace(/","/g, '", "')) + '\n';
}

async function readLexicon() {
  const out = [];
  for (const file of await fs.readdir(LEXICON)) {
    if (!file.endsWith('.md')) continue;
    const text = await fs.readFile(path.join(LEXICON, file), 'utf8');
    const get = (k) => text.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim().replace(/^"(.*)"$/, '$1');
    const form = get('form');
    if (form) out.push({ form, gloss: get('gloss'), status: get('status'), file });
  }
  return out;
}

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

async function readBody(req, limit = 32 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('Request too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/api/map') {
      if (req.method === 'GET') {
        try {
          return send(res, 200, await fs.readFile(MAP, 'utf8'), MIME['.json']);
        } catch (e) {
          if (e.code === 'ENOENT') return send(res, 404, 'No map yet');
          throw e;
        }
      }
      if (req.method === 'PUT') {
        const data = JSON.parse(await readBody(req));
        if (data.format !== 'kelisor-map' || !Array.isArray(data.terrain) || !Array.isArray(data.features))
          return send(res, 400, 'Not a Kelisor map');
        await fs.mkdir(path.dirname(MAP), { recursive: true });
        const tmp = MAP + '.tmp';
        await fs.writeFile(tmp, formatMap(data));
        await fs.rename(tmp, MAP);
        console.log(`saved ${path.relative(ROOT, MAP)} (${data.features.length} features)`);
        return send(res, 204, '');
      }
      return send(res, 405, 'Method not allowed');
    }

    if (url.pathname === '/api/lexicon') return send(res, 200, JSON.stringify(await readLexicon()), MIME['.json']);

    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.join(EDITOR, rel);
    if (!file.startsWith(EDITOR + path.sep)) return send(res, 403, 'Forbidden');
    try {
      return send(res, 200, await fs.readFile(file), MIME[path.extname(file)] || 'application/octet-stream');
    } catch {
      return send(res, 404, 'Not found');
    }
  } catch (e) {
    console.error(e);
    send(res, 500, String(e.message || e));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Kelisor map editor: http://localhost:${PORT}`);
  console.log(`Map file: ${path.relative(process.cwd(), MAP) || MAP}`);
});
