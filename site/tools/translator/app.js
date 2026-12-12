// Translation workbench. Every morpheme gloss points at a decision: a grammar rule
// (CAPS tags) or a lexicon entry (lexical glosses). Checks run on every keystroke.

import { LEIPZIG, tagMeaning } from './glossary.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const S = {
  books: [], byCode: {}, esv: false, src: 'web',
  book: null, ch: 0, v: 0,
  web: [], verses: {},          // current chapter
  corpus: {}, corpusWeb: {},    // every translated verse, keyed "GEN 1:1"
  rules: [], lexicon: [],
  tab: 'prec', ruleEdit: null, esvCache: {},
};

async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json' } });
  if (!r.ok) throw new Error(await r.text());
  return r.status === 204 ? null : r.json();
}

// ---------- analysis ----------

const KASH = /^(?:kh|sh|ph|th|dh|[aeioukstpgzvrlmnd])+$/; // lone d = Dh (conventional spelling, as in Naedori)
const ZERO = new Set(['ø', '∅', '0']);
const isTag = (p) => /^[A-Z0-9]*[A-Z][A-Z0-9]*$/.test(p);
const tokens = (s) => String(s || '').trim().split(/\s+/).filter((w) => /[\p{L}\d∅]/u.test(w));
const normForm = (f) => f.toLowerCase().replace(/[^\p{L}\d∅]/gu, '');
const keyOf = (form) => form.toLowerCase().replace(/^-+|-+$/g, '');
// Elision (world/language/grammar/elision.md): a word's unstressed final e drops before a word starting with a vowel: va-ne Akare → van'Akare.
// Skipped: one-syllable words (stress undecided) and words ending in the diphthong ae.
function spokenOf(text = '') {
  const ws = text.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[-=Ø]/g, ''));
  return ws.map((w, i) => {
    const next = ws[i + 1];
    const elide = next && /^[aeiou]/i.test(next) && /[^a]e$/i.test(w) && (w.match(/ae|[aeiou]/gi) || []).length > 1;
    return elide ? `${w.slice(0, -1)}'` : w + (next ? ' ' : '');
  }).join('');
}
const spokenText = (v) => v?.spoken || spokenOf(v?.text);
const refKey = (b, c, v) => `${b} ${c}:${v}`;
const refName = (k) => { const [b, cv] = k.split(' '); return `${S.byCode[b]?.name ?? b} ${cv}`; };
const refLink = (k) => `<button class="link" data-go="${esc(k)}">${esc(refName(k))}</button>`;

