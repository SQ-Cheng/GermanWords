// Shared presentation only. Learning state and platform gestures stay in each UI.
const RelatedWords = (() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'relatedWordsDialog';
  dialog.setAttribute('aria-labelledby', 'relatedWordsTitle');
  dialog.innerHTML = '<header class="related-heading"><div><p>词形与关联</p><h2 id="relatedWordsTitle" tabindex="-1"></h2></div>' +
    '<button type="button" id="closeRelations" aria-label="关闭词形与关联">×</button></header>' +
    '<div id="relatedWordsContent"></div>';
  document.body.appendChild(dialog);
  const credit = document.createElement('details');
  credit.id = 'dictionaryCredit';
  credit.className = 'dictionary-credit';
  credit.innerHTML = '<summary id="dictionaryCreditSummary">来源与许可</summary><p></p>';
  credit.querySelector('p').textContent = 'Wiktionary 贡献者 · Kaikki / Wiktextract\n' +
    '原始词典：https://de.wiktionary.org/\n' +
    '结构化数据：' + WordRelationsData.source.url + '\n' +
    '许可：CC BY-SA 4.0（署名—相同方式共享） ' + WordRelationsData.source.licenseUrl;
  const pictures = document.createElement('details');
  pictures.innerHTML = '<summary>图片来自互联网</summary><div></div>';
  pictures.ontoggle = () => {
    if (pictures.open && !pictures.lastChild.textContent) pictures.lastChild.textContent = WordPictures.credits();
  };
  credit.appendChild(pictures);
  document.querySelector('.sidebar').appendChild(credit);
  const trigger = document.getElementById('openRelations');
  const preview = document.createElement('div');
  preview.id = 'relatedPreview';
  document.getElementById('exampleArea').after(preview);
  const content = document.getElementById('relatedWordsContent');
  const formLabels = {
    plural:'复数（主格）',
    weak:'阳性弱变化（单数二、三、四格）',
    thirdPerson:'现在时（er/sie/es）',
    pastParticiple:'第二分词',
    comparative:'比较级',
    superlative:'最高级',
    past:'过去时（ich）',
    auxiliary:'完成时助动词',
    governedCase:'支配格',
  };
  const summaryLabels = {...formLabels, plural:'复数', thirdPerson:'第三人称单数（现在时）'};
  const parts = {noun:'名词', verb:'动词', adj:'形容词', adv:'副词', pron:'代词', prep:'介词', conj:'连词', name:'专名',
    intj:'感叹词', prefix:'前缀', suffix:'后缀', abbrev:'缩写', num:'数词', particle:'小品词', phrase:'短语', postp:'后置词', det:'限定词'};
  function partNames(value) {
    return (value.pos || []).map(pos => parts[pos] || pos).join(' / ');
  }
  let current = null;
  let courseId;
  let beforeOpen = () => {};
  let readVocabulary = async () => new Map();
  function close() { if (dialog.open) dialog.close(); }
  function text(tag, value, parent) {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.appendChild(node);
    return node;
  }
  function list(title, values, parent, rows) {
    if (!values.length) return;
    text('h4', title, parent);
    const items = text('ul', '', parent);
    for (const value of values) {
      const item = text('li', '', items);
      text('strong', value.word, item);
      const note = [formLabels[value.kind], partNames(value),
        value.sense && '义项 ' + value.sense, value.note].filter(Boolean).join(' · ');
      if (note) text('span', note, item);
      rows.push({item, value});
    }
  }
  function showPreview(word) {
    preview.replaceChildren();
    const plural = document.getElementById('cardPlural');
    plural.hidden = false;
    if (!word) return;
    const entries = WordRelations.lookup(word, WordRelationsData, courseId);
    const grammar = WordRelations.grammar(word, entries);
    if (grammar.length) {
      for (const [kind, value] of grammar) {
        if (kind === 'plural') plural.hidden = true;
        text('small', summaryLabels[kind], text('span', value, preview));
      }
      return;
    }
    if (!entries.some(entry => entry.derived.length || entry.related.length)) return;
    const reader = readVocabulary;
    reader().then(index => {
      if (current !== word || reader !== readVocabulary) return;
      preview.replaceChildren();
      for (const item of WordRelations.preview(word, entries, index)) {
        const chip = text('span', item.word, preview);
        text('small', [item.relation, partNames(item)].filter(Boolean).join(' · '), chip);
        if (item.known) chip.className = 'known-word';
      }
    });
  }
  function open() {
    if (!current || document.querySelector('dialog[open], .sidebar.open') || document.body.classList.contains('library-open')) return false;
    beforeOpen();
    const word = Vocabulary.wordKey(current.german);
    document.getElementById('relatedWordsTitle').textContent = word;
    content.replaceChildren();
    const entries = WordRelations.lookup(current, WordRelationsData, courseId);
    const rows = [];
    const grammar = WordRelations.grammar(current, entries);
    if (!entries.length && !grammar.length) text('p', '暂无可用的关联词。', content);
    for (const [kind, value] of grammar) {
      const line = text('p', '', content);
      text('span', summaryLabels[kind], line);
      text('strong', value, line);
    }
    const more = entries.length ? text('details', '', content) : null;
    if (more) text('summary', '更多词形与关联词', more);
    for (const entry of entries) {
      const section = text('section', '', more);
      text('h3', [parts[entry.pos] || entry.pos, ...entry.genders].join(' · '), section);
      list('词形', entry.forms, section, rows);
      list('派生与构词', entry.derived, section, rows);
      list('相关词', entry.related, section, rows);
      if (entry.senses.length) {
        const senses = text('details', '', section);
        text('summary', '词典义项', senses);
        for (const sense of entry.senses) text('p', [sense.id && '[' + sense.id + ']', sense.text, sense.note].filter(Boolean).join(' '), senses);
      }
    }
    dialog.showModal();
    document.getElementById('relatedWordsTitle').focus({preventScroll:true});
    const reader = readVocabulary;
    reader().then(index => {
      if (reader !== readVocabulary || !dialog.open) return;
      for (const {item, value} of rows) {
        const known = WordRelations.isKnown(value, index);
        item.classList.toggle('known-word', known);
      }
    });
    return true;
  }
  trigger.onclick = event => { event.stopPropagation(); open(); };
  document.getElementById('closeRelations').onclick = close;
  dialog.addEventListener('close', () => {
    if (!trigger.hidden && document.activeElement === trigger) document.getElementById('cardView').focus({preventScroll:true});
  });
  document.addEventListener('keydown', event => {
    if (String(event.key).toLowerCase() !== 'r' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) return;
    if (event.target.closest('input, select, textarea') || event.target.isContentEditable) return;
    if (dialog.open) { event.preventDefault(); close(); }
    else if (open()) event.preventDefault();
  });
  return {
    setWord(word, onOpen) {
      if (onOpen) beforeOpen = onOpen;
      if (word === current) return;
      close();
      current = word;
      showPreview(word);
      trigger.hidden = !word;
    },
    setVocabulary(reader, course) {
      courseId = course;
      readVocabulary = reader;
      close();
      current = null;
      trigger.hidden = true;
      showPreview(null);
    },
    open,
    back() { if (!dialog.open) return false; close(); return true; }
  };
})();
