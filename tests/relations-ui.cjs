const assert = require('node:assert/strict');

module.exports = async function checkRelatedWords(page) {
  const saved = await page.evaluate(() => ({index:currentIndex, mode:currentMode, revealed:isRevealed, view:currentView}));
  try {
    await page.evaluate(() => {
      currentMode = 'normal';
      switchView('card');
      navigateTo(displayWords.findIndex(word => WordRelations.lookup(word, WordRelationsData).some(entry => entry.forms.length)));
      pauseStudyAudio();
    });
    await page.locator('#wordPicture').evaluate(img=>img.decode());
    await page.evaluate(async () => {
      const image = document.getElementById('wordPicture');
      const [, words] = WordPicturesData.find(([file]) => file.endsWith('.svg'));
      WordPictures.show({german:words[0]});
      await image.decode();
      image.src = 'data:image/svg+xml,broken';
    });
    await page.locator('#showPicture').waitFor({state:'hidden',timeout:2000});
    assert.equal(await page.locator('.card-details.illustrated').count(),0);
    await page.evaluate(() => WordPictures.show({german:'sicher', type:'副词'}));
    assert.equal(await page.locator('#showPicture').isVisible(), true);
    await page.evaluate(() => WordPictures.show({german:'sicher', type:'形容词/副词等'}));
    assert.equal(await page.locator('#showPicture').isVisible(), false);
    await page.evaluate(()=>WordPictures.show(displayWords[currentIndex]));
    await page.locator('#wordPicture').evaluate(img=>img.decode());
    await page.evaluate(()=>document.getElementById('showPictures').click());
    assert.equal(await page.locator('#wordPicture').getAttribute('src'),null);
    await page.evaluate(()=>document.getElementById('showPictures').click());
    await page.locator('#wordPicture').evaluate(img=>img.decode());
    const before = await page.evaluate(() => ({index:currentIndex, marks:JSON.stringify(store.readAll())}));
    await page.locator('#cardView').focus();
    await page.keyboard.press('r');
    await page.locator('#relatedWordsDialog').waitFor({state:'visible'});
    assert.equal(await page.locator('#relatedWordsTitle').textContent(), await page.evaluate(() => Vocabulary.wordKey(displayWords[currentIndex].german)));
    assert.ok(await page.locator('#relatedWordsContent li').count());
    assert.equal(await page.evaluate(() => currentAudio === null && autoPlayTimer === null), true);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => currentIndex), before.index);
    await page.keyboard.press('r');
    await page.locator('#relatedWordsDialog').waitFor({state:'hidden'});
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => currentIndex), Math.min(before.index + 1, await page.evaluate(() => displayWords.length - 1)));
    await page.locator('#openRelations').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#relatedWordsDialog').isVisible(), false);
    await page.locator('#wordSearch').focus();
    await page.keyboard.press('r');
    assert.equal(await page.locator('#relatedWordsDialog').isVisible(), false, 'typing in search must not open the dictionary');
    await page.locator('#wordSearch').fill('');
    for (const mode of ['test-zh','test-de']) {
      await page.evaluate(mode => { currentMode=mode;isRevealed=false;renderCard(true); },mode);
      await page.locator('#cardView').focus();
      for (const revealed of [false,true]) {
        if (revealed) await page.keyboard.press('q');
        assert.equal(await page.evaluate(()=>isRevealed),revealed);
        assert.equal(await page.locator('#wordPicture').isVisible(),revealed);
        assert.equal(await page.locator('#reportWord').isVisible(),revealed);
        assert.equal(await page.locator('#openRelations').isVisible(),false);
        assert.equal(await page.locator('#relatedPreview').textContent(),'');
        await page.keyboard.press('r');
        assert.equal(await page.locator('#relatedWordsDialog').isVisible(),false);
      }
    }
    await page.evaluate(()=>{currentMode='normal';renderCard(true);});
    await page.locator('#openRelations').click();
    assert.equal(await page.locator('#relatedWordsDialog .dictionary-credit').count(),0);
    assert.equal(await page.locator('.dictionary-credit').evaluate(credit=>credit.parentElement.classList.contains('sidebar') && credit.parentElement.lastElementChild===credit),true);
    assert.ok((await page.locator('.dictionary-credit').textContent()).includes('CC BY-SA 4.0'));
    assert.equal(await page.locator('.dictionary-credit > summary').textContent(),'来源与许可');
    assert.equal(await page.locator('.dictionary-credit').evaluate(credit=>credit.open),false);
    await page.locator('#closeRelations').click();
    const libraryHidden=!(await page.locator('.sidebar').isVisible());
    if(libraryHidden)await page.locator('#openLibrary').click();
    await page.locator('#dictionaryCreditSummary').click();
    const credit = page.locator('#dictionaryCredit[open] p');
    assert.deepEqual((await credit.textContent()).split('\n').map(line=>line.split('：')[0]),
      ['Wiktionary 贡献者 · Kaikki / Wiktextract','原始词典','结构化数据','许可']);
    assert.equal(await page.locator('.sidebar').evaluate(sidebar=>sidebar.scrollWidth<=sidebar.clientWidth+1),true);
    await page.locator('#dictionaryCreditSummary').click();
    if(libraryHidden)await page.locator('#closeLibrary').click();
    await page.evaluate(()=>{
      RelatedWords.setWord({german:'fahren*',type:'动词'});
      RelatedWords.open();
    });
    const panel = page.locator('#relatedWordsContent');
    const preview = page.locator('#exampleArea + #relatedPreview');
    assert.deepEqual(await preview.locator('small').allTextContents(),['第三人称单数（现在时）','第二分词']);
    assert.deepEqual(await preview.locator('span').evaluateAll(items=>items.map(item=>item.firstChild.data)),['fährt','gefahren']);
    assert.deepEqual(await panel.locator(':scope > p strong').allTextContents(), ['fährt', 'gefahren']);
    assert.equal(await panel.locator('li:visible').count(), 0);
    await panel.locator(':scope > details > summary').click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('#relatedWordsContent li.known-word')).some(item=>item.querySelector('strong').textContent==='Fahrt'));
    assert.equal(await page.locator('#relatedWordsContent').getByText('词库已有').count(),0);
    const contrast=await page.locator('#relatedWordsContent li.known-word strong').first().evaluate(word=>({color:getComputedStyle(word).color,weight:getComputedStyle(word).fontWeight}));
    assert.ok(Number(contrast.weight)>=700);
    await page.locator('#closeRelations').click();
    assert.equal(await page.evaluate(() => JSON.stringify(store.readAll())), before.marks);
    for (const [german,type,labels] of [
      ['Herr','名词',['复数','阳性弱变化（单数二、三、四格）']],
      ['Freund','名词',['复数']], ['mit','介词',['支配格']]
    ]) {
      await page.evaluate(word=>RelatedWords.setWord(word),{german,type});
      assert.deepEqual(await preview.locator('small').allTextContents(),labels);
    }
    await page.evaluate(() => RelatedWords.setWord({german:'fahren',type:'动词',
      course:'german1',sourceBook:'不规则动词.xlsx',thirdPerson:'fährt',pastParticiple:'gefahren (s)'}));
    assert.deepEqual(await preview.locator('span').evaluateAll(items=>items.map(item=>item.firstChild.data)),['fährt','gefahren (s)']);
    await page.locator('#openRelations').click();
    assert.equal(await panel.locator('details').count(),0);
    await page.locator('#closeRelations').click();
    const viewport = page.viewportSize();
    for (const size of [{width:480,height:720},{width:1280,height:900}]) {
      await page.setViewportSize(size);
      await page.evaluate(() => { currentMode='normal';renderCard(true); });
      await page.locator('#openRelations').click();
      await page.locator('#relatedWordsDialog').evaluate(dialog => dialog.style.fontSize='30px');
      assert.equal(await page.locator('#relatedWordsDialog').evaluate(dialog => {
        const rect=dialog.getBoundingClientRect();
        return dialog.scrollWidth<=dialog.clientWidth+1 && rect.width<=innerWidth && rect.bottom<=innerHeight+1;
      }),true);
      await page.locator('#closeRelations').click();
    }
    if (viewport) await page.setViewportSize(viewport);
    await page.locator('#relatedWordsDialog').evaluate(dialog => dialog.style.fontSize='');
    await page.evaluate(() => {
      RelatedWords.setWord({german:'<img src=x onerror=alert(1)>',type:'名词'});
      RelatedWords.open();
    });
    assert.equal(await page.locator('#relatedWordsTitle img').count(),0);
    assert.ok((await page.locator('#relatedWordsContent').textContent()).includes('暂无'));
    await page.locator('#closeRelations').click();
    console.log('PASS: shared R/button interaction, modal navigation guards, silent opening, self-test privacy, source attribution, unknown words and large-font layout.');
  } finally {
    await page.evaluate(saved => {
      RelatedWords.back();currentMode=saved.mode;isRevealed=saved.revealed;currentIndex=saved.index;
      switchView(saved.view);pauseStudyAudio();
    },saved);
  }
};
