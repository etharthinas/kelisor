---
title: Phonotactics observed in the existing words
status: proposed
updated: 2026-11-09
---
# Phonotactics: what the existing words show

Corpus: the 16 lexicon forms plus *Aegir*. Claude's draft words (*thu*, *sa*, *vel*) are excluded. These are **observations**; anything under "candidate rules" is a proposal.

## Observations
1. **Syllables are (C)V(C).** No consonant clusters inside a syllable, and none at the start of a word. The only cluster is *ss* in *Es.se.nir*, across a syllable boundary.
2. **Codas are only *r* and *s*:** *or*, *Aegir*, *Kelisor*, *Essenir*; *kelis*, *Nikelis*, *Es-*. Every other syllable is open.
3. **Words often start with a vowel:** *Akare*, *Osole*, *Ipime*, *Utune*, *Akeni*, *Aegi*, *Essenir*, *or*, *ae*.
4. **Words end in a vowel, *-r*, or *-s*.** Final *e* in the four gods; *i* in *gi*, *ni*, *Akeni*, *Aegi*, *Naedori*; *u* in *Kashovinu*. No word ends in *a* or *o* yet (small sample).
5. ***E* is the workhorse vowel:** it appears in 13 of the 16 forms, often unstressed or word-final. It fits its role as the godless, neutral vowel.
6. **The only vowel sequence is *a-e*** (*ae*, *Aegi*, *Naedori*), with IPA /aɛ/.
7. **Morpheme boundaries change nothing:** *kelis+or* → *Kelisor*, *ni+kelis*, *ae+gi*, *Aegi+r*. Only the syllables shift (*ke.li.sor*: the *s* moves to start the next syllable).
8. **The consonants used lean toward stops and sonorants.** All of K S P T and R L M N appear. Of the Strange row only *Sh* appears, and of the Sweet row *G*, *V*, *Dh* (not *Z*). Unused: *Kh*, *Ph*, *Th*, *Z*. Real languages also use fricatives less than stops and sonorants.
9. **God names follow a designed template:** god-vowel + Strong consonant + god-vowel + Silent consonant + *e*, all from the god's own column (*A-k-a-r-e*, *O-s-o-l-e*, *I-p-i-m-e*, *U-t-u-n-e*). This is a naming pattern, not a sound rule.
10. **Stress** (the user's data, 2026-11-09): a-KA-re, o-SO-le, KE-li-sor, ni-KE-lis, AE-gir. This fits **second-to-last-syllable (penultimate) stress, counted on the stem before suffixes**, with *-or* behaving like a stress-neutral suffix. It also implies that *ae* is one syllable (a diphthong). Earlier canon said AH-ka-reh; that was corrected.
11. **Vowel length** (decided by the user): now a rule, `world/language/grammar/vowel-length.md`. Stressed god-vowels (a o i u) in open syllables are long; E never lengthens; closed syllables stay short; *ae* is unaffected.

## Candidate rules (the user's to accept)
- **A. Stress:** filed as a tentative rule, `world/language/grammar/stress.md`.
- **B. Syllable template (C)V(C), with codas limited to *r* and *s*** (maybe also *l* and *n*, which aren't attested yet).
- **C. *E* as the linking vowel:** when a consonant-initial suffix meets a consonant the template doesn't allow, *e* is inserted (*or* + *-r* → *or-e-r*). This gives the "fusion from sound change" decided in [morphological type](../decisions/morphological-type.md).
- **D. Vowel meeting vowel at a boundary:** only *a-e* is attested. Either allow all vowel sequences, or resolve them (drop one vowel, insert a consonant, or merge into one sound). This is the other main source of fusion.


> **2026-11-10:** part of candidate D is decided. Across words, unstressed final *e* drops before a vowel (`world/language/grammar/elision.md`). Inside words, at suffix boundaries, is still open.
