import fs from 'node:fs';
import {inflateRawSync} from 'node:zlib';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = name => fs.readFileSync(new URL('../shared/' + name, import.meta.url), 'utf8');
const context = vm.createContext({});
const vocabulary = vm.runInContext(read('vocabulary.js') + '\nVocabulary;', context);
const relations = vm.runInContext(read('relations.js') + '\nWordRelations;', context);
const data = vm.runInContext(read('relations-data.js') + '\nWordRelationsData;', context);
const lookup = (german, type, gender) => relations.lookup({german, type, gender}, data);
assert.equal(vocabulary.wordKey('  fahren*  '), 'fahren');
assert.equal(vocabulary.wordKey('Mu\u0308nder'), 'Münder');
assert.notEqual(vocabulary.wordKey('Arm'), vocabulary.wordKey('arm'));
assert.notEqual(vocabulary.wordKey('Mutter'), vocabulary.wordKey('Mütter'));
assert.notEqual(vocabulary.wordKey('Maße'), vocabulary.wordKey('Masse'));
for (const name of ['unknown word', 'toString', '__proto__', '<img src=x onerror=alert(1)>']) assert.equal(lookup(name).length, 0);
assert.equal(relations.lookup(null, data).length, 0);
assert.equal(lookup('lernen', '名词').length, 0);
const lernen = lookup('lernen', '动词')[0];
for (const word of ['lernt', 'lernte', 'gelernt', 'haben']) assert.ok(lernen.forms.some(form => form.word === word), word);
assert.ok(lernen.derived.some(item => item.word === 'Lernen'));
assert.ok(lernen.derived.find(item => item.word === 'Lernen').pos.includes('noun'));
assert.ok(lernen.derived.find(item => item.word === 'lernbar').pos.includes('adj'));
assert.ok(lookup('fahren*', '动词')[0].derived.some(item => item.word === 'Fahrt'));
assert.ok(lookup('Mund', '名词', 'der').every(entry => entry.genders.includes('der')));
assert.ok(lookup('Mund', '名词', 'die').every(entry => entry.genders.includes('die')));
assert.ok(lookup('Freund', '名词', 'der')[0].forms.some(form => form.word === 'Freunde'));
assert.ok(lookup('Anzug', '名词', 'der')[0].forms.some(form => form.word === 'Anzüge'));
const imported = {german:'fahren', type:'动词', thirdPerson:'er fährt', sourceBook:'不规则动词.xlsx'};
assert.deepEqual(Object.fromEntries(relations.grammar(imported, relations.lookup(imported, data))),
  {'thirdPerson':'er fährt', pastParticiple:'gefahren'});
assert.equal(relations.lookup({...imported, course:'german1'}, data).length, 0);
const partial = {german:'bringen', type:'动词', pastParticiple:'gebracht (h)'};
assert.deepEqual(Object.fromEntries(relations.grammar(partial, relations.lookup(partial, data))),
  {thirdPerson:'bringt', pastParticiple:'gebracht (h)'});
const adjective = {german:'gut',type:'形容词/副词'};
assert.equal(relations.lookup(adjective,data,'german1')[0].forms.length,0);
assert.deepEqual(Array.from(relations.lookup(adjective,data,'german2')[0].forms, form => form.word), ['besser','am besten']);
const summary = (german, type, gender) => Object.fromEntries(relations.grammar({german, type}, lookup(german, type, gender)));
function card(fields) {
  const word = {...fields, course:'german1'};
  return Object.fromEntries(relations.grammar(word, relations.lookup(word, data)));
}
assert.equal(card({german:'Tag', type:'名词', gender:'der', plural:'-e'}).plural, 'Tage');
assert.equal(card({german:'Eis', type:'名词', chinese:'冰激凌', plural:'-e'}).plural, '通常用单数');
for (const german of ['Milch', 'Chemie', 'Unterricht']) {
  assert.equal(card({german, type:'名词', plural:'—'}).plural, undefined);
}
assert.deepEqual(card({german:'übersetzen', type:'动词', chinese:'翻译，笔译'}),
  {'thirdPerson':'übersetzt', pastParticiple:'übersetzt'});