function analyze(verse) {
  const tw = tokens(verse?.text), gw = tokens(verse?.gloss);
  const out = { words: [], errors: [] };
  if (tw.length !== gw.length && tw.length && gw.length) out.errors.push(`${tw.length} words but ${gw.length} glosses`);
  for (let i = 0; i < Math.max(tw.length, gw.length); i++) {
    const seg = tw[i] ?? '', gl = gw[i] ?? '';
    const fs = seg ? seg.split(/[-=]/) : [], gs = gl ? gl.split(/[-=]/) : [];
    const word = { seg, gl, plain: seg.replace(/[-=]/g, ''), morphs: [], error: null };
    if (seg && gl && fs.length !== gs.length) word.error = `“${seg}”: ${fs.length} morphemes, ${gs.length} glosses`;
    for (let j = 0; j < Math.max(fs.length, gs.length); j++) {
      const form = normForm(fs[j] ?? '');
      const gloss = (gs[j] ?? '').replace(/[,;:!?"“”()]/g, '').replace(/\.+$/, '');
      const parts = gloss.split('.').filter(Boolean);
      const tags = parts.filter(isTag), lex = parts.filter((p) => !isTag(p)).join('.');
      const kind = lex ? 'lex' : 'gram';
      const lexForm = kind === 'gram' && fs.length > 1 ? (j === 0 ? `${form}-` : `-${form}`) : form;
      word.morphs.push({ form, gloss, tags, lex, kind, lexForm });
    }
    out.words.push(word);
  }
  return out;
}

function lookups() {
  const tagRules = new Map();
  for (const r of S.rules) for (const t of r.tags) (tagRules.get(t) ?? tagRules.set(t, []).get(t)).push(r);
  const lex = new Map(); // "affix:r" / "word:kelis" -> entries
  for (const e of S.lexicon) {
    const k = `${e.type === 'affix' ? 'affix' : 'word'}:${keyOf(e.form)}`;
    (lex.get(k) ?? lex.set(k, []).get(k)).push(e);
  }
  return { tagRules, lex };
}

function verseIssues(verse, L = lookups()) {
  const a = analyze(verse), issues = [];
  a.errors.forEach((m) => issues.push({ level: 'error', msg: m }));
  for (const w of a.words) {
    if (w.error) issues.push({ level: 'error', msg: w.error });
    for (const m of w.morphs) {
      if (!m.form && !m.gloss) continue;
      if (m.form && !ZERO.has(m.form) && !KASH.test(m.form))
        issues.push({ level: 'error', msg: `‹${m.form}› uses letters outside the Kashovinu` });
      for (const t of m.tags) {
        const rules = L.tagRules.get(t);
        if (!rules) { issues.push({ level: 'warn', msg: `${t} has no rule yet`, fix: { rule: t, form: m.kind === 'gram' ? m.lexForm : '' } }); continue; }
        const allowed = new Set(rules.flatMap((r) => r.forms.map(keyOf)));
        if (m.kind === 'gram' && allowed.size && !allowed.has(m.form))
          issues.push({ level: 'error', msg: `${t} is ‹${m.form}› here, but “${rules[0].title}” allows ‹${[...allowed].join(', ')}›`, fix: { edit: rules[0].id } });
      }
      if (!m.form || ZERO.has(m.form)) continue;
      const entries = L.lex.get(`${m.kind === 'gram' ? 'affix' : 'word'}:${m.form}`);
      if (!entries) {
        const type = m.kind === 'gram' ? 'affix' : /^[A-Z][a-z]/.test(m.lex) ? 'name' : 'word';
        issues.push({ level: 'warn', msg: `‹${m.lexForm}› is not in the lexicon`, fix: { lex: m.lexForm, gloss: m.kind === 'gram' ? m.tags.join('.') : m.lex, type } });
      } else if (m.kind === 'lex' && entries.every((e) => e.gloss && e.gloss !== 'null' && !e.gloss.toLowerCase().includes(m.lex.toLowerCase()))) {
        issues.push({ level: 'warn', msg: `‹${m.form}› glossed “${m.lex}” here; lexicon says “${entries.map((e) => e.gloss).join(' / ')}”` });
      }
    }
  }
  const seen = new Set();
  return issues.filter((i) => !seen.has(i.msg) && seen.add(i.msg));
}

function buildIndex() {
  const tagForms = new Map(), tagRefs = new Map(), formGloss = new Map(), glossForm = new Map();
  const add = (map, k1, k2, ref) => {
    const inner = map.get(k1) ?? map.set(k1, new Map()).get(k1);
    (inner.get(k2) ?? inner.set(k2, new Set()).get(k2)).add(ref);
  };
  for (const [ref, v] of Object.entries(S.corpus)) for (const w of analyze(v).words) for (const m of w.morphs) {
    for (const t of m.tags) {
      (tagRefs.get(t) ?? tagRefs.set(t, new Set()).get(t)).add(ref);
      if (m.kind === 'gram') add(tagForms, t, m.lexForm || m.form, ref);
    }
    if (m.kind === 'lex' && m.form) {
      add(formGloss, m.form, m.lex.toLowerCase(), ref);
      add(glossForm, m.lex.toLowerCase(), m.form, ref);
    }
  }
  return { tagForms, tagRefs, formGloss, glossForm };
}

function allIssues() {
  const L = lookups(), I = buildIndex(), out = [];
  for (const [ref, v] of Object.entries(S.corpus).sort(byRef)) for (const i of verseIssues(v, L)) out.push({ ...i, ref });
  for (const [form, glosses] of I.formGloss) if (glosses.size > 1)
    out.push({ level: 'info', msg: `‹${form}› has ${glosses.size} glosses: ${[...glosses].map(([g, r]) => `“${g}” (${r.size})`).join(', ')}. Polysemy, or a slip?`, refs: [...glosses.values()].flatMap((r) => [...r]) });
  for (const [gloss, forms] of I.glossForm) if (forms.size > 1)
    out.push({ level: 'info', msg: `“${gloss}” rendered ${forms.size} ways: ${[...forms].map(([f, r]) => `‹${f}› (${r.size})`).join(', ')}. Synonyms, or a slip?`, refs: [...forms.values()].flatMap((r) => [...r]) });
  for (const [tag, forms] of I.tagForms) {
    const rules = L.tagRules.get(tag);
    if (forms.size > 1 && rules && !rules.some((r) => r.forms.length))
      out.push({ level: 'warn', msg: `${tag} has ${forms.size} forms (${[...forms.keys()].join(', ')}) but no rule lists them. Allomorphy?`, fix: { edit: rules[0].id } });
  }
  return out;
}

const bookOrder = () => Object.fromEntries(S.books.map((b, i) => [b.code, i]));
function byRef([a], [b]) {
  const o = bookOrder(), pa = a.split(/[ :]/), pb = b.split(/[ :]/);
  return o[pa[0]] - o[pb[0]] || pa[1] - pb[1] || pa[2] - pb[2];
}

// ---------- rendering ----------

function renderNav() {
  const c = S.byCode[S.book];
  $('#book').value = S.book;
  const hasCh = new Set(Object.keys(S.corpus).filter((k) => k.startsWith(S.book + ' ')).map((k) => Number(k.split(/[ :]/)[1])));
  $('#chapters').innerHTML = c.chapters.map((_, i) =>
    `<button data-ch="${i + 1}" class="${i + 1 === S.ch ? 'on' : ''} ${hasCh.has(i + 1) ? 'has' : ''}">${i + 1}</button>`).join('');
  $('#verses').innerHTML = S.web.map((t, i) => {
    const v = S.verses[i + 1];
    return `<li data-v="${i + 1}" class="${i + 1 === S.v ? 'on' : ''} ${v?.status ?? ''}"><span class="n">${i + 1}</span><span class="dot"></span><span class="t">${esc(v?.text ? spokenText(v) : t)}</span></li>`;
  }).join('');
  $('#verses li.on')?.scrollIntoView({ block: 'nearest' });
  $('#chapters button.on')?.scrollIntoView({ block: 'nearest' });
}

function updateNavItem() {
  const li = $(`#verses li[data-v="${S.v}"]`), v = S.verses[S.v];
  if (!li) return;
  li.className = `on ${v?.status ?? ''}`;
  li.querySelector('.t').textContent = v?.text ? spokenText(v) : S.web[S.v - 1];
}

async function renderVerse() {
  const v = S.verses[S.v] ?? {};
  $('#ref').textContent = `${S.byCode[S.book].name} ${S.ch}:${S.v}`;
  $('#f-text').value = v.text ?? '';
  $('#f-gloss').value = v.gloss ?? '';
  $('#f-free').value = v.free ?? '';
  $('#f-spoken').value = v.spoken ?? '';
  $('#f-spoken').placeholder = spokenOf(v.text);
  $('#f-notes').value = v.notes ?? '';
  $('#status').value = v.status ?? '';
  const web = S.web[S.v - 1] ?? '';
  const useEsv = S.src === 'esv' && S.esv;
  $('#source').textContent = useEsv ? '…' : web;
  $('#source-alt').textContent = '';
  $('#copyright').innerHTML = useEsv
    ? 'Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved. <a href="https://www.esv.org" target="_blank">esv.org</a>'
    : 'World English Bible: public domain.';
  renderInterlinear();
  renderPanel();
  if (useEsv) {
    const k = refKey(S.book, S.ch, S.v);
    try {
      S.esvCache[k] ??= (await api(`/api/esv?book=${S.book}&ch=${S.ch}&v=${S.v}`)).text;
      if (k !== refKey(S.book, S.ch, S.v)) return;
      $('#source').textContent = S.esvCache[k];
      $('#source-alt').textContent = `WEB: ${web}`;
    } catch (e) {
      $('#source').textContent = web;
      $('#source-alt').textContent = `ESV unavailable (${e.message}); showing WEB.`;
    }
  }
}

function renderInterlinear() {
  const v = S.verses[S.v], a = analyze(v), L = lookups();
  if (!a.words.length) { $('#interlinear').innerHTML = '<span class="muted">Interlinear preview appears here.</span>'; return; }
  const glossHtml = (m) => {
    const parts = m.gloss.split('.').filter(Boolean).map((p) => {
      if (!isTag(p)) {
        const entry = L.lex.get(`word:${m.form}`)?.[0], missing = m.form && !ZERO.has(m.form) && !entry;
        return `<span class="lex ${missing ? 'missing' : ''}" ${entry ? `data-dict="${esc(entry.file)}"` : ''} title="${missing ? 'Not in the lexicon' : entry ? `${esc(entry.form)}: ${esc(entry.gloss)} (open in dictionary)` : ''}">${esc(p)}</span>`;
      }
      const rules = L.tagRules.get(p);
      const st = !rules ? 'none' : rules.some((r) => r.status === 'canon') ? 'canon' : 'tentative';
      return `<span class="tag ${st}" data-tag="${esc(p)}" data-form="${esc(m.kind === 'gram' ? m.lexForm : '')}" title="${esc([tagMeaning(p), rules ? rules.map((r) => r.title).join('; ') : 'No rule: click to file one'].filter(Boolean).join(' · '))}">${esc(p)}</span>`;
    });
    return parts.join('.');
  };
  $('#interlinear').innerHTML = `<div class="spoken" title="${v.spoken ? 'Typed by hand' : 'From the elision rule'}">${esc(spokenText(v))}</div>` + a.words.map((w) => `<div class="w">
      <span class="plain">${esc(w.plain) || '&nbsp;'}</span>
      <span class="seg">${esc(w.seg) || '&nbsp;'}</span>
      <span class="gl">${w.morphs.map(glossHtml).join('-') || '&nbsp;'}</span>
    </div>`).join('') + [...a.errors, ...a.words.map((w) => w.error).filter(Boolean)].map((e) => `<div class="err">⚠ ${esc(e)}</div>`).join('');
}

function issueHtml(i, withRef) {
  const acts = [];
  if (withRef && i.ref) acts.push(refLink(i.ref));
  if (i.refs) acts.push(...[...new Set(i.refs)].sort((a, b) => byRef([a], [b])).slice(0, 8).map(refLink));
  if (i.fix?.rule) acts.push(`<button class="link" data-newrule="${esc(i.fix.rule)}" data-form="${esc(i.fix.form)}">File a rule for ${esc(i.fix.rule)}</button>`);
  if (i.fix?.edit) acts.push(`<button class="link" data-rule="${esc(i.fix.edit)}">Open rule</button>`);
  if (i.fix?.lex) acts.push(`<button class="link" data-addlex="${esc(i.fix.lex)}" data-gloss="${esc(i.fix.gloss)}" data-type="${i.fix.type}">Add to lexicon (tentative)</button>`);
  return `<div class="issue ${i.level}">${esc(i.msg)}${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>`;
}

const STOP = new Set('the and that this with for was were are but not you your his her him they them their from have has had which who will shall unto into upon what when then than there all one out said say says let also because were been being its our ours she these those whom thy thee thou ye'.split(' '));
const content = (s) => new Set((s.toLowerCase().match(/[a-z]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w)));

// Auto-draft: English source words the dictionary already covers (senses + "Translates"), in English order.
// ponytail: word-for-word lookup with a crude stemmer; no word order, case or agreement. The user rearranges and inflects.
function draftOf(english) {
  const map = new Map();
  const words = S.lexicon.filter((e) => e.type !== 'affix');
  const glossOf = (e) => (e.type === 'name' ? e.form : (e.senses[0] ?? e.form).split(/[ ,(]/)[0]);
  // "Translates" wins over senses (so "land" goes to thune, not the compound element or).
  for (const keys of [(e) => e.renders ?? [], (e) => [...e.senses.map((s) => s.toLowerCase()), ...(e.type === 'name' ? [e.form.toLowerCase()] : [])]])
    for (const e of words) for (const k of keys(e)) if (!map.has(k)) map.set(k, { form: e.form, gloss: glossOf(e) });
  const find = (w) => map.get(w) ?? map.get(w.replace(/(es|s|ed|d|ing)$/, '')) ?? map.get(w.replace(/(ed|ing)$/, 'e')) ?? map.get(w.replace(/s$/, ''));
  const toks = (english.toLowerCase().replace(/[’']s\b/g, '').match(/[a-z]+/g) ?? []).map((w) => ({ w, hit: find(w) }));
  // Function words like i "and" are left out: they'd only be noise in English order.
  const hits = toks.filter((x) => x.hit && x.hit.form !== 'i'), content = new Set(hits.map((x) => x.hit.form)).size;
  const todo = [...new Set(toks.filter((x) => !x.hit && !DRAFT_SKIP.has(x.w)).map((x) => x.w))];
  return { words: toks, content, text: hits.map((x) => x.hit.form).join(' '), gloss: hits.map((x) => x.hit.gloss).join(' '), todo };
}
const DRAFT_SKIP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'over', 'was', 'were', 'is', 'be', 'it', 'there', 'that', 'his', 'her', 'their', 'they', 'he', 'she', 'its', 'for', 'with', 'by', 'from', 'at', 'as']);
const untouched = (v) => !(v?.text || v?.gloss || v?.free || v?.notes);
function applyDraft(n, d) {
  if (!untouched(S.verses[n])) return;
  const v = (S.verses[n] = { text: d.text, gloss: d.gloss, free: '', notes: `Auto-draft (dictionary words in English order). Still to translate: ${d.todo.join(', ') || 'nothing'}.`, status: 'draft', updated: new Date().toISOString().slice(0, 10) });
  const k = refKey(S.book, S.ch, n); S.corpus[k] = v; S.corpusWeb[k] = S.web[n - 1];
}
function draftHtml() {
  const d = draftOf(S.web[S.v - 1] ?? '');
  const open = S.web.map((t, i) => i + 1).filter((n) => untouched(S.verses[n]) && draftOf(S.web[n - 1]).content >= 2).length;
  return `<h3>Draft from your dictionary</h3><div class="card"><p class="draft">${d.words.map((x) => x.hit ? `<b title="${esc(x.hit.form)}">${esc(x.w)} <small>${esc(x.hit.form)}</small></b>` : `<span class="muted">${esc(x.w)}</span>`).join(' ')}</p>
    ${d.text ? `<p><code>${esc(d.text)}</code></p><div class="row"><button class="primary" data-draft="1">Use as draft</button></div>` : '<p class="muted">No dictionary words in this verse yet.</p>'}
    ${open ? `<p class="muted"><button class="link" data-draftch="1">Draft ${open} untouched verse${open === 1 ? '' : 's'} in this chapter</button> (empty ones with 2+ different dictionary words)</p>` : ''}</div>`;
}

function renderPrecedents() {
  const here = refKey(S.book, S.ch, S.v), v = S.verses[S.v];
  const a = analyze(v), L = lookups(), I = buildIndex(), out = [];
  const issues = verseIssues(v, L);
  if (untouched(v)) out.push(draftHtml());
  out.push(`<h3>Checks</h3>`, issues.length ? issues.map((i) => issueHtml(i)).join('') : `<p class="muted">${a.words.length ? 'No conflicts.' : 'Nothing written yet.'}</p>`);

  const morphs = a.words.flatMap((w) => w.morphs);
  const tags = [...new Set(morphs.flatMap((m) => m.tags))];
  if (tags.length) {
    out.push('<h3>Grammar in this verse</h3>');
    for (const t of tags) {
      const rules = L.tagRules.get(t) ?? [];
      const forms = I.tagForms.get(t), others = [...(I.tagRefs.get(t) ?? [])].filter((r) => r !== here).sort((x, y) => byRef([x], [y]));
      out.push(`<div class="card"><div class="head"><span class="tag ${rules.length ? (rules.some((r) => r.status === 'canon') ? 'canon' : 'tentative') : 'none'}">${esc(t)}</span> <span class="muted">${esc(tagMeaning(t) ?? '')}</span>
        ${forms ? `<small>${[...forms].map(([f, r]) => `‹${esc(f)}› ×${r.size}`).join(', ')}</small>` : ''}</div>
        ${rules.map((r) => `<p><button class="link" data-rule="${esc(r.id)}">${esc(r.title)}</button> <span class="pill ${r.status}">${r.status}</span>${r.statement ? `\n${esc(r.statement)}` : ''}</p>`).join('') || `<p class="muted">No rule. <button class="link" data-newrule="${esc(t)}" data-form="">File one</button></p>`}
        ${others.length ? `<div class="refs">${others.slice(0, 12).map(refLink).join('')}${others.length > 12 ? `<span class="muted">+${others.length - 12}</span>` : ''}</div>` : ''}</div>`);
    }
  }

  const lexes = [...new Map(morphs.filter((m) => m.kind === 'lex' && m.form).map((m) => [m.form, m])).values()];
  if (lexes.length) {
    out.push('<h3>Words</h3>');
    for (const m of lexes) {
      const entries = L.lex.get(`word:${m.form}`) ?? [];
      const uses = [...(I.formGloss.get(m.form) ?? new Map())].map(([g, r]) => `“${esc(g)}” ×${r.size}`).join(', ');
      const others = [...new Set([...(I.formGloss.get(m.form) ?? new Map()).values()].flatMap((r) => [...r]))].filter((r) => r !== here).sort((x, y) => byRef([x], [y]));
      out.push(`<div class="card"><div class="head">${entries.length ? `<button class="link" data-dict="${esc(entries[0].file)}"><b>${esc(m.form)}</b></button>` : `<b>${esc(m.form)}</b>`}
        ${entries.length ? entries.map((e) => `<span>“${esc(e.senses.join('; '))}”</span> ${e.class ? `<small class="muted"><i>${esc(e.class)}</i></small>` : ''} ${genderChip(e.gender)}`).join(' ') : '<span class="muted">not in lexicon</span>'}</div>
        ${uses ? `<small>used as ${uses}</small>` : ''}
        ${others.length ? `<div class="refs">${others.slice(0, 10).map(refLink).join('')}</div>` : ''}</div>`);
    }
  }

  const mine = content(S.esvCache[here] ?? S.web[S.v - 1] ?? '');
  const sims = Object.keys(S.corpus).filter((k) => k !== here).map((k) => {
    const shared = [...content(S.corpusWeb[k] ?? '')].filter((w) => mine.has(w));
    return { k, shared };
  }).filter((x) => x.shared.length).sort((x, y) => y.shared.length - x.shared.length).slice(0, 6);
  if (sims.length) {
    out.push('<h3>Translated verses with the same English words</h3>');
    for (const { k, shared } of sims) {
      const tv = S.corpus[k];
      out.push(`<div class="card sim">${refLink(k)} <small>${shared.map((w) => `<mark>${esc(w)}</mark>`).join(' ')}</small>
        <p>${esc(spokenText(tv))}</p><p class="muted">${esc(tv.gloss)}</p>${tv.free ? `<p>“${esc(tv.free)}”</p>` : ''}</div>`);
    }
  }
  return out.join('');
}

const CATS = ['phonology', 'nominal', 'verbal', 'syntax', 'derivation', 'orthography', 'other'];

function renderRules() {
  const I = buildIndex(), out = [];
  const e = S.ruleEdit;
  if (e) {
    const uses = [...new Set(e.tags.flatMap((t) => [...(I.tagRefs.get(t) ?? [])]))].sort((a, b) => byRef([a], [b]));
    out.push(`<h3>${e.id ? 'Edit rule' : 'New rule'}</h3><div class="card"><div class="form-grid">
      <span>Title</span><input id="r-title" value="${esc(e.title)}" placeholder="Plural suffix -r">
      <span>Category</span><select id="r-cat">${CATS.map((c) => `<option ${c === e.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <span>Tags</span><input id="r-tags" value="${esc(e.tags.join(', '))}" placeholder="PL">
      ${e.tags.length ? `<span></span><small>${e.tags.map((t) => `${esc(t)}: ${esc(tagMeaning(t) ?? 'custom tag')}`).join('; ')}</small>` : ''}
      <span>Forms</span><input id="r-forms" value="${esc(e.forms.join(', '))}" placeholder="-r (comma-separated allomorphs; blank = any)">
      <span>Status</span><select id="r-status"><option ${e.status === 'tentative' ? 'selected' : ''}>tentative</option><option ${e.status === 'canon' ? 'selected' : ''}>canon</option></select>
    </div><textarea id="r-statement" rows="5" placeholder="The rule, stated plainly. Conditions, exceptions.">${esc(e.statement)}</textarea>
    <div class="row"><button class="primary" id="r-save">Save rule</button><button id="r-cancel">Cancel</button></div>
    ${uses.length ? `<p class="muted">Used in ${uses.length} verse${uses.length > 1 ? 's' : ''}. Changing it affects:</p><div class="refs">${uses.map(refLink).join('')}</div>` : ''}</div>`);
  }
  out.push(`<div class="row"><input id="r-filter" placeholder="Filter rules" style="flex:1" value="${esc(S.ruleFilter ?? '')}"><button id="r-new">New rule</button></div>`);
  const f = (S.ruleFilter ?? '').toLowerCase();
  const shown = S.rules.filter((r) => !f || JSON.stringify(r).toLowerCase().includes(f));
  for (const cat of CATS) {
    const rs = shown.filter((r) => (r.category || 'other') === cat);
    if (!rs.length) continue;
    out.push(`<h3>${cat}</h3>`);
    for (const r of rs) {
      const n = new Set(r.tags.flatMap((t) => [...(I.tagRefs.get(t) ?? [])])).size;
      out.push(`<div class="card"><div class="head"><button class="link" data-rule="${esc(r.id)}">${esc(r.title)}</button><span class="pill ${r.status}">${r.status}</span>
        ${r.tags.map((t) => `<span class="tag ${r.status}">${esc(t)}</span>`).join(' ')}${r.forms.length ? `<small>‹${esc(r.forms.join(', '))}›</small>` : ''}<small>${n} verse${n === 1 ? '' : 's'}</small></div>
        ${r.statement ? `<p>${esc(r.statement)}</p>` : ''}</div>`);
    }
  }
  if (!S.rules.length && !e) out.push('<p class="muted">No rules yet. File one from a tag in the interlinear, or with New rule. Rules are saved to <code>world/language/grammar/</code>.</p>');
  return out.join('');
}

function renderIndex() {
  const I = buildIndex(), L = lookups(), out = [];
  out.push('<h3>Grammatical tags</h3><table class="idx"><tr><th>Tag</th><th>Forms</th><th>Rule</th></tr>');
  for (const [t, refs] of [...I.tagRefs].sort()) {
    const forms = I.tagForms.get(t), rules = L.tagRules.get(t);
    out.push(`<tr><td><span class="tag ${rules ? rules[0].status : 'none'}">${esc(t)}</span><br><small>${esc(tagMeaning(t) ?? '')} ${refs.size}×</small></td>
      <td class="${forms?.size > 1 ? 'multi' : ''}">${forms ? [...forms].map(([f, r]) => `‹${esc(f)}› ×${r.size}`).join('<br>') : '<small>fused only</small>'}</td>
      <td>${rules ? rules.map((r) => `<button class="link" data-rule="${esc(r.id)}">${esc(r.title)}</button>`).join('<br>') : `<button class="link" data-newrule="${esc(t)}" data-form="">File</button>`}</td></tr>`);
  }
  out.push('</table><h3>English gloss → Naedori</h3><table class="idx"><tr><th>Gloss</th><th>Forms</th></tr>');
  for (const [g, forms] of [...I.glossForm].sort()) {
    out.push(`<tr><td>${esc(g)}</td><td class="${forms.size > 1 ? 'multi' : ''}">${[...forms].map(([f, r]) => `‹${esc(f)}› ×${r.size}`).join(', ')}</td></tr>`);
  }
  out.push('</table><h3>Tag reference (Leipzig)</h3><table class="idx">');
  for (const [k, m] of Object.entries(LEIPZIG)) out.push(`<tr><td><code>${esc(k)}</code></td><td>${esc(m)}</td></tr>`);
  out.push('</table>');
  return out.join('');
}

// ---------- dictionary ----------

const SECTIONS = ['Usage', 'Etymology', 'Forms', 'Spelling', 'Open questions', 'Notes']; // same as site/tools/lexicon.mjs
const TYPES = ['root', 'word', 'name', 'affix'];
const CLASSES = ['noun', 'proper noun', 'verb', 'adjective', 'adverb', 'pronoun', 'numeral', 'determiner',
  'adposition', 'conjunction', 'particle', 'interjection']; // same as site/tools/lexicon.mjs
const GENDERS = { female: 'the: -ri', male: 'the: -li' }; // decisions/gender.md
const genderChip = (g) => (g ? `<span class="gchip g-${g}" title="${g} gender (${GENDERS[g]})">${g}</span>` : '');
const HINTS = {
  Usage: 'How the word is used: contexts, idioms, who says it, nuance.',
  Etymology: 'Where the word comes from. Link other words like [[kelis]].',
  Forms: 'Irregular or notable forms, e.g. Plural *Aegir*.',
  Spelling: 'How it is written in Latin letters: other or former spellings, unusual letters (e.g. strict spelling Naedhori).',
  'Open questions': 'Things you have not decided yet.',
  Notes: 'Anything else.',
};

// IPA symbols for the Kashovinu sounds, with plain-English hints.
const IPA = [
  ['a', 'a in father'], ['ɛ', 'e in bed (Naedori E)'], ['i', 'i in machine'], ['o', 'o in story'], ['u', 'u in rule'],
  ['k', 'k'], ['s', 's'], ['p', 'p'], ['t', 't'], ['x', 'ch in Scottish loch (Kh)'], ['ʃ', 'sh in ship (Sh)'], ['f', 'f (Ph)'],
  ['θ', 'th in thin (Th)'], ['ɣ', 'g in Spanish agua (G)'], ['ʒ', 's in measure (Z)'], ['v', 'v'], ['ð', 'th in the (Dh)'],
  ['r', 'r (exact sound not decided yet)'], ['l', 'l'], ['m', 'm'], ['n', 'n'],
  ['ˈ', 'stress: goes BEFORE the stressed syllable. /ˈa.ka.rɛ/ = AH-ka-reh'], ['ˌ', 'weaker (secondary) stress, also before its syllable'],
  ['.', 'syllable break: /a.ka.rɛ/'], ['ː', 'long: after a sound, /sː/ = a held s'],
];
const IPA_HINT = Object.fromEntries(IPA);
const SPELL = [['ae', 'aɛ̯'], ['kh', 'x'], ['sh', 'ʃ'], ['ph', 'f'], ['th', 'θ'], ['dh', 'ð'], ['d', 'ð'], ['g', 'ɣ'], ['z', 'ʒ'], ['e', 'ɛ']];
// Spelling → IPA with the stress and length rules (world/language/grammar/stress.md, vowel-length.md):
// stress on the second-to-last syllable; a stressed god-vowel (a o i u) in an open syllable is long.
// ponytail: counts the whole word as the stem, so suffixed forms like Kelisor (KE-li-sor) need a manual fix.
function ipaFromSpelling(form) {
  let s = form.toLowerCase().replace(/^-+|-+$/g, '');
  const seg = [];
  while (s) { const d = SPELL.find(([k]) => s.startsWith(k)); seg.push(d ? d[1] : s[0]); s = s.slice(d ? d[0].length : 1); }
  const isV = (x) => /^[aɛiou]/.test(x);
  const nuclei = seg.map((x, i) => (isV(x) ? i : -1)).filter((i) => i >= 0);
  if (!nuclei.length) return `/${seg.join('')}/`;
  // Split: one consonant between vowels starts the next syllable; of two or more, the first closes the previous one.
  const starts = [0];
  for (let n = 1; n < nuclei.length; n++) {
    const gap = nuclei[n] - nuclei[n - 1] - 1;
    starts.push(gap === 0 ? nuclei[n] : gap === 1 ? nuclei[n] - 1 : nuclei[n - 1] + 2);
  }
  const syl = starts.map((st, i) => seg.slice(st, starts[i + 1] ?? seg.length));
  const stressed = Math.max(0, syl.length - 2);
  const out = syl.map((x, i) => {
    let t = x.join('');
    if (i === stressed && isV(x[x.length - 1]) && /^[aoiu]$/.test(x[x.length - 1])) t += 'ː';
    return (i === stressed && syl.length > 1 ? 'ˈ' : i ? '.' : '') + t;
  });
  return `/${out.join('')}/`;
}
// Rough English respelling: /ˈa.ka.rɛ/ → AH-kah-reh.
const RESPELL = { a: 'ah', ɛ: 'eh', i: 'ee', o: 'oh', u: 'oo', x: 'kh', ʃ: 'sh', θ: 'th', ð: 'dh', ɣ: 'gh', ʒ: 'zh', 'ː': '' };
const RESPELL_DIPH = [['aɛ̯', 'ae']];
function respell(ipa) {
  const syl = ipa.replace(/[/\[\]]/g, '').split(/\.|(?=[ˈˌ])/).filter(Boolean);
  return syl.map((x) => { const st = /^[ˈ]/.test(x); const r = [...RESPELL_DIPH.reduce((t, [k, v]) => t.replaceAll(k, '\u0001'), x.replace(/[ˈˌ]/g, ''))].map((c) => (c === '\u0001' ? 'ae' : RESPELL[c] ?? c)).join(''); return st ? r.toUpperCase() : r; }).join('-');
}
const ipaHtml = (ipa) => [...ipa].map((c) => (IPA_HINT[c] ? `<span title="${esc(c)}: ${esc(IPA_HINT[c])}">${esc(c)}</span>` : esc(c))).join('');
const fileBase = (e) => e.file.replace(/\.md$/, '');
const glossTitle = (gl) => gl.split(/[-=.]/).filter(isTag).map((t) => `${t}: ${tagMeaning(t) ?? 'custom'}`).join('; ');

// Tiny markdown: paragraphs, "- " lists, *italic*, links (lexicon links open the entry; others become plain text).
function md(text) {
  const inline = (t) => esc(t)
    .replace(/\[\[([^\]]+)\]\]/g, (_, w) => {
      const e = S.lexicon.find((x) => fileBase(x) === w || keyOf(x.form) === keyOf(w));
      return e ? `<button class="link" data-dict="${esc(e.file)}">${esc(w)}</button>` : `<span class="lex missing" title="No entry yet">${esc(w)}</span>`;
    })
    .replace(/\[([^\]]+)\]\(([a-z0-9-]+\.md)\)/g, '<button class="link" data-dict="$2">$1</button>')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>');
  return String(text).trim().split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n');
    return lines.every((l) => /^\s*- /.test(l))
      ? `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*- /, ''))}</li>`).join('')}</ul>`
      : `<p>${inline(block)}</p>`;
  }).join('');
}

// Every word form in the translations that contains this entry, grouped by spelling + gloss.
function attestedForms(e) {
  const affix = e.type === 'affix', key = keyOf(e.form), forms = new Map();
  for (const [ref, v] of Object.entries(S.corpus)) for (const w of analyze(v).words) {
    if (!w.morphs.some((m) => m.form === key && (affix ? m.kind === 'gram' : m.kind === 'lex'))) continue;
    const seg = w.seg.toLowerCase().replace(/[^\p{L}\d\-=∅]/gu, ''), gl = w.gl.replace(/[,;:!?"“”()]/g, '');
    const k = `${seg}\u0000${gl}`;
    const f = forms.get(k) ?? forms.set(k, { seg, gl, plain: seg.replace(/[-=]/g, ''), refs: [] }).get(k);
    f.refs.push(ref);
  }
  return [...forms.values()].sort((a, b) => b.refs.length - a.refs.length || a.seg.localeCompare(b.seg));
}

function renderEntry(e) {
  const forms = attestedForms(e);
  const byFile = Object.fromEntries(S.lexicon.map((x) => [fileBase(x), x]));
  const parts = e.components.map((c) => byFile[c] ?? { form: c, gloss: 'missing entry', file: '' });
  const compounds = S.lexicon.filter((x) => x.components.includes(fileBase(e)));
  const link = (x) => `<button class="link" data-dict="${esc(x.file)}">${esc(x.form)}</button> <span class="muted">“${esc(x.gloss)}”</span>`;
  const sec = (name, html, cls = '') => html ? `<section class="dsec ${cls}"><h3>${esc(name)}</h3>${html}</section>` : '';
  const text = (name) => (e.sections[name] ? md(e.sections[name]) : '');
  const extra = Object.keys(e.sections).filter((k) => !SECTIONS.includes(k));
  const total = forms.reduce((n, f) => n + f.refs.length, 0);
  return `<div class="row"><button class="link" data-dict="">← All words</button><div class="spacer"></div><button id="d-edit">Edit</button></div>
    <div class="card entry">
      <div class="head"><span class="hw">${esc(e.form)}</span>${e.ipa && e.ipa !== 'null' ? `<span class="ipa">${ipaHtml(e.ipa)}</span><small class="muted">≈ ${esc(respell(e.ipa))}</small>` : ''}</div>
      <div class="pos">${e.class ? `<i>${esc(e.class)}</i>` : '<span class="muted">word class not set</span>'} ${genderChip(e.gender)}${!e.gender && /noun/.test(e.class) ? ' <span class="muted">· gender not set</span>' : ''} <small class="muted">· ${esc(e.type ?? '')}</small></div>
      ${e.senses.length ? `<ol class="senses">${e.senses.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '<p class="muted">Meaning not decided.</p>'}
      ${e.literal ? `<p class="lit">Literally “${esc(e.literal)}”</p>` : ''}
    </div>
    ${sec('Usage', text('Usage'))}
    ${sec('Etymology', [parts.length ? `<p>${parts.map(link).join(' + ')}</p>` : '', text('Etymology')].join(''))}
    ${sec('Forms', text('Forms'))}
    ${sec(`Forms in the translation (${total})`, forms.length ? `<table class="forms"><tr><th>Form</th><th>Gloss</th><th>Verses</th></tr>${forms.map((f) => `<tr>
        <td><div class="w">${esc(f.plain)}</div><div class="seg">${esc(f.seg)}</div></td>
        <td title="${esc(glossTitle(f.gl))}">${esc(f.gl)}</td>
        <td><div class="refs">${f.refs.sort((a, b) => byRef([a], [b])).slice(0, 6).map(refLink).join('')}${f.refs.length > 6 ? `<span class="muted">+${f.refs.length - 6}</span>` : ''}</div></td></tr>`).join('')}</table>`
      : '<p class="muted">Not used in any translated verse yet.</p>')}
    ${sec('Compounds and derived words', compounds.map((x) => `<div>${link(x)}</div>`).join(''))}
    ${sec('Spelling', text('Spelling'))}
    ${sec('Open questions', text('Open questions'), 'open')}
    ${sec('Notes', text('Notes'))}
    ${extra.map((k) => sec(k, text(k))).join('')}
    ${sec('Appears on wiki pages', e.attested_in.length ? `<p class="muted">${e.attested_in.map(esc).join(', ')}</p>` : '')}
    <p class="muted"><small><code>world/language/lexicon/${esc(e.file)}</code>${e.updated ? ` · updated ${esc(e.updated)}` : ''}</small></p>`;
}

function renderEntryEditor(d) {
  const sections = [...SECTIONS, ...Object.keys(d.sections).filter((k) => !SECTIONS.includes(k))];
  return `<div class="row"><button class="link" id="d-cancel">← ${d.file ? 'Back without saving' : 'Cancel'}</button></div>
    <h3>${d.file ? `Edit ${esc(d.form)}` : 'New word'}</h3>
    <div class="card"><div class="form-grid">
      <span>Form</span><input id="e-form" value="${esc(d.form)}" placeholder="kelis  (affix: -r or r-)" spellcheck="false">
      <span>IPA</span><div class="ipa-row"><input id="e-ipa" value="${esc(d.ipa && d.ipa !== 'null' ? d.ipa : '')}" placeholder="/kɛlis/" spellcheck="false">
        <button id="ipa-gen" title="Fill in from the spelling, using the Kashovinu sound values">From spelling</button><button id="ipa-keys" title="Show IPA symbols">Symbols ▾</button></div>
      <span></span><div><div id="ipa-pad" ${S.ipaPad ? '' : 'hidden'}>${IPA.map(([c, h]) => `<button data-ipa="${esc(c)}" title="${esc(h)}"><b>${esc(c)}</b><small>${esc(h)}</small></button>`).join('')}</div></div>
      <span></span><small class="muted" id="ipa-read">${d.ipa && d.ipa !== 'null' ? `≈ ${esc(respell(d.ipa))}` : 'Hover a symbol to see how it sounds.'}</small>
      <span>Class</span><select id="e-class"><option value="">(not decided)</option>${CLASSES.map((c) => `<option ${c === d.class ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <span>Gender</span><div class="gpick">${['', ...Object.keys(GENDERS)].map((g) => `<label class="${g ? `g-${g}` : ''}"><input type="radio" name="e-gender" value="${g}" ${g === (d.gender || '') ? 'checked' : ''}>${g ? `${g} <small>${esc(GENDERS[g])}</small>` : 'none'}</label>`).join('')}</div>
      <span>Type</span><select id="e-type">${TYPES.map((t) => `<option ${t === d.type ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <span>Senses</span><textarea id="e-senses" rows="3" placeholder="one meaning per line">${esc(d.senses.join('\n'))}</textarea>
      <span>Translates</span><input id="e-renders" value="${esc((d.renders ?? []).join(', '))}" placeholder="English words it renders: heavens, heaven" spellcheck="false">
      <span>Literally</span><input id="e-literal" value="${esc(d.literal)}" placeholder="silver-land  (for compounds)">
      <span>Built from</span><input id="e-components" list="lex-files" value="${esc(d.components.join(', '))}" placeholder="for compounds: kelis, or" spellcheck="false">
      <span></span><small class="muted">The words this one is made of, in order, separated by commas. They show as links at the top of Etymology.</small>
    </div>
    <datalist id="lex-files">${S.lexicon.map((x) => `<option value="${esc(fileBase(x))}">${esc(x.gloss ?? '')}</option>`).join('')}</datalist>
    <div class="row link-row"><small class="muted">Link a word into the text:</small><select id="e-link"><option value="">choose a word…</option>${[...S.lexicon].sort((a, b) => keyOf(a.form).localeCompare(keyOf(b.form))).map((x) => `<option value="${esc(x.form)}">${esc(x.form)}: ${esc(x.senses.join('; '))}</option>`).join('')}</select></div>
    ${sections.map((n) => `<label class="esec">${esc(n)} <small>${esc(HINTS[n] ?? '')}</small><textarea data-sec="${esc(n)}" rows="${d.sections[n] ? Math.min(8, d.sections[n].split('\n').length + 1) : 2}">${esc(d.sections[n] ?? '')}</textarea></label>`).join('')}
    <p class="muted"><small>Write <code>[[kelis]]</code> to link a word, or pick one above. A blank line starts a new paragraph, <code>- </code> starts a list item, and <code>*word*</code> is italic.</small></p>
    ${S.dictErr ? `<div class="issue error">${esc(S.dictErr)}</div>` : ''}
    <div class="row"><button class="primary" id="d-save">Save</button><button id="d-cancel2">Cancel</button><div class="spacer"></div>
      ${d.file ? `<button id="d-delete" class="${S.dictDelArm ? 'danger-on' : ''}">${S.dictDelArm ? 'Click again to delete' : 'Delete'}</button>` : ''}</div></div>`;
}

function readEntryEditor() {
  const v = (id) => $(id).value;
  const sections = {};
  document.querySelectorAll('[data-sec]').forEach((t) => { sections[t.dataset.sec] = t.value; });
  return {
    file: S.dictEdit.file, form: v('#e-form').trim(), ipa: v('#e-ipa').trim(), type: v('#e-type'), class: v('#e-class'), gender: document.querySelector('[name=e-gender]:checked')?.value ?? '',
    senses: v('#e-senses').split('\n').map((s) => s.trim()).filter(Boolean), literal: v('#e-literal').trim(),
    renders: v('#e-renders').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    components: v('#e-components').split(',').map((s) => s.trim().replace(/\.md$/, '')).filter(Boolean), sections,
  };
}

function editEntry(e) {
  S.dictEdit = e ? { ...e, senses: [...e.senses], components: [...e.components], renders: [...(e.renders ?? [])], sections: { ...e.sections } }
    : { file: null, form: '', ipa: '', type: 'word', class: '', gender: '', senses: [], literal: '', components: [], sections: {} };
  S.dictErr = null; S.dictDelArm = false; S.tab = 'dict';
  renderPanel();
  $('#e-form')?.focus();
}

function insertAt(el, text) {
  const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
  el.value = el.value.slice(0, a) + text + el.value.slice(b);
  el.focus();
  el.setSelectionRange(a + text.length, a + text.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function bindDictEditor() {
  const body = $('#panel-body');
  body.addEventListener('focusin', (e) => { if (e.target.dataset?.sec) S.lastSec = e.target.dataset.sec; });
  body.addEventListener('mousedown', (e) => { if (e.target.closest('[data-ipa]')) e.preventDefault(); });
  body.addEventListener('click', (e) => {
    const k = e.target.closest('[data-ipa]');
    if (k) return insertAt($('#e-ipa'), k.dataset.ipa);
    if (e.target.id === 'ipa-keys') { S.ipaPad = !S.ipaPad; $('#ipa-pad').hidden = !S.ipaPad; }
    if (e.target.id === 'ipa-gen') { $('#e-ipa').value = ipaFromSpelling($('#e-form').value); $('#e-ipa').dispatchEvent(new Event('input', { bubbles: true })); }
  });
  body.addEventListener('input', (e) => {
    if (e.target.id === 'e-ipa') $('#ipa-read').textContent = e.target.value ? `≈ ${respell(e.target.value)}` : '';
  });
  body.addEventListener('change', (e) => {
    if (e.target.id !== 'e-link' || !e.target.value) return;
    const ta = document.querySelector(`[data-sec="${S.lastSec ?? 'Etymology'}"]`);
    insertAt(ta, `[[${e.target.value}]]`);
    e.target.value = '';
  });
}

async function dictAction(id) {
  if (id === 'd-edit') return editEntry(S.lexicon.find((x) => x.file === S.dictOpen));
  if (id === 'd-new') return editEntry(null);
  if (id === 'd-cancel' || id === 'd-cancel2') { S.dictEdit = null; return renderPanel(); }
  try {
    if (id === 'd-save') {
      const entry = readEntryEditor();
      S.dictEdit = { ...S.dictEdit, ...entry };
      const { file } = await api('/api/lexicon', { method: 'PUT', body: JSON.stringify(entry) });
      S.dictOpen = file;
    } else if (id === 'd-delete') {
      if (!S.dictDelArm) { S.dictDelArm = true; return renderPanel(); }
      await api(`/api/lexicon?file=${encodeURIComponent(S.dictEdit.file)}`, { method: 'DELETE' });
      S.dictOpen = null;
    }
    S.dictEdit = null; S.dictErr = null; S.dictDelArm = false;
    S.lexicon = await api('/api/lexicon');
    renderInterlinear();
  } catch (err) {
    S.dictErr = err.message; S.dictDelArm = false;
  }
  renderPanel();
}

function renderDictionary() {
  if (S.dictEdit) return renderEntryEditor(S.dictEdit);
  const open = S.lexicon.find((e) => e.file === S.dictOpen);
  if (open) return renderEntry(open);
  const q = (S.dictQ ?? '').toLowerCase();
  const counts = {};
  for (const v of Object.values(S.corpus)) for (const w of analyze(v).words) for (const m of w.morphs)
    if (m.form) counts[`${m.kind === 'gram' ? 'affix' : 'word'}:${m.form}`] = (counts[`${m.kind === 'gram' ? 'affix' : 'word'}:${m.form}`] ?? 0) + 1;
  const rows = S.lexicon
    .filter((e) => !q || e.form.toLowerCase().includes(q) || (e.gloss ?? '').toLowerCase().includes(q))
    .filter((e) => !S.dictG || (S.dictG === 'unset' ? !e.gender && (!e.class || /noun/.test(e.class)) && e.type !== 'affix' : e.gender === S.dictG))
    .sort((a, b) => keyOf(a.form).localeCompare(keyOf(b.form)))
    .map((e) => {
      const n = counts[`${e.type === 'affix' ? 'affix' : 'word'}:${keyOf(e.form)}`] ?? 0;
      return `<div class="dict-row" data-dict="${esc(e.file)}"><span class="hw">${esc(e.form)}</span><span class="g">${esc(e.senses.join('; ') || '—')}</span><small class="muted"><i>${esc(e.class)}</i> ${genderChip(e.gender)}</small>
        <small class="muted">${esc(e.type ?? '')}${n ? ` · used ${n}×` : ''}${e.sections['Open questions'] ? ' · open questions' : ''}</small></div>`;
    });
  return `<div class="row"><input id="d-filter" placeholder="Search Naedori or English" style="flex:1" value="${esc(S.dictQ ?? '')}"><button id="d-new">New word</button></div>
    <div class="gfilter">${[['', 'all'], ...Object.keys(GENDERS).map((g) => [g, g]), ['unset', 'no gender yet']].map(([g, l]) => `<button data-gf="${g}" class="${(S.dictG ?? '') === g ? 'on' : ''} ${g && g !== 'unset' ? `g-${g}` : ''}">${l}</button>`).join('')}</div>
    <h3>${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</h3>${rows.join('') || '<p class="muted">No match.</p>'}`;
}

// ---------- sounds (source: world/language/kashovinu.md) ----------

const GOD_EL = { Akare: 'fire', Osole: 'water', Ipime: 'wind', Utune: 'earth' };
const ROWS = [['Strong', 'Akare'], ['Strange', 'Osole'], ['Sweet', 'Ipime'], ['Silent', 'Utune']];
const COLS = [['Akare', 'back of the mouth'], ['Osole', 'sibilants'], ['Ipime', 'lips'], ['Utune', 'teeth']];
const KGRID = [['K', 'S', 'P', 'T'], ['Kh', 'Sh', 'Ph', 'Th'], ['G', 'Z', 'V', 'Dh'], ['R', 'L', 'M', 'N']];
const LETTER_IPA = { K: 'k', S: 's', P: 'p', T: 't', Kh: 'x', Sh: 'ʃ', Ph: 'f', Th: 'θ', G: 'ɣ', Z: 'ʒ', V: 'v', Dh: 'ð', R: 'r', L: 'l', M: 'm', N: 'n', A: 'a', E: 'ɛ', I: 'i', O: 'o', U: 'u', AE: 'aɛ̯' };
// IPA-style chart: places left to right (front of mouth to back), manners top to bottom; voiceless before voiced.
const PLACES = ['Labial', 'Dental', 'Alveolar', 'Post-alveolar', 'Velar'];
const MANNERS = [
  ['Plosive', [['P'], ['T'], [], [], ['K']]],
  ['Nasal', [['M'], ['N'], [], [], []]],
  ['Fricative', [['Ph', 'V'], ['Th', 'Dh'], ['S'], ['Sh', 'Z'], ['Kh', 'G']]],
  ['Lateral', [[], [], ['L'], [], []]],
  ['Rhotic (sound not decided)', [[], [], ['R'], [], []]],
];
const VOWEL_POS = [['I', 14, 10, 'Ipime'], ['U', 86, 10, 'Utune'], ['E', 26, 52, null], ['O', 86, 46, 'Osole'], ['A', 50, 88, 'Akare']];

// Split a romanized form into Kashovinu letters (digraphs first; "ae" kept as its two vowels).
function letters(form) {
  let s = form.toLowerCase().replace(/[^a-z]/g, ''), out = [];
  while (s) { const d = ['kh', 'sh', 'ph', 'th', 'dh'].find((k) => s.startsWith(k)); const l = d ?? s[0]; out.push(l === 'd' ? 'Dh' : l[0].toUpperCase() + l.slice(1)); s = s.slice(l.length); }
  return out;
}

function renderSounds() {
  const uses = {};
  for (const e of S.lexicon) {
    const ls = new Set(letters(e.form));
    if (/ae/i.test(e.form)) ls.add('AE');
    for (const l of ls) (uses[l] ??= []).push(e);
  }
  const godOf = {};
  KGRID.forEach((row, r) => row.forEach((l, c) => { godOf[l] = `column ${COLS[c][0]} (${COLS[c][1]}), row ${ROWS[r][0]} (${ROWS[r][1]})`; }));
  const cell = (l) => {
    const n = uses[l]?.length ?? 0;
    return `<button class="snd ${n ? '' : 'unused'} ${S.sound === l ? 'on' : ''}" data-snd="${l}" title="${esc(`${l} /${LETTER_IPA[l]}/: ${IPA_HINT[LETTER_IPA[l]] ?? ''}${godOf[l] ? `. Kashovinu: ${godOf[l]}` : ''}`)}">
      <b>${l}</b><span>${esc(LETTER_IPA[l])}</span><small>${n || '–'}</small></button>`;
  };
  const sel = S.sound && uses[S.sound];
  const phon = S.rules.filter((r) => r.category === 'phonology');
  return `<p class="muted"><small>Click a sound to list the words that use it. The small number is how many dictionary words contain it; greyed sounds are unused so far. Hover for how it sounds.</small></p>
    <h3>Consonants (IPA chart)</h3>
    <div class="chart-wrap"><table class="chart"><tr><th></th>${PLACES.map((p) => `<th>${p}</th>`).join('')}</tr>
      ${MANNERS.map(([m, cells]) => `<tr><th>${m}</th>${cells.map((c) => `<td>${c.map(cell).join('')}</td>`).join('')}</tr>`).join('')}</table></div>
    <h3>Consonants (Kashovinu grid)</h3>
    <div class="chart-wrap"><table class="chart"><tr><th></th>${COLS.map(([g, d]) => `<th><span class="g-${GOD_EL[g]}">${g}</span><br><small>${d}</small></th>`).join('')}</tr>
      ${KGRID.map((row, r) => `<tr><th><span class="g-${GOD_EL[ROWS[r][1]]}">${ROWS[r][0]}</span><br><small>${ROWS[r][1]}</small></th>${row.map((l) => `<td>${cell(l)}</td>`).join('')}</tr>`).join('')}</table></div>
    <h3>Vowels</h3>
    <div class="vowel-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="4,4 96,4 96,96 34,96" /><line x1="18" y1="50" x2="96" y2="50" /></svg>
      <span class="vlab" style="left:4%;top:-14px">front</span><span class="vlab" style="right:4%;top:-14px">back</span>
      <span class="vlab" style="left:-2px;top:2%">close</span><span class="vlab" style="left:-2px;bottom:2%">open</span>
      ${VOWEL_POS.map(([l, x, y, god]) => `<div class="vpos ${god ? `g-${GOD_EL[god]}` : 'g-neutral'}" style="left:${x}%;top:${y}%">${cell(l)}<small>${god ?? 'no god'}</small></div>`).join('')}
    </div>
    <p>Diphthong: ${cell('AE')} <small class="muted">one syllable (AE-gir)</small></p>
    <p class="muted"><small>Long vowels: a o i u become aː oː iː uː when stressed in an open syllable; e never lengthens.</small></p>
    ${sel ? `<h3>Words with ${esc(S.sound)} (${sel.length})</h3><div class="refs">${sel.map((e) => `<button class="link" data-dict="${esc(e.file)}">${esc(e.form)}</button>`).join('')}</div>` : ''}
    <h3>Sound rules</h3>
    ${phon.length ? phon.map((r) => `<div class="card"><div class="head"><button class="link" data-rule="${esc(r.id)}">${esc(r.title)}</button><span class="pill ${r.status}">${r.status}</span></div><p>${esc(r.statement)}</p></div>`).join('') : '<p class="muted">No phonology rules yet.</p>'}
    <p class="muted"><small>Letters and sounds come from <code>world/language/kashovinu.md</code>.</small></p>`;
}

// ponytail: re-checks the whole corpus on every keystroke; fine for a few books, memoize per verse if typing lags.
function renderPanel() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  document.querySelector('main').classList.toggle('wide', S.tab === 'dict' || S.tab === 'sounds');
  const issues = allIssues().filter((i) => i.level !== 'info').length;
  $('#conf-count').textContent = issues ? `(${issues})` : '';
  const body = $('#panel-body');
  const focusId = ['r-filter', 'd-filter'].find((id) => document.activeElement?.id === id);
  if (S.tab === 'prec') body.innerHTML = renderPrecedents();
  else if (S.tab === 'rules') body.innerHTML = renderRules();
  else if (S.tab === 'dict') body.innerHTML = renderDictionary();
  else if (S.tab === 'sounds') body.innerHTML = renderSounds();
  else if (S.tab === 'tags') body.innerHTML = renderIndex();
  else {
    const all = allIssues();
    body.innerHTML = all.length ? ['error', 'warn', 'info'].map((lvl) => {
      const xs = all.filter((i) => i.level === lvl);
      return xs.length ? `<h3>${{ error: 'Contradictions', warn: 'Missing decisions', info: 'Worth a look' }[lvl]} (${xs.length})</h3>${xs.map((i) => issueHtml(i, true)).join('')}` : '';
    }).join('') : '<p class="muted">No conflicts across the translation.</p>';
  }
  const f = focusId && $('#' + focusId);
  if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
}

// ---------- editing & saving ----------

let saveTimer = null, dirty = false;
function setSave(t) { $('#save-state').textContent = t; }

async function save() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  setSave('Saving…');
  try {
    await api(`/api/chapter?book=${S.book}&ch=${S.ch}`, { method: 'PUT', body: JSON.stringify({ verses: S.verses }) });
    setSave('Saved');
  } catch (e) {
    dirty = true;
    setSave('Save failed');
    console.error(e);
  }
}

function edit(field, value) {
  const v = (S.verses[S.v] ??= {});
  v[field] = value;
  if (field !== 'status' && !v.status && (v.text || v.gloss)) { v.status = 'draft'; $('#status').value = 'draft'; }
  v.updated = new Date().toISOString().slice(0, 10);
  const k = refKey(S.book, S.ch, S.v);
  if (v.text || v.gloss || v.free || v.notes) { S.corpus[k] = v; S.corpusWeb[k] = S.web[S.v - 1]; } else { delete S.corpus[k]; delete S.verses[S.v]; }
  dirty = true;
  setSave('Unsaved');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 700);
  renderInterlinear();
  renderPanel();
  updateNavItem();
}

// ---------- navigation ----------

async function go(book, ch, v, { push = true } = {}) {
  const b = S.byCode[book];
  if (!b) return;
  ch = Math.min(Math.max(1, ch || 1), b.chapters.length);
  v = Math.min(Math.max(1, v || 1), b.chapters[ch - 1]);
  if (book !== S.book || ch !== S.ch) {
    await save();
    const data = await api(`/api/chapter?book=${book}&ch=${ch}`);
    S.web = data.web;
    S.verses = data.verses;
  }
  Object.assign(S, { book, ch, v });
  if (push) history.replaceState(null, '', `#${book}.${ch}.${v}`);
  renderNav();
  await renderVerse();
}

function step(d) {
  const b = S.byCode[S.book];
  let { ch, v } = S;
  v += d;
  if (v < 1) { if (ch > 1) { ch--; v = b.chapters[ch - 1]; } else v = 1; }
  if (v > b.chapters[ch - 1]) { if (ch < b.chapters.length) { ch++; v = 1; } else v = b.chapters[ch - 1]; }
  go(S.book, ch, v);
}

function parseRef(q) {
  const m = q.trim().match(/^(\d?\s*[a-z][a-z .]*?)\s*(\d+)?(?:\s*[:.]\s*(\d+))?$/i);
  if (!m) return null;
  const want = m[1].toLowerCase().replace(/[\s.]/g, '');
  const sub = (s) => { let i = 0; for (const c of s) if (c === want[i]) i++; return i === want.length; };
  const flat = (b) => b.name.toLowerCase().replace(/\s/g, '');
  const b = S.books.find((b) => b.code.toLowerCase() === want) || S.books.find((b) => flat(b).startsWith(want))
    || S.books.filter((b) => flat(b)[0] === want[0] && sub(flat(b))).sort((x, y) => flat(x).length - flat(y).length)[0];
  return b ? [b.code, Number(m[2]) || 1, Number(m[3]) || 1] : null;
}

// ---------- events ----------

function bind() {
  for (const [id, field] of [['#f-text', 'text'], ['#f-spoken', 'spoken'], ['#f-gloss', 'gloss'], ['#f-free', 'free'], ['#f-notes', 'notes']])
    $(id).addEventListener('input', (e) => { edit(field, e.target.value); if (field === 'text') $('#f-spoken').placeholder = spokenOf(e.target.value); });
  $('#status').addEventListener('change', (e) => edit('status', e.target.value));
  $('#panel-body').addEventListener('click', async (e) => {
    const t = e.target.closest('[data-draft], [data-draftch]');
    if (!t) return;
    if (t.dataset.draft) applyDraft(S.v, draftOf(S.web[S.v - 1]));
    else S.web.forEach((en, i) => { const d = draftOf(en); if (d.content >= 2) applyDraft(i + 1, d); });
    dirty = true; await save(); renderNav(); await renderVerse();
  });
  $('#book').addEventListener('change', (e) => go(e.target.value, 1, 1));
  $('#chapters').addEventListener('click', (e) => { const c = e.target.dataset.ch; if (c) go(S.book, Number(c), 1); });
  $('#verses').addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) go(S.book, S.ch, Number(li.dataset.v)); });
  $('#prev').addEventListener('click', () => step(-1));
  $('#next').addEventListener('click', () => step(1));
  $('#src').addEventListener('change', (e) => { S.src = e.target.value; renderVerse(); });
  $('#goto').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const r = parseRef(e.target.value);
    if (r) { go(...r); e.target.value = ''; e.target.blur(); } else e.target.select();
  });
  document.querySelector('.tabs').addEventListener('click', (e) => { const t = e.target.closest('button')?.dataset.tab; if (t) { S.tab = t; renderPanel(); } });

  // Delegated actions: refs, rules, lexicon.
  document.addEventListener('click', async (e) => {
    const snd = e.target.closest('[data-snd]');
    if (snd) { S.sound = S.sound === snd.dataset.snd ? null : snd.dataset.snd; return renderPanel(); }
    const gf = e.target.closest('[data-gf]');
    if (gf) { S.dictG = gf.dataset.gf; return renderPanel(); }
    const d = e.target.closest('#d-edit,#d-new,#d-cancel,#d-cancel2,#d-save,#d-delete');
    if (d) return dictAction(d.id);
    const t = e.target.closest('[data-go],[data-dict],[data-rule],[data-newrule],[data-addlex],[data-tag],#r-new,#r-save,#r-cancel');
    if (!t) return;
    if (t.dataset.go) { const [b, cv] = t.dataset.go.split(' '); const [c, v] = cv.split(':').map(Number); return go(b, c, v); }
    if (t.dataset.tag !== undefined && t.classList.contains('tag')) {
      const rules = lookups().tagRules.get(t.dataset.tag);
      return rules ? openRule(rules[0]) : newRule(t.dataset.tag, t.dataset.form);
    }
    if (t.dataset.dict !== undefined) { S.dictEdit = null; S.dictOpen = t.dataset.dict; S.tab = 'dict'; renderPanel(); $('#panel-body').scrollTop = 0; return; }
    if (t.dataset.rule) return openRule(S.rules.find((r) => r.id === t.dataset.rule));
    if (t.dataset.newrule) return newRule(t.dataset.newrule, t.dataset.form);
    if (t.dataset.addlex) {
      t.disabled = true;
      await api('/api/lexicon', { method: 'POST', body: JSON.stringify({ form: t.dataset.addlex, gloss: t.dataset.gloss, type: t.dataset.type, ref: $('#ref').textContent }) });
      S.lexicon = await api('/api/lexicon');
      renderInterlinear();
      return renderPanel();
    }
    if (t.id === 'r-new') return newRule('', '');
    if (t.id === 'r-cancel') { S.ruleEdit = null; return renderPanel(); }
    if (t.id === 'r-save') {
      const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
      const rule = {
        id: S.ruleEdit.id, title: $('#r-title').value, category: $('#r-cat').value,
        tags: split($('#r-tags').value).map((x) => x.toUpperCase()), forms: split($('#r-forms').value),
        status: $('#r-status').value, statement: $('#r-statement').value,
      };
      try {
        await api('/api/rules', { method: 'PUT', body: JSON.stringify(rule) });
      } catch (err) { return alert(err.message); }
      S.rules = await api('/api/rules');
      S.ruleEdit = null;
      renderInterlinear();
      renderPanel();
    }
  });
  document.addEventListener('input', (e) => { if (e.target.id === 'r-filter') { S.ruleFilter = e.target.value; renderPanel(); }
    if (e.target.id === 'd-filter') { S.dictQ = e.target.value; renderPanel(); } });

  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 's') { e.preventDefault(); save(); }
    if (mod && e.key === 'k') { e.preventDefault(); $('#goto').focus(); }
    if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
  });
  window.addEventListener('hashchange', () => { const [b, c, v] = location.hash.slice(1).split('.'); go(b, Number(c), Number(v), { push: false }); });
  window.addEventListener('beforeunload', (e) => { if (dirty) { save(); e.preventDefault(); } });
}

