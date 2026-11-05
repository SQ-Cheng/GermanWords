// Exact lexical lookup; search folding must not merge Arm/arm or umlaut forms.
const WordRelations = (() => {
  function key(value) {
    return String(value || '').normalize('NFC').trim().replace(/\*+$/, '').trim();
  }
  function lookup(word, data) {
    if (!word) return [];
    const types = [
      ['noun', /名词|substantiv|\bnoun\b/i], ['verb', /动词|\bverb\b/i],
      ['adj', /形容词|adjektiv|adjective/i], ['adv', /副词|adverb/i],
      ['pron', /代词|pronomen|pronoun/i], ['prep', /介词|präposition|preposition/i],
      ['conj', /连词|konjunktion|conjunction/i]
    ].filter(([, pattern]) => pattern.test(word.type || '')).map(([type]) => type);
    const name = key(word.german);
    const entries = Object.prototype.hasOwnProperty.call(data.entries, name) ? data.entries[name] : [];
    return entries.filter(entry =>
      (!types.length || types.includes(entry.pos)) &&
      !(entry.pos === 'noun' && ['der', 'die', 'das'].includes(word.gender) &&
        entry.genders.length && !entry.genders.includes(word.gender)));
  }
  return {key, lookup};
})();
