// Exercise the actual Android frontend in Chromium with a local native-bridge fixture.
// This checks UI touch handling; it is not an Android-device/WebView installation test.
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const {inflateRawSync} = require('node:zlib');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const web = path.join(root, 'apps/android/app/src/main/assets/web');
const shared = path.join(root, 'shared');
const manifest = fs.readdirSync(path.join(shared,'words'),{recursive:true})
  .filter(name => fs.statSync(path.join(shared,'words',name)).isFile())
  .map(name => ({name:path.basename(name),path:'words/'+name.replaceAll('\\','/'),url:'/assets/web/words/'+name.replaceAll('\\','/')}));
const inflated = {};
const parser = vm.runInNewContext(fs.readFileSync(path.join(shared,'parser.js'),'utf8')+'\nWordParser;', {TextDecoder,Uint8Array,DataView});
const server = http.createServer((request,response) => {
  const relative = decodeURIComponent(new URL(request.url,'http://localhost').pathname).replace(/^\/assets\/web\//,'');
  const target = [path.resolve(web,relative),path.resolve(shared,relative)].find(file =>
    (file.startsWith(web+path.sep) || file.startsWith(shared+path.sep)) && fs.existsSync(file) && fs.statSync(file).isFile());
  if (!target) { response.writeHead(404).end();return; }
  response.writeHead(200,{'Content-Type':({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.mp3':'audio/mpeg', '.svg':'image/svg+xml', '.webp':'image/webp'})[path.extname(target)] || 'application/octet-stream'});
  fs.createReadStream(target).pipe(response);
});

(async () => {
  for (const item of manifest.filter(item => item.name.endsWith('.xlsx'))) {
    const bytes = fs.readFileSync(path.join(shared,item.path));
    await parser.read({arrayBuffer:async () => bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)},data => {
      const output = inflateRawSync(data);
      inflated[Buffer.from(data).toString('base64')] = output.toString('base64');
      return output;
    });
  }
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({headless:true,channel:'msedge'});
  try {
    const context = await browser.newContext({viewport:{width:393,height:851},hasTouch:true,isMobile:true});
    await context.addInitScript(({manifest,inflated}) => {
      window.nativePlays = 0;
      window.Android = {getUpdateChannel:()=> 'stable',setUpdateChannel:()=>true,isSystemDark:()=>false,
        setDarkMode(){},setPlaybackRate(){},stopAudio(){},play(){nativePlays++;},
        manifest:()=>JSON.stringify(manifest),inflate:data=>inflated[data]};
    },{manifest,inflated});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route => route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort());
    await page.goto(`http://127.0.0.1:${server.address().port}/assets/web/index.html`);
    await page.waitForFunction(()=>typeof currentFileWords!=='undefined' && currentFileWords.length===65);
    await page.evaluate(()=>{autoPlayEnabled=false;pauseStudyAudio();});
    await page.locator('#wordPicture').evaluate(img=>img.decode());
    await page.screenshot({path:path.join(root,'artifacts/picture-mobile.png')});
    const photo = await page.locator('#wordPicture').boundingBox();
    const heading = await page.locator('#cardGerman').boundingBox();
    assert.ok(photo.height > 120 && photo.y + photo.height <= heading.y);
    await page.locator('#wordPicture').tap();
    assert.equal(await page.locator('#pictureViewer').isVisible(), true);
    assert.equal(await page.evaluate(()=>handleAndroidBack()), true);
    assert.equal(await page.locator('#pictureViewer').isVisible(), false);
    await page.locator('#openRelations').tap();
    await page.locator('#relatedWordsDialog').waitFor({state:'visible',timeout:2000});
    await page.locator('#closeRelations').tap();
    await page.locator('#relatedWordsDialog').waitFor({state:'hidden',timeout:2000});
    const cdp = await context.newCDPSession(page);
    async function swipe(dx,dy) {
      const box=await page.locator('.card-body').boundingBox();
      const x=box.x+box.width/2, y=box.y+box.height-40;
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let step=1;step<=8;step++) {
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*step/8,y:y+dy*step/8}]});
      }
      // End the horizontal swipe at rest. Chromium consumes a tap to stop a fling.
      if (dx) await page.waitForTimeout(160);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await page.evaluate(()=>{document.querySelector('.card-body').scrollTop=0;});
    await swipe(0,100);
    assert.equal(await page.locator('#relatedWordsDialog').isVisible(),false,'downward movement must not open related words');
    await page.evaluate(()=>{const body=document.querySelector('.card-body');body.scrollTop=body.scrollHeight;});
    const before=await page.evaluate(()=>({index:currentIndex,marks:JSON.stringify(store.readAll()),plays:nativePlays}));
    await swipe(0,-100);
    await page.locator('#relatedWordsDialog').waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>currentIndex),before.index);
    assert.equal(await page.evaluate(()=>nativePlays),before.plays);
    assert.equal(await page.evaluate(()=>handleAndroidBack()),true);
    assert.equal(await page.locator('#relatedWordsDialog').isVisible(),false);
    await swipe(-100,0);
    await page.locator('#openRelations').tap();
    await page.locator('#relatedWordsDialog').waitFor({state:'visible',timeout:2000});
    await page.locator('#closeRelations').click();
    assert.equal(await page.evaluate(()=>currentIndex),before.index+1,'horizontal navigation stays available');
    await page.evaluate(()=>{
      document.getElementById('cardExample').textContent='长例句 '.repeat(350);
      document.getElementById('exampleArea').style.display='';
      document.querySelector('.card-body').scrollTop=0;
    });
    await swipe(0,-100);
    assert.equal(await page.locator('#relatedWordsDialog').isVisible(),false,'scrolling long content must not open a panel');
    await page.evaluate(()=>{const body=document.querySelector('.card-body');body.scrollTop=body.scrollHeight;});
    await swipe(0,-100);
    await page.locator('#relatedWordsDialog').waitFor({state:'visible'});
    await page.locator('#closeRelations').click();
    for (const mode of ['test-zh','test-de']) {
      for (const revealed of [false,true]) {
        await page.evaluate(([mode,revealed])=>{
          currentMode=mode;isRevealed=revealed;renderCard(true);
          const body=document.querySelector('.card-body');body.scrollTop=body.scrollHeight;
        },[mode,revealed]);
        await swipe(0,-100);
        assert.equal(await page.locator('#relatedWordsDialog').isVisible(),false);
        assert.equal(await page.locator('#openRelations').isVisible(),false);
        assert.equal(await page.locator('#relatedPreview').textContent(),'');
      }
    }
    await page.evaluate(()=>{currentMode='normal';currentIndex=0;renderCard(true);});
    await page.locator('#exampleArea + #relatedPreview span small').first().waitFor({state:'visible',timeout:3000});
    await page.setViewportSize({width:320,height:740});
    await page.locator('#relatedPreview').evaluate(el=>el.style.fontSize='28px');
    assert.ok(await page.locator('.card-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.screenshot({path:path.join(root,'artifacts/related-preview.png')});
    await page.locator('#openRelations').click();
    for (const width of [320,393]) {
      await page.setViewportSize({width,height:740});
      for (const size of [16,32]) {
        await page.locator('#relatedWordsDialog').evaluate((dialog,size)=>dialog.style.fontSize=size+'px',size);
        assert.equal(await page.locator('#relatedWordsDialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+1 && dialog.getBoundingClientRect().bottom<=innerHeight+1),true);
      }
    }
    await page.screenshot({path:path.join(root,'artifacts/related-words-mobile.png')});
    await page.locator('#closeRelations').click();
    assert.equal(await page.evaluate(()=>JSON.stringify(store.readAll())),before.marks);
    assert.deepEqual(errors,[]);
    console.log('PASS: Android frontend in Chromium: upward-only/end-of-scroll gesture, horizontal navigation, self-test privacy, native Back, silent opening and narrow/large-font sheet. No phone-device claim.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