function openRule(r) {
  if (!r) return;
  S.ruleEdit = { ...r, tags: [...r.tags], forms: [...r.forms] };
  S.tab = 'rules';
  renderPanel();
}
function newRule(tag, form) {
  S.ruleEdit = { title: '', category: 'other', tags: tag ? [tag] : [], forms: form ? [form] : [], status: 'tentative', statement: '' };
  S.tab = 'rules';
  renderPanel();
  $('#r-title')?.focus();
}

// ---------- gloss autocomplete ----------

const ac = { items: [], i: 0, suppress: false };

function glossAlts(e) {
  return e.type === 'name' ? [e.form] : e.senses;
}

function currentToken(ta) {
  const pos = ta.selectionStart, v = ta.value;
  const a = v.slice(0, pos).match(/[^\s\-=.]*$/)[0], b = v.slice(pos).match(/^[^\s\-=.]*/)[0];
  return { start: pos - a.length, end: pos + b.length, text: a };
}

function suggestions(tok, force) {
  const t = tok.trim();
  if (!t && !force) return [];
  const up = t.toUpperCase(), low = t.toLowerCase(), out = [], seen = new Set();
  const push = (insert, desc, src) => { if (!seen.has(insert)) { seen.add(insert); out.push({ insert, desc, src }); } };
  for (const r of S.rules) for (const tag of r.tags)
    if (tag.startsWith(up) || (low.length > 1 && r.title.toLowerCase().includes(low)))
      push(tag, [r.title, tagMeaning(tag)].filter(Boolean).join(' · '), `${r.status} rule`);
  for (const e of S.lexicon) if (e.type !== 'affix' && e.gloss && e.gloss !== 'null')
    for (const alt of glossAlts(e)) if (alt.toLowerCase().startsWith(low) || (low.length > 1 && alt.toLowerCase().includes(low)))
      push(alt.replace(/\s+/g, '.'), `‹${e.form}› ${e.gloss}`, 'lexicon');
  for (const [k, m] of Object.entries(LEIPZIG))
    if (k.startsWith(up) || (low.length > 1 && m.toLowerCase().includes(low))) push(k, m, 'tag');
  const rank = (x) => (x.insert.toLowerCase() === low ? 0 : x.insert.toLowerCase().startsWith(low) ? 1 : 2);
  return out.map((x, n) => [x, n]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x).slice(0, 60);
}

