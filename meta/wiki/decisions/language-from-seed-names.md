# Language grows from seed names

- **Date:** 2026-10-14
- **Decision:** The user already has a few names. These are the seeds the language is built from: phonology, morphemes, and meanings are worked out *from* them, not imposed on them.
- **Consistency mechanism:** Every word and morpheme goes into the dictionary at `world/language/lexicon/` (format: [lexicon-format](lexicon-format.md)). Any new name anywhere in `world/` is checked against the lexicon and the sound rules established so far, and conflicts are flagged.
- **Division of labor:** The user coins forms and meanings. Claude records them, decomposes and cross-checks, and points out inconsistencies or implications, such as "these two seeds imply X about the phonology". Claude does not invent words.
- *Rejected:* phonology-first naming (more systematic, but it would discard names the user is already attached to) and placeholder names to be retrofitted later (cheap now, costly later).
