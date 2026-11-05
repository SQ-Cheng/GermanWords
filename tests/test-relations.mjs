import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = name => fs.readFileSync(new URL('../shared/' + name, import.meta.url), 'utf8');
const context = vm.createContext({});
const relations = vm.runInContext(read('relations.js') + '\nWordRelations;', context);
const data = vm.runInContext(read('relations-data.js') + '\nWordRelationsData;', context);
const lookup = (german, type, gender) => relations.lookup({german, type, gender}, data);
assert.equal(relations.key('  fahren*  '), 'fahren');
assert.equal(relations.key('Mu\u0308nder'), 'Münder');
assert.notEqual(relations.key('Arm'), relations.key('arm'));
assert.notEqual(relations.key('Mutter'), relations.key('Mütter'));
assert.notEqual(relations.key('Maße'), relations.key('Masse'));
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
assert.deepEqual(Array.from(lookup('gut', '形容词/副词')[0].forms, form => form.word), ['besser','am besten']);
const fixture = {entries:{arm:[{pos:'adj',genders:[]},{pos:'verb',genders:[]}],
  gerade:[{pos:'adv',genders:[]},{pos:'verb',genders:[]}]}};
assert.equal(relations.lookup({german:'arm',type:'形容词'},fixture).length,1);
assert.equal(relations.lookup({german:'Arm',type:'名词'},fixture).length,0);
assert.equal(relations.lookup({german:'gerade',type:'Adverb'},fixture).length,1);
assert.match(data.source.sha256, /^[0-9a-f]{64}$/);
assert.equal(data.source.license, 'CC BY-SA 4.0');
const before = JSON.stringify(data);
for (const [word, entries] of Object.entries(data.entries)) {
  assert.equal(relations.key(word), word);
  for (const entry of entries) {
    assert.ok(entry.forms.length || entry.derived.length || entry.related.length);
    assert.ok(entry.derived.length <= 12 && entry.related.length <= 12);
    for (const form of entry.forms) {
      assert.ok(form.word && form.label && !['-', '—', '?'].includes(form.word));
      if (form.label === '完成时助动词') assert.ok(['haben', 'sein'].includes(form.word));
    }
  }
  relations.lookup({german:word},data);
}
assert.equal(JSON.stringify(data), before, 'queries must not mutate the shared dictionary');
console.log('PASS: sourced principal parts and irregular plurals, direct derivations, exact Unicode/case/POS/gender lookup, no guessed words, and immutable data.');