function showAc(force = false) {
  const ta = $('#f-gloss');
  if (ac.suppress) { ac.suppress = false; return hideAc(); }
  ac.items = suggestions(currentToken(ta).text, force);
  ac.i = 0;
  if (!ac.items.length) return hideAc();
  $('#ac').innerHTML = ac.items.map((x, n) =>
    `<li data-i="${n}" class="${n === 0 ? 'on' : ''}"><span class="k">${esc(x.insert)}</span><span>${esc(x.desc)}</span><span class="src">${esc(x.src)}</span></li>`).join('');
  const ta2 = $('#f-gloss'), box = $('#ac'), { x, y } = caretXY(ta2, currentToken(ta2).start);
  box.hidden = false;
  box.style.left = `${Math.max(0, Math.min(x, ta2.offsetWidth - box.offsetWidth))}px`;
  box.style.top = `${y + 4}px`;
}
// Pixel position of character `index` inside a textarea (mirror-div technique).
function caretXY(ta, index) {
  const cs = getComputedStyle(ta), d = document.createElement('div');
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'boxSizing'])
    d.style[p] = cs[p];
  Object.assign(d.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: `${ta.offsetWidth}px` });
  d.textContent = ta.value.slice(0, index);
  const mark = d.appendChild(document.createElement('span'));
  mark.textContent = '\u200b';
  document.body.appendChild(d);
  const xy = { x: mark.offsetLeft - ta.scrollLeft, y: mark.offsetTop + mark.offsetHeight - ta.scrollTop };
  d.remove();
  return xy;
}

