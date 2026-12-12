#!/usr/bin/env node
// Local server for the translation workbench. Serves the tool and reads/writes:
//   meta/translation/<BOOK>/<ccc>.json   glossed verses (process work, never shipped)
//   world/language/grammar/*.md          grammar rules (the ledger)
//   world/language/lexicon/*.md          lexicon (adds tentative entries on request)
// Source texts live in site/tools/.cache/ (gitignored):
//   WEB (public domain), downloaded once from eBible.org.
//   ESV, fetched one verse at a time from api.esv.org when ESV_API_KEY is set.
//   The ESV cache is capped by the API terms: 500 verses total, and never half of a book.
//
//   ESV_API_KEY=xxxx node site/tools/translate-server.mjs     (PORT=xxxx to change the port)

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readLexicon, addLexiconEntry, saveLexiconEntry, deleteLexiconEntry } from './lexicon.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const APP = path.join(here, 'translator');
const TRANS = path.join(ROOT, 'meta/translation');
const RULES = path.join(ROOT, 'world/language/grammar');
const LEXICON = path.join(ROOT, 'world/language/lexicon');
const CACHE = path.join(here, '.cache');
const ESV_DIR = path.join(CACHE, 'esv');
const ESV_KEY = process.env.ESV_API_KEY || '';
const ESV_MAX = 500;
const PORT = Number(process.env.PORT) || 4802;

const NAMES = {
  GEN: 'Genesis', EXO: 'Exodus', LEV: 'Leviticus', NUM: 'Numbers', DEU: 'Deuteronomy', JOS: 'Joshua', JDG: 'Judges',
  RUT: 'Ruth', '1SA': '1 Samuel', '2SA': '2 Samuel', '1KI': '1 Kings', '2KI': '2 Kings', '1CH': '1 Chronicles',
  '2CH': '2 Chronicles', EZR: 'Ezra', NEH: 'Nehemiah', EST: 'Esther', JOB: 'Job', PSA: 'Psalms', PRO: 'Proverbs',
  ECC: 'Ecclesiastes', SOL: 'Song of Solomon', ISA: 'Isaiah', JER: 'Jeremiah', LAM: 'Lamentations', EZE: 'Ezekiel',
  DAN: 'Daniel', HOS: 'Hosea', JOE: 'Joel', AMO: 'Amos', OBA: 'Obadiah', JON: 'Jonah', MIC: 'Micah', NAH: 'Nahum',
  HAB: 'Habakkuk', ZEP: 'Zephaniah', HAG: 'Haggai', ZEC: 'Zechariah', MAL: 'Malachi', MAT: 'Matthew', MAR: 'Mark',
  LUK: 'Luke', JOH: 'John', ACT: 'Acts', ROM: 'Romans', '1CO': '1 Corinthians', '2CO': '2 Corinthians',
  GAL: 'Galatians', EPH: 'Ephesians', PHI: 'Philippians', COL: 'Colossians', '1TH': '1 Thessalonians',
  '2TH': '2 Thessalonians', '1TI': '1 Timothy', '2TI': '2 Timothy', TIT: 'Titus', PHM: 'Philemon', HEB: 'Hebrews',
  JAM: 'James', '1PE': '1 Peter', '2PE': '2 Peter', '1JO': '1 John', '2JO': '2 John', '3JO': '3 John', JUD: 'Jude',
  REV: 'Revelation',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};
const today = () => new Date().toISOString().slice(0, 10);

// ---------- WEB: the verse index and fallback text ----------

let WEB; // { GEN: [ [verse texts of ch 1], ... ] }
async function loadWeb() {
  const txt = path.join(CACHE, 'web.txt');
  try {
    await fs.access(txt);
  } catch {
    console.log('Downloading the World English Bible (public domain) from eBible.org ...');
    const r = await fetch('https://ebible.org/Scriptures/engwebp_vpl.zip');
    if (!r.ok) throw new Error(`WEB download failed: ${r.status}`);
    await fs.mkdir(CACHE, { recursive: true });
    const zip = path.join(CACHE, 'web.zip');
    await fs.writeFile(zip, Buffer.from(await r.arrayBuffer()));
    await fs.writeFile(txt, execFileSync('unzip', ['-p', zip, 'engwebp_vpl.txt'], { maxBuffer: 64 << 20 }));
    await fs.rm(zip);
  }
  WEB = {};
  for (const line of (await fs.readFile(txt, 'utf8')).split('\n')) {
    const m = line.match(/^(\w{3}) (\d+):(\d+) ?(.*)$/);
    if (!m) continue;
    const ch = ((WEB[m[1]] ??= [])[m[2] - 1] ??= []);
    ch[m[3] - 1] = m[4];
  }
}

// ---------- ESV: per-verse fetch with a capped cache ----------

