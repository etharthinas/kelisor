# Repo structure: output vs. meta

- **Date:** 2026-10-14
- **Decision:** Split the repo into output (`world/`, `site/`, `novel/`) and maintenance (`meta/`: wiki and logs).
- **Why:** The product is itself a wiki, so world content kept in the LLM-wiki would have duplicated it. `world/` is now the single source of truth for world content. The meta wiki holds only process: decisions, rationale, proposals, open questions.
- **Corollary:** Claude's proposals live in `meta/wiki/proposals/`, never in `world/`, so unaccepted ideas can't leak onto the site.
- **World sections (user-defined):** geography (with map), history (with timeline), language (script → grammar → lexicon, built in depth by the user), culture, society, characters.
