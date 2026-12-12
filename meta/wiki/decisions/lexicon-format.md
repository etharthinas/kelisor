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
## Usage
## Etymology
## Forms
## Spelling
## Open questions
## Notes
```

- **Body sections** (added 2026-11-09): the body is split into `##` sections, always in this order: Usage, Etymology, Forms, Spelling, Open questions, Notes. Empty sections are left out. Text before the first heading counts as Notes. Other headings are kept and shown after the standard ones. The 17 existing entries were reorganized into sections with no change in content. The only lines dropped were the "Compounds: …" and "In *nikelis*" lists in *kelis*, *ni* and *or*, because the dictionary now builds those from `components`.
- **class** (added 2026-11-09, the user's call): word class, one of noun, proper noun, verb, adjective, adverb, pronoun, numeral, determiner, adposition, conjunction, particle, interjection. Left out until decided. Kept separate from `type` (root/word/name/affix), which describes structure.
- **gender** (added 2026-11-09): for nouns, one of fire, water, wind, earth, neutral. See [gender](gender.md). Left out until decided. The dictionary shows it as a coloured label and can filter by it, including a "no gender yet" filter.
- **status** is no longer shown or edited in the dictionary (the user's call). It stays in the files, unchanged, because the `world/` conventions use it. New entries get `tentative`.
- **renders** (added 2026-11-10): English words the entry translates in the Bible (`renders: [heavens, heaven]`), edited as "Translates". Used by the workbench's auto-draft. Set from the user's Gen 1:1: Akare (god), phime (heavens, heaven, sky), thune (earth, land), zan (created, create, made, make), va (beginning), i (and).
- **Links** in the body: `[[kelis]]` links an entry by form or file name. Older `[text](file.md)` links still work.
- **IPA:** the editor can fill IPA from the spelling using the Kashovinu sound values (R is left as `r`, and no stress is added, since both are undecided). It also has a symbol pad with plain-English hints, and shows a rough English respelling (/ˈa.ka.rɛ/ → AH-kah-reh).
- **gloss** is the list of senses joined with `;`. A `lit. …` part is the literal meaning. The workbench's dictionary editor reads and writes the gloss in this form.
- **Editing:** the translation workbench's Dictionary tab creates, edits, renames and deletes entries. Renaming the form renames the file and updates `components` in other entries. An entry that other entries use as a component can't be deleted.

- Affixes are named by position: `suffix-r.md`, `prefix-x.md`, with `form: -r`.
- An entry may exist with `gloss: null`. A seed name's form can be canon before its meaning is known.
- The script (native writing system) will get fields once it exists.
