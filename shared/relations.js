// Exact lexical lookup; search folding must not merge Arm/arm or umlaut forms.
const WordRelations = (() => {
  function key(value) {
    return String(value || '').normalize('NFC').trim().replace(/\*+$/, '').trim();
  }
  // Course verbs mark separable prefixes, reflexives and complements.
  function headword(word) {
    const name = key(word.german);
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
      ...entry, forms:entry.forms.filter(form => form.label !== '比较级' && form.label !== '最高级')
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
    const governed = (!word.type || types.includes('prep')) && governedCase(key(word.german));
    if (governed) result.push(['支配格', governed]);
    const name = key(word.german);
    const course = courses[word.course];
    const preferred = course?.participles.get(name);
    const selected = preferred ? entries.filter(entry => entry.forms.some(form =>
      form.label === '第二分词' && form.word === preferred)) : entries;
    for (const [source, label] of [
      ['复数（主格）', '复数'], ['阳性弱变化（单数二、三、四格）', '阳性弱变化（单数二、三、四格）'],
      ['现在时（er/sie/es）', '第三人称单数（现在时）'], ['第二分词', '第二分词'],
      ['比较级', '比较级'], ['最高级', '最高级']
    ]) {
      const supplied = source === '现在时（er/sie/es）' ? word.thirdPerson
        : source === '第二分词' ? word.pastParticiple : '';
      if (supplied) {
        result.push([label, supplied]);
        continue;
      }
      const values = new Set();
      for (const entry of selected) {
        const form = entry.forms.find(form => form.label === source);
        if (form) values.add(form.word);
      }
      // A dash does not license a special plural. Keep other senses in the full dictionary.
      if (source === '复数（主格）') {
        if (word.plural === '—') continue;
        if (course?.plurals?.has(name)) {
          result.push([label, course.plurals.get(name)]);
          continue;
        }
        if (values.size > 1 && word.plural?.startsWith('-')) {
          const expected = name + word.plural.slice(1);
          if (values.has(expected)) result.push([label, expected]);
          continue;
        }
      }
      if (source === '复数（主格）' && !values.size && types.includes('noun')) {
        if (word.plural === '（复数）') values.add(key(word.german));
        if (/^-(n|en|e|er|s)$/.test(word.plural)) values.add(key(word.german) + word.plural.slice(1));
      }
      if (values.size === 1) result.push([label, [...values][0]]);
    }
    return result;
  }
  // A lazy snapshot of both courses and the current imports; reset on library refresh.
  function vocabulary(files, inflateRaw) {
    let pending;
    return () => pending ||= (async () => {
      const index = new Map();
      for (const file of files.filter(file => /\.xlsx$/i.test(file.name))) {
        try {
          const parsed = WordParser.parseSheets(await WordParser.read(file, inflateRaw));
          for (const word of parsed.words) {
            const name = headword(word);
            if (!index.has(name)) index.set(name, new Set());
            for (const type of parts(word.type)) index.get(name).add(type);
          }
        } catch (_) { /* A bad imported book must not block the other books' highlights. */ }
      }
      return index;
    })();
  }
  function isKnown(word, index) {
    const types = index.get(key(word.word));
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
  return {key, headword, lookup, grammar, vocabulary, isKnown, preview};
})();
