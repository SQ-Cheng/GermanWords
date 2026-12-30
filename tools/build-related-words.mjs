// Extract a small, reproducible course subset from raw German Wiktextract JSONL.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import readline from 'node:readline';
import {createGunzip, inflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [input, date] = process.argv.slice(2);
if (!input || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
  throw new Error('Usage: node tools/build-related-words.mjs DUMP.jsonl[.gz] YYYY-MM-DD');
}
const parser = vm.runInNewContext(fs.readFileSync(path.join(root, 'shared/parser.js'), 'utf8') + '\nWordParser;', {TextDecoder, Uint8Array, DataView});
const relations = vm.runInNewContext(fs.readFileSync(path.join(root, 'shared/vocabulary.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(root, 'shared/relations.js'), 'utf8') + '\nWordRelations;');
const targets = new Set();
for (const course of ['german1', 'german2']) {
  const directory = path.join(root, 'shared/words', course);
  for (const name of fs.readdirSync(directory).filter(name => name.endsWith('.xlsx')).sort()) {
    const bytes = fs.readFileSync(path.join(directory, name));
    const sheets = await parser.read({arrayBuffer:async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)}, inflateRawSync);
    for (const word of parser.parseSheets(sheets).words) targets.add(relations.headword(word));
  }
}

function formKind(form, pos) {
  const tags = new Set(form.tags || []);
  if (['rare', 'archaic', 'obsolete', 'outdated', 'dated', 'nonstandard', 'processual-passive', 'statal-passive', 'subjunctive-i', 'subjunctive-ii'].some(tag => tags.has(tag))) return '';
  if (pos === 'noun') return tags.has('nominative') && tags.has('plural') ? 'plural' : '';
  if (pos === 'adj') {
    if (tags.has('comparative') && !['masculine','feminine','neuter','singular','plural'].some(tag => tags.has(tag))) return 'comparative';
    if (tags.has('superlative') && !['masculine','feminine','neuter','singular','plural'].some(tag => tags.has(tag))) return 'superlative';
  }
  if (pos !== 'verb') return '';
  if (form.source) return ''; // The main table already supplies concise principal parts.
  if (tags.has('auxiliary') && ['haben', 'sein'].includes(form.form)) return 'auxiliary';
  if (tags.has('participle-2') || (tags.has('participle') && tags.has('perfect'))) return 'pastParticiple';
  if (tags.has('present') && (form.pronouns || []).some(p => p === 'er' || p === 'es')) return 'thirdPerson';
  if (tags.has('past') && (form.pronouns || []).includes('ich')) return 'past';
  return '';
}
function forms(row) {
  const seen = new Set(), result = [];
  for (const form of row.forms || []) {
    const kind = formKind(form, row.pos);
    if (!kind || !form.form || ['-', '—', '?'].includes(form.form)) continue;
    const value = {word:form.form, kind};
    if (form.sense_index) value.sense = form.sense_index;
    if (form.raw_tags?.length) value.note = form.raw_tags.join(' · ');
    const id = JSON.stringify(value);
    if (!seen.has(id)) { seen.add(id); result.push(value); }
  }
  // Check all three oblique singular cases, excluding mixed nouns such as Vorname.
  if (row.pos === 'noun' && row.tags?.includes('masculine')) {
    const singular = (row.forms || []).filter(form => form.tags?.includes('singular'));
    for (const word of [row.word + 'n', row.word + 'en']) {
      if (['genitive', 'dative', 'accusative'].every(tag => singular.some(form => form.form === word && form.tags.includes(tag)))) {
        result.push({word, kind:'weak'});
        break;
      }
    }
  }
  return result;
}
function links(items) {
  const seen = new Set();
  return (items || []).filter(item => {
    const id = JSON.stringify([item.word, item.sense_index || '', item.note || '']);
    if (!item.word || seen.has(id) || (item.tags || []).some(tag => ['obsolete','archaic','outdated'].includes(tag))) return false;
    seen.add(id); return true;
  }).sort((a, b) => Number(targets.has(b.word)) - Number(targets.has(a.word)) || a.word.length - b.word.length || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0))
    .slice(0, 12).map(item => {
      const names = {noun:'noun', adjective:'adj', adverb:'adv', verb:'verb'};
      const result = {word:item.word, pos:(item.tags || []).map(tag => names[tag]).filter(Boolean)};
      if (item.sense_index) result.sense = item.sense_index;
      if (item.note) result.note = item.note;
      return result;
    });
}

const hash = createHash('sha256');
const stream = fs.createReadStream(input);
stream.on('data', bytes => hash.update(bytes));
const lines = readline.createInterface({input:input.endsWith('.gz') ? stream.pipe(createGunzip()) : stream, crlfDelay:Infinity});
const entries = Object.create(null);
let count = 0;
for await (const line of lines) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  if (row.lang_code !== 'de' || !targets.has(row.word) || !(row.senses || []).some(sense => !sense.form_of?.length && !sense.alt_of?.length)) continue;
  const senses = (row.senses || []).filter(sense => !sense.form_of?.length && !sense.alt_of?.length);
  if (senses.every(sense => (sense.tags || []).some(tag => ['obsolete','archaic','outdated'].includes(tag)))) continue;
  const entry = {
    pos:row.pos,
    genders:(row.tags || []).filter(tag => ['masculine','feminine','neuter'].includes(tag)).map(tag => ({masculine:'der',feminine:'die',neuter:'das'})[tag]),
    senses:senses.map(sense => ({id:sense.sense_index || '', text:(sense.glosses || []).join('; '),
      note:[...(sense.raw_tags || []), ...(sense.tags || [])].join(' · ')})).filter(sense => sense.text),
    forms:forms(row), derived:links(row.derived), related:links(row.related)
  };
  if (!entry.forms.length && !entry.derived.length && !entry.related.length) continue;
  (entries[row.word] ||= []).push(entry);
  count++;
}
// Resolve the displayed linked words' POS from their own entries, never from spelling.
const wanted = new Set(Object.values(entries).flatMap(groups => groups.flatMap(entry => [...entry.derived, ...entry.related].map(item => item.word))));
const parts = new Map();
const second = fs.createReadStream(input);
for await (const line of readline.createInterface({input:input.endsWith('.gz') ? second.pipe(createGunzip()) : second, crlfDelay:Infinity})) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  if (row.lang_code !== 'de' || !wanted.has(row.word) || !(row.senses || []).some(sense => !sense.form_of?.length && !sense.alt_of?.length)) continue;
  if (!parts.has(row.word)) parts.set(row.word, new Set());
  if (row.pos) parts.get(row.word).add(row.pos);
}
for (const groups of Object.values(entries)) for (const entry of groups) {
  for (const item of [...entry.derived, ...entry.related]) item.pos = [...new Set([...item.pos, ...(parts.get(item.word) || [])])].sort();
}
const data = {
  source:{name:'Wiktionary / Kaikki (dewiktionary)', url:'https://kaikki.org/dewiktionary/rawdata.html',
    dumpDate:date, sha256:hash.digest('hex'), license:'CC BY-SA 4.0',
    licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'},
  entries:Object.fromEntries(Object.keys(entries).sort().map(key => [key, entries[key]]))
};
const records = Object.entries(data.entries).map(([word, entries]) => '    ' + JSON.stringify(word) + ': ' + JSON.stringify(entries));
fs.writeFileSync(path.join(root, 'shared/relations-data.js'), '// Wiktionary contributors, CC BY-SA 4.0. Generated by tools/build-related-words.mjs; see DICTIONARY.md.\n' +
  'const WordRelationsData = {\n  source: ' + JSON.stringify(data.source) + ',\n  entries: {\n' + records.join(',\n') + '\n  }\n};\n');
console.log(`Extracted ${count} lexical entries for ${Object.keys(entries).length}/${targets.size} course headwords; no runtime network requests.`);