assert.equal(card({german:'hängen', type:'动词', example:'Die Wanduhr hängt gegenüber dem Bild'}).pastParticiple, 'gehangen');
assert.equal(card({german:'um/ziehen',type:'动词'}).pastParticiple, 'umgezogen');
assert.equal(summary('hängen', '动词').pastParticiple, undefined);
assert.equal(lookup('übersetzen', '动词').length, 2);
assert.deepEqual(summary('Mensch', '名词', 'der'), {plural:'Menschen', 'weak':'Menschen'});
assert.deepEqual(summary('Vorname', '名词', 'der'), {plural:'Vornamen'});
assert.deepEqual(summary('Herr', '名词', 'der'), {plural:'Herren', 'weak':'Herrn'});
for (const [word, present, participle] of [
  ['fahren*','fährt','gefahren'], ['regnen','regnet','geregnet'],
  ['sich vor/bereiten auf+A.','bereitet vor','vorbereitet'], ['sehen*','sieht','gesehen']
]) assert.deepEqual(summary(word, '动词'), {'thirdPerson':present, pastParticiple:participle});
assert.deepEqual(summary('zu', '副词'), {});
assert.deepEqual(summary('zu', '副词/介词/小品词'), {governedCase:'第三格'});
assert.deepEqual(summary('in', '介词'), {governedCase:'第三格 / 第四格'});
assert.deepEqual(summary('für', '介词'), {governedCase:'第四格'});
assert.deepEqual(summary('als', '连词/介词'), {governedCase:'与所指成分同格'});
assert.equal(relations.grammar({german:'Versichertenkarte',type:'名词',plural:'-n'}, [])[0][1], 'Versichertenkarten');
assert.equal(relations.grammar({german:'Obst',type:'名词',plural:'—'}, []).length, 0);
const fixture = {entries:{arm:[{pos:'adj',genders:[]},{pos:'verb',genders:[]}],
  gerade:[{pos:'adv',genders:[]},{pos:'verb',genders:[]}]}};
