#!/usr/bin/env node
// Local authoring server for the Naedori glyph maker. Serves the editor,
// reads/writes world/language/script/glyphs.json, and builds the TTF into
// world/language/script/ with fontTools. Binds to localhost only.
//
//   node site/tools/glyph-server.mjs        (PORT=xxxx to change the port)
//
// TTF builds need a Python venv once:
//   python3 -m venv site/tools/.venv
//   site/tools/.venv/bin/pip install -r site/tools/glyph-maker/requirements.txt

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const EDITOR = path.join(here, 'glyph-maker');
const SCRIPT_DIR = path.join(ROOT, 'world/language/script');
const GLYPHS = path.join(SCRIPT_DIR, 'glyphs.json');
const PYTHON = path.join(here, '.venv/bin/python');
const BUILD = path.join(EDITOR, 'build_font.py');
const PORT = Number(process.env.PORT) || 4801;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
};

// Pretty JSON with each point ([x, y] or [x, y, 1]) and each key list on one line.
function formatGlyphs(data) {
  const num = '-?\\d+(?:\\.\\d+)?';
  return JSON.stringify(data, null, 2)
    .replace(new RegExp(`\\[\\s*(${num}),\\s*(${num})(?:,\\s*(${num}))?\\s*\\]`, 'g'), (_, x, y, c) => (c ? `[${x}, ${y}, ${c}]` : `[${x}, ${y}]`))
    .replace(/\[\s*(?:"[^"\n]{0,20}",?\s*)+\]/g, (m) => JSON.stringify(JSON.parse(m)).replace(/","/g, '", "')) + '\n';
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

async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

const fontPath = (name) => {
  const base = path.basename(String(name || ''));
  return /^[a-z0-9-]+\.ttf$/.test(base) ? path.join(SCRIPT_DIR, base) : null;
};

function buildFont(spec, out) {
  return new Promise((resolve, reject) => {
    const py = spawn(PYTHON, [BUILD, out], { cwd: EDITOR });
    let stdout = '', stderr = '';
    py.stdout.on('data', (d) => (stdout += d));
    py.stderr.on('data', (d) => (stderr += d));
    py.on('error', () => reject(new Error(
      'Python environment missing. Run:\n  python3 -m venv site/tools/.venv\n  site/tools/.venv/bin/pip install -r site/tools/glyph-maker/requirements.txt')));
    py.on('close', (code) => (code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr.trim().split('\n').slice(-3).join('\n') || `exit ${code}`))));
    py.stdin.end(JSON.stringify(spec));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/api/glyphs') {
      if (req.method === 'GET') {
        try {
          return send(res, 200, await fs.readFile(GLYPHS, 'utf8'), MIME['.json']);
        } catch (e) {
          if (e.code === 'ENOENT') return send(res, 404, 'No glyphs yet');
          throw e;
        }
      }
      if (req.method === 'PUT') {
        const data = JSON.parse(await readBody(req));
        if (data.format !== 'kelisor-glyphs' || typeof data.slots !== 'object') return send(res, 400, 'Not a Kelisor glyph file');
        await writeAtomic(GLYPHS, formatGlyphs(data));
        return send(res, 204, '');
      }
      return send(res, 405, 'Method not allowed');
    }

    if (url.pathname === '/api/font') {
      if (req.method === 'POST') {
        const { file, spec } = JSON.parse(await readBody(req));
        const out = fontPath(file);
        if (!out || !spec?.glyphs) return send(res, 400, 'Bad font request');
        const tmp = out.replace(/\.ttf$/, '.tmp.ttf');
        await fs.mkdir(SCRIPT_DIR, { recursive: true });
        const info = await buildFont(spec, tmp);
        await fs.rename(tmp, out);
        console.log(`built ${path.relative(ROOT, out)} ${info}`);
        return send(res, 200, JSON.stringify({ file: path.relative(ROOT, out), ...JSON.parse(info || '{}') }), MIME['.json']);
      }
      if (req.method === 'GET') {
        const file = fontPath(url.searchParams.get('file'));
        if (!file) return send(res, 400, 'Bad font name');
        try {
          return send(res, 200, await fs.readFile(file), MIME['.ttf']);
        } catch {
          return send(res, 404, 'Font not built yet');
        }
      }
      return send(res, 405, 'Method not allowed');
    }

    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.join(EDITOR, rel);
    if (!file.startsWith(EDITOR + path.sep) || file.endsWith('.py')) return send(res, 403, 'Forbidden');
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
  console.log(`Naedori glyph maker: http://localhost:${PORT}`);
  console.log(`Glyph file: ${path.relative(process.cwd(), GLYPHS) || GLYPHS}`);
});