async function esvVerse(book, ch, v) {
  const file = path.join(ESV_DIR, `${book}.${ch}.${v}.txt`);
  try {
    const text = await fs.readFile(file, 'utf8');
    const now = new Date();
    await fs.utimes(file, now, now); // mtime = last use, for eviction
    return text;
  } catch {}
  const q = encodeURIComponent(`${NAMES[book]} ${ch}:${v}`);
  const flags = 'include-passage-references=false&include-verse-numbers=false&include-first-verse-numbers=false' +
    '&include-footnotes=false&include-footnote-body=false&include-headings=false&include-short-copyright=false' +
    '&include-selahs=true&indent-paragraphs=0&indent-poetry=false&indent-declares=0&indent-psalm-doxology=0';
  const r = await fetch(`https://api.esv.org/v3/passage/text/?q=${q}&${flags}`, { headers: { Authorization: `Token ${ESV_KEY}` } });
  if (!r.ok) throw new Error(`ESV API: ${r.status} ${await r.text()}`);
  const text = ((await r.json()).passages?.[0] || '').replace(/\s+/g, ' ').trim();
  await fs.mkdir(ESV_DIR, { recursive: true });
  await fs.writeFile(file, text);
  await pruneEsv(book);
  return text;
}

// Drop least-recently-used verses until the cache is within the API terms.
async function pruneEsv(book) {
  const files = await Promise.all((await fs.readdir(ESV_DIR)).map(async (f) => ({ f, t: (await fs.stat(path.join(ESV_DIR, f))).mtimeMs })));
  files.sort((a, b) => a.t - b.t);
  const bookTotal = WEB[book].reduce((n, c) => n + c.length, 0);
  const bookCap = Math.max(1, Math.floor((bookTotal - 1) / 2)); // strictly under half
  const drop = new Set(files.slice(0, Math.max(0, files.length - ESV_MAX)).map((x) => x.f));
  const inBook = files.filter((x) => x.f.startsWith(book + '.') && !drop.has(x.f));
  inBook.slice(0, Math.max(0, inBook.length - bookCap)).forEach((x) => drop.add(x.f));
  await Promise.all([...drop].map((f) => fs.rm(path.join(ESV_DIR, f))));
}

// ---------- English search (WEB) ----------

// Every term must appear as a whole word; `*` is a wildcard, "quoted words" are a phrase.
function searchWeb(q, limit = 300) {
  const terms = (q.match(/"[^"]+"|[^\s"]+/g) || []).map((t) => t.replace(/"/g, '').trim()).filter(Boolean);
  if (!terms.length) return { total: 0, results: [] };
  const res = terms.map((t) => new RegExp(`\\b${t.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\w’\']*').replace(/\s+/g, '\\s+')}\\b`, 'i'));
  const results = [];
  let total = 0;
  for (const [book, chs] of Object.entries(WEB)) chs.forEach((vs, c) => vs.forEach((text, v) => {
    if (!text || !res.every((r) => r.test(text))) return;
    if (total++ < limit) results.push({ ref: `${book} ${c + 1}:${v + 1}`, text });
  }));
  return { total, results, terms };
}

// ---------- translations ----------

const chapterFile = (book, ch) => path.join(TRANS, book, String(ch).padStart(3, '0') + '.json');

async function readAllTranslations() {
  const verses = {}, web = {}; // "GEN 1:1" -> glossed verse / WEB text
  let books = [];
  try { books = await fs.readdir(TRANS); } catch {}
  for (const book of books) {
    if (!NAMES[book]) continue;
    for (const f of await fs.readdir(path.join(TRANS, book))) {
      if (!f.endsWith('.json')) continue;
      const data = JSON.parse(await fs.readFile(path.join(TRANS, book, f), 'utf8'));
      for (const [v, verse] of Object.entries(data.verses || {})) {
        verses[`${book} ${data.chapter}:${v}`] = verse;
        web[`${book} ${data.chapter}:${v}`] = WEB[book][data.chapter - 1]?.[v - 1] ?? '';
      }
    }
  }
  return { verses, web };
}

// ---------- grammar rules ----------

function parseRule(file, text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const rule = { id: file.replace(/\.md$/, ''), statement: m[2].trim() };
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    const [, k, raw] = kv;
    rule[k] = raw.startsWith('[') ? raw.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean) : raw.replace(/^"(.*)"$/, '$1');
  }
  rule.tags ??= [];
  rule.forms ??= [];
  return rule;
}

async function readRules() {
  let files = [];
  try { files = await fs.readdir(RULES); } catch {}
  const out = [];
  for (const f of files) if (f.endsWith('.md')) {
    const r = parseRule(f, await fs.readFile(path.join(RULES, f), 'utf8'));
    if (r) out.push(r);
  }
  return out;
}

const CATEGORIES = ['phonology', 'nominal', 'verbal', 'syntax', 'derivation', 'orthography', 'other'];
const clean = (s) => String(s ?? '').replace(/[\n\r]/g, ' ').trim();
const list = (a) => `[${(Array.isArray(a) ? a : []).map(clean).filter((s) => /^[^,\[\]]+$/.test(s)).join(', ')}]`;

