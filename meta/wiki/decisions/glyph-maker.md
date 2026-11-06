# Glyph maker

- **Date:** 2026-10-14 (Claude's technical call, within the user's requirements: save as TTF, map keyboard keys to glyphs)
- **Run:** `npm run glyphs` in `site/` → http://localhost:4801. TTF builds need the Python venv once (see the header of `site/tools/glyph-server.mjs`).
- **Code:** `site/tools/glyph-maker/` (editor; `js/script.js` is the reusable script model), `site/tools/glyph-server.mjs` (local server), `site/tools/glyph-maker/build_font.py` (fontTools + skia-pathops).
- **Data:** `world/language/script/glyphs.json` is the source of truth for glyph shapes. The TTF in the same folder is built from it and can be rebuilt at any time.

## Design
- **Parts, not letters.** The user draws 4 column signs, 4 row marks, 4 vowel marks, a no-vowel mark, and a carrier (or 5 standalone vowels). The 16 consonants compose automatically. Any consonant can be given a custom form that breaks the pattern. This enforces the [script decision](script.md) in the tool itself.
- **Strokes, not outlines.** Glyphs are centerline strokes (Catmull-Rom curves with optional corner points) drawn with one shared pen: monoline, or broad nib with an angle. At build time the strokes are expanded to outlines (round stroke or nib sweep), overlaps are removed, and the result is converted to TrueType quadratics. One pen for the whole script keeps the hand consistent.
- **Keymap = the font's cmap.** Each letter maps to key sequences (default: its romanization; `d` also types Dh for *Naedori*). Single keys go into the cmap on Latin codepoints, and multi-key sequences (`kh`) become GSUB ligatures. GSUB then forms abugida clusters: consonant + god-vowel → ligature, consonant + `e` → bare consonant, a consonant with no vowel → no-vowel mark, other vowels → standalone. The lookups are registered under ccmp, rlig, liga, and calt so all major shapers apply them. Verified with HarfBuzz.
  - *Rejected:* Private Use Area codepoints plus an OS keyboard layout. That's more "correct" for a real script, but it needs a per-OS layout install, and the text can't be searched or copied as romanization. With the Latin mapping, the wiki can render any lexicon form in the script just by switching fonts.
  - *Rejected:* GPOS mark attachment. Precomposed ligatures (16 × 6) are simpler, and every glyph is drawn in one shared frame anyway.
- **Preview = font.** `script.js` mirrors the GSUB logic and the nib geometry, so the live preview matches the built TTF.
- The lexicon needs no script field: a word's native spelling is derived from its romanized `form`.
