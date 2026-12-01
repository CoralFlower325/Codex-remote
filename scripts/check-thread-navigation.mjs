// Run from the repository root: node --import tsx scripts/check-thread-navigation.mjs
// Local, synthetic and offline. No backend, Desktop connection or interaction with user data.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { LoadedOutlineProjection, loadedOutline, mergeOutlineTurns } from '../src/client/thread-navigation.ts';
const { chromium } = await import(process.env.REMOTE_PLAYWRIGHT_MODULE ?? '../desktop/node_modules/playwright/index.mjs');

const makeItems = n => Array.from({ length:n/2 }, (_,i)=>[
  { turnId:'t'+i,id:'q'+i,type:'userMessage',content:[{type:'text',text:'Question '+i}] },
  { turnId:'t'+i,id:'a'+i,type:'agentMessage',text:'Answer '+i,phase:'final_answer' }
]).flat();
const results = { node:process.version, outline:[], browser:{} };
for (const count of [100,1000,5000]) {
  const p = new LoadedOutlineProjection(), timings = {};
  let items = makeItems(count), state = mergeOutlineTurns([], p.update(items,timings));
  const samples = [];
  for (let j=0; j<45; j++) {
    items = items.slice();
    items[count-1] = {...items[count-1],text:'Answer '+j};
    const t = performance.now();
    const changes = p.update(items,timings); state = mergeOutlineTurns(state,changes);
    const elapsed = performance.now()-t;
    assert.equal(changes.length,1);
    if (j>=5) samples.push(elapsed);
  }
  assert.deepEqual(state,loadedOutline(items,timings));
  samples.sort((a,b)=>a-b);
  const quant = q=>Number(samples[Math.ceil(q*samples.length)-1].toFixed(3));
  results.outline.push({records:count,runs:samples.length,medianMs:quant(.5),p95Ms:quant(.95)});
}
const fixture = `
  import {useRef,useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {ThreadNavigation} from './src/client/components/ThreadNavigation';
  const turns = Array.from({length:1000}, (_,i)=>({id:'t'+i, startedAt:i,status:'completed',completedAt:i+1,durationMs:1000,
    messages:[{itemId:'q'+i,prompt:'Question '+i,reply:'Answer '+i}]}));
  function Fixture() {
    const streamRef=useRef(null),innerRef=useRef(null);
    const [selected,setSelected]=useState(0);
    return <article className="thread-screen">
      <section className="timeline-shell" style={{position:'relative',height:'75vh'}}>
        <div ref={streamRef} className="message-stream"><div ref={innerRef}>
          <div key={selected} data-turn-id={'t'+selected} data-user-key={JSON.stringify(['t'+selected,'q'+selected])}>Currently {selected}</div>
        </div></div>
        <ThreadNavigation turns={turns} streamRef={streamRef} innerRef={innerRef} busy={false} error={null}
          onNavigate={({turnId})=>setSelected(Number(turnId.slice(1)))}/>
      </section>
      <div className="composer-turn-slot" data-thread-navigation-slot />
    </article>
  }
  createRoot(document.getElementById('fixture')).render(<Fixture/>);`;
const js=(await build({stdin:{contents:fixture,loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',platform:'browser',
  define:{'process.env.NODE_ENV':'"production"'},write:false,logLevel:'silent'})).outputFiles[0].text;
const css=await readFile('src/client/reference-layout.css','utf8');
const browser=await chromium.launch({channel:process.env.REMOTE_BROWSER_CHANNEL ?? 'chrome',headless:true});
try {
  for (const touch of [false,true]) {
    const context = await browser.newContext(touch ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true} :
      {viewport:{width:1280,height:900}});
    try {
      const page=await context.newPage(), errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><main id="fixture"></main>');
      await page.addStyleTag({content:css}); await page.addScriptTag({content:js});
      const marks=page.locator('.thread-navigation-mark'), modal=page.locator('.thread-navigation-dialog'),
        dialogRows=modal.locator('.navigation-dialog-list > button'), opener=page.locator('.thread-navigation-mobile'),
        rail=page.locator('.thread-navigation-rail');
      const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const key=i=>JSON.stringify(['t'+i,'q'+i]);
      await page.waitForSelector('.thread-navigation-dialog',{state:'attached'});
      await settle(); assert.equal(await dialogRows.count(),0);
      if (!touch) {
        const mounted=await marks.count(); assert(mounted>1 && mounted<100);
        const focusKey=()=>page.evaluate(()=>document.activeElement.dataset.key);
        await marks.first().focus();
        await page.keyboard.press('End'); assert.equal(await focusKey(),key(999));
        await rail.evaluate(el=>{el.scrollTop=0;}); await settle(); assert.equal(await focusKey(),key(999));
        await page.keyboard.press('ArrowUp'); assert.equal(await focusKey(),key(998));
        await page.keyboard.press('Home'); assert.equal(await focusKey(),key(0));
        await page.keyboard.press('ArrowDown'); assert.equal(await focusKey(),key(1));
        await page.keyboard.press('End'); await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('.thread-navigation-mark[aria-current]')?.dataset.key==='["t999","q999"]');
        assert((await rail.ariaSnapshot()).includes('Question 999'));
        results.browser.desktop={turns:1000,mountedMarks:mounted,closedDialogRows:0,keyboardAndFocus:true};
      } else {
        assert.equal(await marks.count(),0);
        await opener.click(); await settle(); assert(await modal.evaluate(el=>el.open && document.activeElement===el));
        assert.equal(await dialogRows.count(),1000);
        await page.keyboard.press('Escape'); await settle();
        assert(await opener.evaluate(el=>document.activeElement===el)); assert.equal(await dialogRows.count(),0);
        await opener.click(); await dialogRows.last().click();
        await page.waitForFunction(()=>document.querySelector('[data-turn-id]')?.dataset.turnId==='t999');
        await opener.click(); await settle();
        const selected=modal.locator('[aria-current]');
        assert.match(await selected.innerText(),/Question 999/);
        assert(await selected.evaluate(el=>{const r=el.getBoundingClientRect(), list=el.parentElement.getBoundingClientRect();
          return r.top>=list.top-1 && r.bottom<=list.bottom+1;}));
        assert((await selected.ariaSnapshot()).includes('Question 999'));
        await modal.locator('.navigation-dialog-close').click(); await settle();
        assert(await opener.evaluate(el=>document.activeElement===el)); assert.equal(await dialogRows.count(),0);
        results.browser.touch={turns:1000,mountedMarks:0,closedDialogRows:0,openDialogRows:1000,selectedVisible:true,restoredFocus:true};
      }
      assert.deepEqual(errors,[]);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
console.log(JSON.stringify(results,null,2));
