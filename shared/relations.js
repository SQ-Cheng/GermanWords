// Exact lexical lookup; search folding must not merge Arm/arm or umlaut forms.
const WordRelations = (() => {
  // Course verbs mark separable prefixes, reflexives and complements.
  function headword(word) {
    const name = Vocabulary.wordKey(word.german);
    if (!parts(word.type).includes('verb')) return name;
    return name.replace(/^(?:sich|\(sich\)) /, '').replace(/ (?:[a-zäöü/]+\+[AD]\.|als\/zu)$/, '')
      .replace(/^Leid\/tun$/, 'leidtun').replace(/^([a-zäöüß]+)\/([a-zäöüß]+)$/, '$1$2');
  }
  function parts(type) {
    return [
      ['noun', /名词|substantiv|\bnoun\b/i], ['verb', /动词|\bverb\b/i],
      ['adj', /形容词|adjektiv|adjective/i], ['adv', /副词|adverb/i],
      ['pron', /代词|pronomen|pronoun/i], ['prep', /介词|präposition|preposition/i],
      ['conj', /连词|konjunktion|conjunction/i]
    ].filter(([, pattern]) => pattern.test(type || '')).map(([name]) => name);
  }
  // Course-specific senses affect the summary only, never the dictionary details.
  const courses = {
    german1: {
      hideDegrees:true,
      participles:new Map([['heißen','geheißen'], ['um/ziehen','umgezogen'],
        ['übersetzen','übersetzt'], ['hängen','gehangen']]),
      plurals:new Map([['Eis','通常用单数']])
    },
    german2: {
      participles:new Map([['wiederholen','wiederholt'], ['sich bewegen','bewegt'],
        ['sich unterhalten','unterhalten']])
    }
  };
  function lookup(word, data, courseId) {
    if (!word || (word.course === 'german1' && word.sourceBook === '不规则动词.xlsx')) return [];
    const types = parts(word.type);
    const name = headword(word);
    const entries = Object.prototype.hasOwnProperty.call(data.entries, name) ? data.entries[name] : [];
    const matches = entries.filter(entry =>
      (!types.length || types.includes(entry.pos)) &&
      !(entry.pos === 'noun' && ['der', 'die', 'das'].includes(word.gender) &&
        entry.genders.length && !entry.genders.includes(word.gender)));
    if (!courses[courseId]?.hideDegrees) return matches;
    return matches.map(entry => entry.pos === 'adj' ? {
      ...entry, forms:entry.forms.filter(form => form.kind !== 'comparative' && form.kind !== 'superlative')
    } : entry);
  }
  // Common prepositions, including those in imported books without a dictionary entry.
  function governedCase(name) {
    if (name === 'als') return '与所指成分同格';
    if ('an auf hinter in neben über unter vor zwischen'.split(' ').includes(name)) return '第三格 / 第四格';
    if ('aus bei mit nach seit von zu gegenüber außer'.split(' ').includes(name)) return '第三格';
    if ('bis durch für gegen ohne um wider'.split(' ').includes(name)) return '第四格';
    if ('innerhalb außerhalb aufgrund'.split(' ').includes(name)) return '第二格';
    if ('wegen trotz während statt anstatt'.split(' ').includes(name)) return '通常第二格，也可用第三格';
    return '';
  }
  function grammar(word, entries) {
    const result = [];
    const types = parts(word.type);
    const governed = (!word.type || types.includes('prep')) && governedCase(Vocabulary.wordKey(word.german));
    if (governed) result.push(['governedCase', governed]);
    const name = Vocabulary.wordKey(word.german);
    const course = courses[word.course];
    const preferred = course?.participles.get(name);
    const selected = preferred ? entries.filter(entry => entry.forms.some(form =>
      form.kind === 'pastParticiple' && form.word === preferred)) : entries;
    for (const kind of ['plural', 'weak', 'thirdPerson', 'pastParticiple', 'comparative', 'superlative']) {
      const supplied = kind === 'thirdPerson' || kind === 'pastParticiple' ? word[kind] : '';
      if (supplied) {
        result.push([kind, supplied]);
        continue;
      }
      const values = new Set();
      for (const entry of selected) {
        const form = entry.forms.find(form => form.kind === kind);
        if (form) values.add(form.word);
      }
      // A dash does not license a special plural. Keep other senses in the full dictionary.
      if (kind === 'plural') {
        if (word.plural === '—') continue;
        if (course?.plurals?.has(name)) {
          result.push([kind, course.plurals.get(name)]);
          continue;
        }
        if (values.size > 1 && word.plural?.startsWith('-')) {
          const expected = name + word.plural.slice(1);
          if (values.has(expected)) result.push([kind, expected]);
          continue;
        }
      }
      if (kind === 'plural' && !values.size && types.includes('noun')) {
        if (word.plural === '（复数）') values.add(Vocabulary.wordKey(word.german));
        if (/^-(n|en|e|er|s)$/.test(word.plural)) values.add(Vocabulary.wordKey(word.german) + word.plural.slice(1));
      }
      if (values.size === 1) result.push([kind, [...values][0]]);
    }
    return result;
  }
  // Retain only headwords and types, never entire parsed workbooks.
  const bookTerms = new WeakMap();
  // A lazy snapshot of both courses and the current imports; reset on library refresh.
  function vocabulary(files, inflateRaw) {
    let pending;
    return () => pending ||= (async () => {
      const index = new Map();
      for (const file of files.filter(file => /\.xlsx$/i.test(file.name))) {
        try {
          let terms = bookTerms.get(file);
          if (!terms) {
            const parsed = WordParser.parseSheets(await WordParser.read(file, inflateRaw));
            terms = parsed.words.map(word => [headword(word), parts(word.type)]);
            bookTerms.set(file, terms);
          }
          for (const [name, types] of terms) {
            if (!index.has(name)) index.set(name, new Set());
            for (const type of types) index.get(name).add(type);
          }
        } catch (_) { /* A bad imported book must not block the other books' highlights. */ }
      }
      return index;
    })();
  }
  function isKnown(word, index) {
    const types = index.get(Vocabulary.wordKey(word.word));
    return !!types && (!word.pos?.length || !types.size || word.pos.some(type => types.has(type)));
  }
  function preview(word, entries, index) {
    const links = entries.flatMap(entry => [
      ...entry.derived.map(item => ({...item, relation:'派生与构词'})),
      ...entry.related.map(item => ({...item, relation:'相关词'}))
    ]);
    const seen = new Set([headword(word)]);
    const result = [];
    for (const known of [true, false]) {
      for (const item of links) {
        if (seen.has(item.word) || isKnown(item, index) !== known) continue;
        seen.add(item.word);
        result.push({...item, known});
        if (result.length === 2) return result;
      }
    }
    return result;
  }
  return {headword, lookup, grammar, vocabulary, isKnown, preview};
})();
