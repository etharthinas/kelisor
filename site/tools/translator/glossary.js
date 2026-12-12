// Leipzig Glossing Rules standard abbreviations (+ a few common extras, marked).
// Used for gloss autocomplete and to explain tags on hover.
export const LEIPZIG = {
  1: 'first person', 2: 'second person', 3: 'third person',
  A: 'agent-like argument of a transitive verb', ABL: 'ablative (motion away from)', ABS: 'absolutive',
  ACC: 'accusative (direct object case)', ADJ: 'adjective', ADV: 'adverb(ial)', AGR: 'agreement', ALL: 'allative (motion toward)',
  ANTIP: 'antipassive', APPL: 'applicative', ART: 'article', AUX: 'auxiliary', BEN: 'benefactive (for the benefit of)',
  CAUS: 'causative (make someone do)', CLF: 'classifier', COM: 'comitative (together with)', COMP: 'complementizer (“that”)',
  COMPL: 'completive', COND: 'conditional (“if”)', COP: 'copula (“be”)', CVB: 'converb', DAT: 'dative (indirect object, “to”)',
  DECL: 'declarative', DEF: 'definite (“the”)', DEM: 'demonstrative (“this/that”)', DET: 'determiner', DIST: 'distal (“that, over there”)',
  DISTR: 'distributive', DU: 'dual (exactly two)', DUR: 'durative', ERG: 'ergative (subject of a transitive verb)',
  EXCL: 'exclusive (“we, not you”)', F: 'feminine', FOC: 'focus', FUT: 'future', GEN: 'genitive (possession, “of”)',
  IMP: 'imperative (command)', INCL: 'inclusive (“we, including you”)', IND: 'indicative', INDF: 'indefinite (“a”)',
  INF: 'infinitive', INS: 'instrumental (“with, by means of”)', INTR: 'intransitive', IPFV: 'imperfective (ongoing/habitual)',
  IRR: 'irrealis (not actual)', LOC: 'locative (“at, in”)', M: 'masculine', N: 'neuter', NEG: 'negation (“not”)',
  NMLZ: 'nominalizer (verb → noun)', NOM: 'nominative (subject case)', OBJ: 'object', OBL: 'oblique', P: 'patient-like argument',
  PASS: 'passive', PFV: 'perfective (completed whole)', PL: 'plural', POSS: 'possessive', PRED: 'predicative', PRF: 'perfect (“has done”)',
  PRS: 'present', PROG: 'progressive (“is doing”)', PROH: 'prohibitive (“don’t!”)', PROX: 'proximal (“this, here”)', PST: 'past',
  PTCP: 'participle', PURP: 'purposive (“in order to”)', Q: 'question marker', QUOT: 'quotative (reported speech)',
  RECP: 'reciprocal (“each other”)', REFL: 'reflexive (“oneself”)', REL: 'relative (“who/which”)', RES: 'resultative',
  S: 'single argument of an intransitive verb', SBJ: 'subject', SBJV: 'subjunctive', SG: 'singular', TOP: 'topic',
  TR: 'transitive', VOC: 'vocative (addressing someone, “O …!”)',
  // extras, not in the Leipzig list but common
  CONJ: 'conjunction (extra)', EVID: 'evidential (source of knowledge) (extra)', HAB: 'habitual (extra)', HON: 'honorific (extra)',
  OPT: 'optative (wish, “may it be”) (extra)', PRIV: 'privative (“without”) (extra)', SIM: 'similative (“like, as”) (extra)',
};

// "3SG" → "third person + singular"; "NPST" → "non- + past".
export function tagMeaning(tag) {
  if (LEIPZIG[tag]) return LEIPZIG[tag];
  const parts = [];
  let rest = tag;
  if (/^N[A-Z]/.test(rest) && !LEIPZIG[rest] && LEIPZIG[rest.slice(1)]) { parts.push('non-'); rest = rest.slice(1); }
  while (rest) {
    const k = Object.keys(LEIPZIG).filter((k) => rest.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (!k) return null;
    parts.push(LEIPZIG[k]);
    rest = rest.slice(k.length);
  }
  return parts.join(' + ');
}
