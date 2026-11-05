// Exact lexical lookup; search folding must not merge Arm/arm or umlaut forms.
const WordRelations = (() => {
  function key(value) {
    return String(value || '').normalize('NFC').trim().replace(/\*+$/, '').trim();
  }
  function parts(type) {
    return [
      ['noun', /名词|substantiv|\bnoun\b/i], ['verb', /动词|\bverb\b/i],
      ['adj', /形容词|adjektiv|adjective/i], ['adv', /副词|adverb/i],
      ['pron', /代词|pronomen|pronoun/i], ['prep', /介词|präposition|preposition/i],
      ['conj', /连词|konjunktion|conjunction/i]
    ].filter(([, pattern]) => pattern.test(type || '')).map(([name]) => name);
  }
  function lookup(word, data) {
    if (!word) return [];
    const types = parts(word.type);
    const name = key(word.german);
    const entries = Object.prototype.hasOwnProperty.call(data.entries, name) ? data.entries[name] : [];
    return entries.filter(entry =>
      (!types.length || types.includes(entry.pos)) &&
      !(entry.pos === 'noun' && ['der', 'die', 'das'].includes(word.gender) &&
        entry.genders.length && !entry.genders.includes(word.gender)));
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
            const name = key(word.german);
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
  return {key, lookup, vocabulary, isKnown};
})();
