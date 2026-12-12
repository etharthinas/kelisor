// Shared reader/writer for world/language/lexicon (schema: meta/wiki/decisions/lexicon-format.md).
import fs from 'node:fs/promises';
import path from 'node:path';

// Body sections, in display order. Text before the first heading is read as Notes.
export const SECTIONS = ['Usage', 'Etymology', 'Forms', 'Spelling', 'Open questions', 'Notes'];
const TYPES = ['root', 'word', 'name', 'affix'];
export const CLASSES = ['noun', 'proper noun', 'verb', 'adjective', 'adverb', 'pronoun', 'numeral', 'determiner',
  'adposition', 'conjunction', 'particle', 'interjection'];
export const GENDERS = ['female', 'male']; // decisions/gender.md (changed 2026-11-10)
const today = () => new Date().toISOString().slice(0, 10);

function parse(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const lines = m ? m[1].split('\n') : [];
  const get = (k) => lines.find((l) => l.startsWith(k + ':'))?.slice(k.length + 1).trim().replace(/^"(.*)"$/, '$1');
  const list = (k) => (get(k) || '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
  const body = (m ? m[2] : text).trim();
  const sections = {};
  for (const [i, part] of body.split(/^## +(.+)$/m).entries()) {
    if (i === 0) { if (part.trim()) sections.Notes = part.trim(); continue; }
    if (i % 2) sections.__h = part.trim();
    else { sections[sections.__h] = [sections[sections.__h], part.trim()].filter(Boolean).join('\n\n'); delete sections.__h; }
  }
  const gloss = get('gloss');
  const parts = gloss && gloss !== 'null' ? gloss.split(';').map((s) => s.trim()).filter(Boolean) : [];
  return {
    lines, form: get('form'), gloss, type: get('type'), status: get('status'), class: get('class') || '', gender: get('gender') || '', ipa: get('ipa'), updated: get('updated'),
    components: list('components'), attested_in: list('attested_in'), renders: list('renders'),
    senses: parts.filter((p) => !/^lit\./.test(p)), literal: parts.find((p) => /^lit\./.test(p))?.replace(/^lit\.\s*/, '') ?? '',
    body, sections,
  };
}

export async function readLexicon(dir) {
  const out = [];
  for (const file of await fs.readdir(dir)) {
    if (!file.endsWith('.md')) continue;
    const { lines, ...e } = parse(await fs.readFile(path.join(dir, file), 'utf8'));
    if (e.form) out.push({ ...e, file });
  }
  return out;
}

function baseOf(form) {
  const f = form.toLowerCase();
  const base = f.startsWith('-') ? `suffix-${f.slice(1)}` : f.endsWith('-') ? `prefix-${f.slice(0, -1)}` : f;
  if (!/^[a-z]+(-[a-z]+)*$/.test(base)) throw new Error(`Bad form: ${form}`);
  return base;
}

// Free file name for a form: homographs get -2, -3 ... per the lexicon format.
async function freeFile(dir, form, except) {
  const base = baseOf(form);
  for (let n = 1; ; n++) {
    const file = n === 1 ? `${base}.md` : `${base}-${n}.md`;
    if (file === except) return file;
    try { await fs.access(path.join(dir, file)); } catch { return file; }
  }
}

const safeFile = (f) => (typeof f === 'string' && /^[a-z0-9-]+\.md$/.test(f) ? f : null);
const one = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
const list = (a) => `[${(Array.isArray(a) ? a : []).map(one).filter((s) => /^[a-z0-9-]+$/.test(s)).join(', ')}]`;

// Create (no file) or update an entry. Unknown frontmatter keys (attested_in, ...) are kept.
// Changing the form renames the file and fixes `components` references in other entries.
export async function saveLexiconEntry(dir, e) {
  const form = one(e.form);
  if (!form) throw new Error('An entry needs a form');
  const old = safeFile(e.file);
  let lines = [];
  if (old) lines = parse(await fs.readFile(path.join(dir, old), 'utf8')).lines;
  const file = old && baseOf(form) === old.replace(/(-\d+)?\.md$/, '') ? old : await freeFile(dir, form, old);

  const senses = (e.senses || []).map(one).filter(Boolean);
  const literal = one(e.literal);
  const gloss = [...senses, literal && `lit. ${literal}`].filter(Boolean).join('; ');
  const ipa = one(e.ipa);
  const set = {
    form, ipa: ipa || 'null', type: TYPES.includes(e.type) ? e.type : 'word',
    gloss: gloss ? JSON.stringify(gloss) : 'null', components: list(e.components),
    updated: today(),
  };
  // Status is no longer edited in the dictionary: keep what the file has (new entries: tentative).
  if (e.status === 'canon' || e.status === 'tentative') set.status = e.status;
  else if (!lines.some((l) => l.startsWith('status:'))) set.status = 'tentative';
  // English words this entry translates in the Bible (drives the workbench's auto-draft).
  if (Array.isArray(e.renders)) set.renders = list(e.renders.map((w) => String(w).toLowerCase()));
  const cls = CLASSES.includes(e.class) ? e.class : '';
  const order = ['form', 'ipa', 'type', 'class', 'gender', 'gloss', 'renders', 'components', 'attested_in', 'status', 'updated'];
  const kept = new Map(lines.map((l) => [l.split(':')[0], l]));
  if (!kept.has('attested_in')) kept.set('attested_in', 'attested_in: []');
  for (const [k, v] of Object.entries(set)) kept.set(k, `${k}: ${v}`);
  if (cls) kept.set('class', `class: ${cls}`); else kept.delete('class');
  const gender = GENDERS.includes(e.gender) ? e.gender : '';
  if (gender) kept.set('gender', `gender: ${gender}`); else kept.delete('gender');
  const keys = [...order.filter((k) => kept.has(k)), ...[...kept.keys()].filter((k) => !order.includes(k))];

  const secs = e.sections || {};
  const names = [...SECTIONS, ...Object.keys(secs).filter((k) => !SECTIONS.includes(k))];
  const body = names.map((n) => [n, String(secs[n] ?? '').trim()]).filter(([, t]) => t).map(([n, t]) => `## ${n}\n${t}`).join('\n\n');

  await fs.writeFile(path.join(dir, file), `---\n${keys.map((k) => kept.get(k)).join('\n')}\n---\n${body}\n`);
  if (old && old !== file) {
    await fs.rm(path.join(dir, old));
    await replaceComponent(dir, old.replace(/\.md$/, ''), file.replace(/\.md$/, ''));
  }
  return file;
}

async function replaceComponent(dir, from, to) {
  for (const f of await fs.readdir(dir)) {
    if (!f.endsWith('.md')) continue;
    const p = path.join(dir, f), text = await fs.readFile(p, 'utf8');
    const next = text.replace(/^components:\s*\[(.*)\]$/m, (_, xs) =>
      `components: [${xs.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x === from ? to : x)).join(', ')}]`);
    if (next !== text) await fs.writeFile(p, next);
  }
}

export async function deleteLexiconEntry(dir, file) {
  file = safeFile(file);
  if (!file) throw new Error('Bad file');
  const base = file.replace(/\.md$/, '');
  const users = (await readLexicon(dir)).filter((x) => x.components.includes(base)).map((x) => x.form);
  if (users.length) throw Object.assign(new Error(`Still a component of: ${users.join(', ')}`), { status: 409 });
  await fs.rm(path.join(dir, file));
}

// Quick add from a flagged morpheme in a verse.
export async function addLexiconEntry(dir, { form, gloss, type = 'word', note = '' }) {
  const parts = (gloss || '').split(';').map((s) => s.trim()).filter(Boolean);
  return saveLexiconEntry(dir, {
    form, type, status: 'tentative', senses: parts.filter((p) => !/^lit\./.test(p)),
    literal: parts.find((p) => /^lit\./.test(p))?.replace(/^lit\.\s*/, ''), sections: note ? { Notes: note } : {},
  });
}
