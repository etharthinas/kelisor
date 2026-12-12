# Meta wiki index

Catalog of every page in `meta/wiki/` and `meta/sources/`. One line each: `- [Title](path) — summary`.

## Core
- [Open questions](open-questions.md) — unresolved questions, contradictions, deferred decisions

## Decisions
- [Repo structure](decisions/repo-structure.md) — output (`world/`, `site/`, `novel/`) vs. maintenance (`meta/`)
- [Wiki framing](decisions/wiki-framing.md) — author's voice, everything true, no spoilers, novel later
- [Language from seed names](decisions/language-from-seed-names.md) — user's existing names seed the language; lexicon enforces consistency
- [Lexicon format](decisions/lexicon-format.md) — one file per entry, frontmatter schema
- [Kashovinu sounds](decisions/kashovinu-sounds.md) — Ph=/f/, E=/ɛ/, Naedhori, no sound–meaning link, gods are myth
- [Script](decisions/script.md) — featural abugida: column sign + row mark, inherent E, LTR, curves
- [Glyph maker](decisions/glyph-maker.md) — authoring tool, glyphs.json, TTF build, keymap-as-cmap
- [Nikelis rename](decisions/nikelis-rename.md) — Nykelis → Nikelis; *kelis* = silver
- [Conquest settlement](decisions/conquest-settlement.md) — client Akeni lord in the west, Naedori over Akeni peasants in the east, free Akeni in the northern mountains
- [Translation workbench](decisions/translation-workbench.md) — Bible translation tool: interlinear verses, grammar ledger in `world/language/grammar/`, live contradiction checks; ESV via capped cache, WEB fallback
- [Gender](decisions/gender.md) — five elemental noun genders: fire, water, wind, earth (one per god) + neutral (E)
- [Morphological type](decisions/morphological-type.md) — agglutinative core; fusion only where sound change causes it
- [Gen 1:1 sound fit](decisions/gen-1-1-sound-fit.md) — -it → -is, codas r/s/l/n, softening (Ipime → phime), thune = earth, -ri female / -li male
- [Map editor](decisions/map-editor.md) — local zero-dependency editor; painted terrain grid + vector features in `world/geography/map.json`

## Proposals
- [Sweet-row softening](proposals/sweet-row-lenition.md) — the Sweet row as old /b d g/ softened, Greek-style; explains the missing voiced stops
- [Romanization](proposals/romanization.md) — D for /ð/, G for /ɣ/; makes *Naedori* the strict spelling
- [Phonotactics](proposals/phonotactics.md) — observed sound patterns in existing words + candidate rules (initial stress, (C)V(C), E as linking vowel)
- [Genesis 1:1 draft](proposals/gen-1-1-draft.md) — Claude's draft translation, *thu Akare ni-or sa or vel*: new words, God = Akare?, SOV
- [Replacing -zi](proposals/nominative-zi.md) — options for the honorific nominative: -ti, -ka, or honour on the verb
- [Gen 1:2 gloss](proposals/gen-1-2-gloss.md): suggested gloss for Gen 1:2, and the choices it forces (NOM for ordinary nouns, tense vs aspect, the copula, plural).

## Sources (user's raw notes, unmodified)
- [history-chat-2026-10-14c.md](../sources/history-chat-2026-10-14c.md) — *or* "land", *ni* "light", *nikelis* "iron"; west/east/mountains after the conquest
- [history-chat-2026-10-14b.md](../sources/history-chat-2026-10-14b.md) — Nikelis rename, *kelis* "silver", east/west settlement after the conquest
- [history-chat-2026-10-14.md](../sources/history-chat-2026-10-14.md) — Akeni, Naedori arrival, seven cities, Nikelis Essenir → `world/history/*`, `world/culture/akeni.md`, `world/geography/kelisor.md`, `world/characters/nikelis-essenir.md`, lexicon
- [naedori.md](../sources/naedori.md) — pantheon, Kashovinu, Aegir → broken down into `world/culture/naedori*.md`, `world/language/kashovinu.md`, `world/society/aegir.md`, lexicon