function hideAc() { $('#ac').hidden = true; ac.items = []; }
function moveAc(d) {
  ac.i = (ac.i + d + ac.items.length) % ac.items.length;
  document.querySelectorAll('#ac li').forEach((li, n) => li.classList.toggle('on', n === ac.i));
  $('#ac li.on')?.scrollIntoView({ block: 'nearest' });
}
function acceptAc(n = ac.i) {
  const ta = $('#f-gloss'), x = ac.items[n];
  if (!x) return;
  const { start, end } = currentToken(ta);
  ta.value = ta.value.slice(0, start) + x.insert + ta.value.slice(end);
  ta.setSelectionRange(start + x.insert.length, start + x.insert.length);
  hideAc();
  ac.suppress = true;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

function bindAc() {
  const ta = $('#f-gloss');
  ta.addEventListener('input', () => showAc());
  ta.addEventListener('blur', () => setTimeout(hideAc, 100));
  ta.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); return showAc(true); }
    if ($('#ac').hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); moveAc(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveAc(-1); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acceptAc(); }
    else if (e.key === 'Escape') { e.preventDefault(); hideAc(); }
  });
  $('#ac').addEventListener('mousedown', (e) => { e.preventDefault(); const li = e.target.closest('li'); if (li) acceptAc(Number(li.dataset.i)); });
}

