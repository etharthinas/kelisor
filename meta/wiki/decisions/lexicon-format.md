# Lexicon format

- **Date:** 2026-10-14 (Claude's technical call)
- **Format:** one markdown file per entry in `world/language/lexicon/`, named after the romanized form (`kel.md`). Homographs get a numeric suffix (`kel-2.md`).
- **Why:** one file per entry diffs cleanly, gives each word its own wiki page (Fandom-style), and lets the site build the dictionary, search, and backlinks ("names containing this morpheme") from the frontmatter.

```yaml
---
form: kel                  # romanized spelling
ipa: /kel/                 # pronunciation, if known
type: root | affix | word | name
gloss: null                # meaning; null until the user decides
components: []             # for compounds/derived forms: list of entry filenames
attested_in: []            # world/ pages where it appears
status: canon | tentative
updated: YYYY-MM-DD
---
Free notes: etymology, usage, nuance.
```

- Affixes are named by position: `suffix-r.md`, `prefix-x.md`, with `form: -r`.
- An entry may exist with `gloss: null`. A seed name's form can be canon before its meaning is known.
- The script (native writing system) will get fields once it exists.