assert.equal(relations.lookup({german:'arm',type:'形容词'},fixture).length,1);
assert.equal(relations.lookup({german:'Arm',type:'名词'},fixture).length,0);
assert.equal(relations.lookup({german:'gerade',type:'Adverb'},fixture).length,1);
assert.match(data.source.sha256, /^[0-9a-f]{64}$/);
assert.equal(data.source.license, 'CC BY-SA 4.0');
const before = JSON.stringify(data);
for (const [word, entries] of Object.entries(data.entries)) {
  assert.equal(vocabulary.wordKey(word), word);
  for (const entry of entries) {
    assert.ok(entry.forms.length || entry.derived.length || entry.related.length);
    assert.ok(entry.derived.length <= 12 && entry.related.length <= 12);
    for (const form of entry.forms) {
      assert.ok(form.word && form.kind && !['-', '—', '?'].includes(form.word));
      if (form.kind === 'auxiliary') assert.ok(['haben', 'sein'].includes(form.word));
    }
  }
  relations.lookup({german:word},data);
}
assert.equal(JSON.stringify(data), before, 'queries must not mutate the shared dictionary');
// Exercise the production loader, including mixed-book identities and course metadata.
context.WordParser = vm.runInNewContext(read('parser.js') + '\nWordParser;', {TextDecoder, Uint8Array, DataView});
const files = {};
for (const course of ['german1','german2']) {
  const dir = new URL('../shared/words/' + course + '/', import.meta.url);
  for (const name of fs.readdirSync(dir).filter(name => name.endsWith('.xlsx'))) {
    files[name] = {name, course, root:'words/' + course, arrayBuffer:() => fs.readFileSync(new URL(name, dir))};
  }
}
const {words} = await vocabulary.readBooks(files, Object.keys(files), inflateRawSync);
assert.equal(words.length, 961);
for (const mode of ['test-de','test-zh']) {
  assert.equal(vocabulary.studyWords(words, '', false, mode).length, words.length);
}
const expected = new Map([
  ['Tag','Tage'], ['Eis','通常用单数'], ['hängen','gehangen'], ['übersetzen','übersetzt'],
  ['um/ziehen','umgezogen'], ['sich bewegen','bewegt'], ['sich unterhalten','unterhalten'],
  ['wiederholen','wiederholt'], ['heißen','geheißen']
]);
for (const word of words) {
  const name = vocabulary.wordKey(word.german);
  const entries = relations.lookup(word, data, word.course);
  const forms = Object.fromEntries(relations.grammar(word, entries));
  if (word.sourceBook === '不规则动词.xlsx') {
    assert.equal(entries.length, 0);
    assert.deepEqual(forms, {thirdPerson:word.thirdPerson, pastParticiple:word.pastParticiple});
  } else if (expected.has(name)) {
    assert.equal(forms.plural || forms.pastParticiple, expected.get(name), name);
    expected.delete(name);
  }
  if (name === 'See') assert.equal(forms.plural, word.gender === 'der' ? 'Seen' : undefined);
}
assert.equal(expected.size, 0);
let reads=0;
context.WordParser = {
  read:async file=>{reads++;if(file.broken)throw Error('unreadable');return file.words;},
  parseSheets:words=>({words})
};
const readIndex=relations.vocabulary([
  {name:'german1.xlsx',words:[{german:'fahren*',type:'动词'},{german:'Fahrt',type:'名词'}]},
  {name:'german2.xlsx',words:[{german:'Erfahrung',type:'名词'}]},
  {name:'custom.xlsx',words:[{german:'Lernen',type:'名词'}]},
  {name:'broken.xlsx',broken:true}, {name:'audio.mp3'}
]);
const index=await readIndex();
assert.equal(await readIndex(),index,'index is reused until the library changes');
assert.equal(reads,4,'only workbooks are parsed, once per snapshot');
for(const word of ['Fahrt','Erfahrung','Lernen'])assert.equal(relations.isKnown({word,pos:['noun']},index),true);
assert.equal(relations.isKnown({word:'fahren',pos:['verb']},index),true);
assert.equal(relations.isKnown({word:'Lernen',pos:['verb']},index),false);
assert.equal(relations.isKnown({word:'lernen',pos:['noun']},index),false);
assert.equal(relations.isKnown({word:'Masse'},index),false);
const links = [{derived:[{word:'fahren'},{word:'neu'},{word:'Fahrt'}],related:[{word:'Fahrt'},{word:'Erfahrung'}]}];
assert.deepEqual(Array.from(relations.preview({german:'fahren*'},links,index),item=>item.word),['Fahrt','Erfahrung']);
const many = Array.from({length:100}, (_, book) => ({
  name:book + '.xlsx', words:Array.from({length:100}, (_, row) => ({german:book + '-' + row, type:'名词'}))
}));
assert.equal((await relations.vocabulary(many)()).size, 10000);
const beforeRefresh = reads;
const refreshed = await relations.vocabulary([...many.slice(1), {name:'0.xlsx', words:[{german:'neu'}]}])();
assert.equal(reads - beforeRefresh, 1, 'only a replaced workbook is read again');
assert.ok(!refreshed.has('0-1') && refreshed.has('neu'));
const replaced=await relations.vocabulary([{name:'new.xlsx',words:[{german:'neu'}]}])();
assert.equal(relations.isKnown({word:'Lernen',pos:['noun']},replaced),false,'removed imports cannot leave stale highlights');
console.log('PASS: sourced principal parts and irregular plurals, direct derivations, exact Unicode/case/POS/gender lookup, no guessed words, and immutable data.');