// ---------- search ----------

let searchSeq = 0, searchTimer = null;
const termRe = (terms) => terms.length
  ? new RegExp(terms.map((t) => `\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, "[\\w’']*").replace(/\s+/g, '\\s+')}\\b`).join('|'), 'gi')
  : null;
function highlight(text, re) {
  if (!re) return esc(text);
  let out = '', last = 0;
  for (const m of text.matchAll(re)) { out += esc(text.slice(last, m.index)) + `<mark>${esc(m[0])}</mark>`; last = m.index + m[0].length; }
  return out + esc(text.slice(last));
}

async function runSearch(q) {
  const seq = ++searchSeq;
  if (!q.trim()) { $('#results').innerHTML = ''; $('#search-meta').textContent = ''; return; }
  const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
  if (seq !== searchSeq) return;
  const re = termRe(data.terms || []);
  const words = (data.terms || []).map((t) => t.toLowerCase().replace(/\*/g, ''));
  const mine = Object.entries(S.corpus).filter(([, v]) => {
    const hay = `${(v.text || '').replace(/[-=]/g, '')} ${spokenText(v)} ${v.gloss || ''} ${v.free || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).sort(byRef);
  const li = (ref, html) => { const st = S.corpus[ref]?.status ?? ''; return `<li data-go="${esc(ref)}" class="${st}"><span class="dot"></span> <span class="r">${esc(refName(ref))}</span>${html}</li>`; };
  $('#search-meta').textContent = `${data.total} English verse${data.total === 1 ? '' : 's'}${data.total > data.results.length ? ` (showing ${data.results.length})` : ''}${mine.length ? `, ${mine.length} of yours` : ''}`;
  $('#results').innerHTML =
    (mine.length ? `<li class="h">Your translations</li>${mine.map(([r, v]) => li(r, `${esc((v.text || '').replace(/[-=]/g, ''))} <span class="muted">${esc(v.gloss)}</span>`)).join('')}<li class="h">English (WEB)</li>` : '') +
    data.results.map((x) => li(x.ref, highlight(x.text, re))).join('');
}

function renderChips() {
  const words = new Set();
  for (const e of S.lexicon) if (!['name', 'affix'].includes(e.type) && e.gloss && e.gloss !== 'null')
    for (const alt of glossAlts(e)) words.add(alt.split(/\s+/)[0].toLowerCase());
  $('#chips').innerHTML = [...words].sort().map((w) => `<button data-q="${esc(w)}">${esc(w)}</button>`).join('');
}

function setMode(mode) {
  document.querySelectorAll('.mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('#browse').hidden = mode !== 'browse';
  $('#search').hidden = mode !== 'search';
  if (mode === 'search') { renderChips(); $('#q').focus(); $('#q').select(); }
  else renderNav();
}

function bindSearch() {
  document.querySelector('.mode').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m) setMode(m); });
  $('#q').addEventListener('input', (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => runSearch(e.target.value), 200); });
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(searchTimer); runSearch(e.target.value); } });
  $('#chips').addEventListener('click', (e) => { const q = e.target.dataset.q; if (q) { $('#q').value = q; runSearch(q); } });
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); setMode('search'); } });
}

// ---------- start ----------

const { esv, books } = await api('/api/books');
Object.assign(S, { esv, books, byCode: Object.fromEntries(books.map((b) => [b.code, b])), src: esv ? 'esv' : 'web' });
$('#src').value = S.src;
if (!esv) { const o = $('#src option[value="esv"]'); o.disabled = true; o.textContent = 'ESV (set ESV_API_KEY)'; }
$('#book').innerHTML = `<optgroup label="Old Testament">${books.slice(0, 39).map((b) => `<option value="${b.code}">${b.name}</option>`).join('')}</optgroup>
  <optgroup label="New Testament">${books.slice(39).map((b) => `<option value="${b.code}">${b.name}</option>`).join('')}</optgroup>`;
const [tr, rules, lexicon] = await Promise.all([api('/api/translations'), api('/api/rules'), api('/api/lexicon')]);
Object.assign(S, { corpus: tr.verses, corpusWeb: tr.web, rules, lexicon });
// Files change outside this tab (dictionary or rules edited elsewhere, or by Claude): re-read them when the tab regains focus.
async function refresh() {
  if (dirty) return;
  const [tr, rules, lexicon, chap] = await Promise.all([api('/api/translations'), api('/api/rules'), api('/api/lexicon'), api(`/api/chapter?book=${S.book}&ch=${S.ch}`)]);
  if (dirty) return;
  const changed = JSON.stringify(chap.verses) !== JSON.stringify(S.verses);
  Object.assign(S, { corpus: tr.verses, corpusWeb: tr.web, rules, lexicon });
  if (changed) { S.verses = chap.verses; renderNav(); await renderVerse(); } else { renderInterlinear(); renderPanel(); }
}
window.addEventListener('focus', () => refresh().catch(console.error));
bind();
bindAc();
bindSearch();
bindDictEditor();
const [hb, hc, hv] = location.hash.slice(1).split('.');
await go(S.byCode[hb] ? hb : 'GEN', Number(hc) || 1, Number(hv) || 1, { push: !!S.byCode[hb] });