async function writeRule(body) {
  const title = clean(body.title);
  if (!title) throw new Error('A rule needs a title');
  let id = body.id && /^[a-z0-9-]+$/.test(body.id) ? body.id : null;
  if (!id) {
    const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rule';
    const taken = new Set((await readRules()).map((r) => r.id));
    id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  }
  const status = body.status === 'canon' ? 'canon' : 'tentative';
  const category = CATEGORIES.includes(body.category) ? body.category : 'other';
  const text = `---\ntitle: ${JSON.stringify(title)}\ncategory: ${category}\ntags: ${list(body.tags)}\nforms: ${list(body.forms)}\n` +
    `status: ${status}\nupdated: ${today()}\n---\n${String(body.statement ?? '').trim()}\n`;
  await writeAtomic(path.join(RULES, id + '.md'), text);
  return id;
}

// ---------- http ----------

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}
const json = (res, data) => send(res, 200, JSON.stringify(data), MIME['.json']);

async function readBody(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('Request too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

function ref(url) {
  const book = url.searchParams.get('book');
  const ch = Number(url.searchParams.get('ch'));
  if (!WEB[book] || !(ch >= 1 && ch <= WEB[book].length)) throw Object.assign(new Error('Bad reference'), { status: 400 });
  return { book, ch };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    if (p === '/api/books')
      return json(res, { esv: !!ESV_KEY, books: Object.keys(WEB).map((code) => ({ code, name: NAMES[code], chapters: WEB[code].map((c) => c.length) })) });

    if (p === '/api/chapter') {
      const { book, ch } = ref(url);
      if (req.method === 'GET') {
        let verses = {};
        try { verses = JSON.parse(await fs.readFile(chapterFile(book, ch), 'utf8')).verses; } catch {}
        return json(res, { web: WEB[book][ch - 1], verses });
      }
      if (req.method === 'PUT') {
        const { verses } = await readBody(req);
        const keep = Object.fromEntries(Object.entries(verses || {})
          .filter(([v, x]) => Number(v) >= 1 && Number(v) <= WEB[book][ch - 1].length && (x.text || x.gloss || x.free || x.notes))
          .sort((a, b) => a[0] - b[0]));
        const file = chapterFile(book, ch);
        if (!Object.keys(keep).length) await fs.rm(file, { force: true });
        else await writeAtomic(file, JSON.stringify({ book, chapter: ch, verses: keep }, null, 2) + '\n');
        return send(res, 204, '');
      }
    }

    if (p === '/api/esv') {
      if (!ESV_KEY) return send(res, 404, 'No ESV_API_KEY set');
      const { book, ch } = ref(url);
      const v = Number(url.searchParams.get('v'));
      if (!(v >= 1 && v <= WEB[book][ch - 1].length)) return send(res, 400, 'Bad verse');
      return json(res, { text: await esvVerse(book, ch, v) });
    }

    if (p === '/api/search') return json(res, searchWeb(url.searchParams.get('q') || ''));

    if (p === '/api/translations') return json(res, await readAllTranslations());

    if (p === '/api/rules') {
      if (req.method === 'GET') return json(res, await readRules());
      if (req.method === 'PUT') return json(res, { id: await writeRule(await readBody(req)) });
    }

    if (p === '/api/lexicon') {
      if (req.method === 'GET') return json(res, await readLexicon(LEXICON));
      if (req.method === 'POST') {
        const b = await readBody(req);
        const file = await addLexiconEntry(LEXICON, {
          form: clean(b.form), gloss: clean(b.gloss), type: ['root', 'affix', 'word', 'name'].includes(b.type) ? b.type : 'word',
          note: b.ref ? `First used translating ${clean(b.ref)}.` : '',
        });
        console.log(`added world/language/lexicon/${file}`);
        return json(res, { file });
      }
      if (req.method === 'PUT') {
        const file = await saveLexiconEntry(LEXICON, await readBody(req));
        console.log(`saved world/language/lexicon/${file}`);
        return json(res, { file });
      }
      if (req.method === 'DELETE') {
        await deleteLexiconEntry(LEXICON, url.searchParams.get('file'));
        console.log(`deleted world/language/lexicon/${url.searchParams.get('file')}`);
        return send(res, 204, '');
      }
    }

    if (p.startsWith('/api/')) return send(res, 405, 'Method not allowed');
    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    const rel = decodeURIComponent(p === '/' ? '/index.html' : p);
    const file = path.join(APP, rel);
    if (!file.startsWith(APP + path.sep)) return send(res, 403, 'Forbidden');
    try {
      return send(res, 200, await fs.readFile(file), MIME[path.extname(file)] || 'application/octet-stream');
    } catch {
      return send(res, 404, 'Not found');
    }
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, String(e.message || e));
  }
});

await loadWeb();
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Kelisor translation workbench: http://localhost:${PORT}`);
  console.log(ESV_KEY ? 'ESV: on (api.esv.org, cache capped at 500 verses)' : 'ESV: off (set ESV_API_KEY to enable). Using WEB.');
});
