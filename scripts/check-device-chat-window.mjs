// Run from the repository root: node scripts/check-device-chat-window.mjs
// Run the production hook and storage code in isolated Chromium IndexedDB; all HTTP and WS are intercepted.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const { chromium } = await import(process.env.REMOTE_PLAYWRIGHT_MODULE ?? '../desktop/node_modules/playwright/index.mjs');

const thread={id:'synthetic',name:'Synthetic',cwd:'/fixture',preview:'Synthetic',createdAt:1,updatedAt:2,status:{type:'idle'}};
const fixture=`
  import {createRoot} from 'react-dom/client';
  import {useRemote} from './src/client/useRemote';
  import {readDeviceChat} from './src/client/device-snapshots';
  const bootstrap={threads:{data:[${JSON.stringify(thread)}],nextCursor:null},models:{data:[]},projects:{data:[]}};
  function Fixture(){
    const controller=useRemote({authenticated:true,bootstrap});
    window.openLatest=()=>controller.openThread('synthetic',{force:true}).catch(()=>{});
    window.openOlder=()=>controller.revealHistory('older','older');
    window.saved=async()=>(await readDeviceChat('synthetic'))?.page.items.at(-1)?.item.id ?? null;
    return <output data-history={controller.viewingHistory} data-snapshot={controller.historySnapshot ?? 'verified'}>
      {controller.items.at(-1)?.id}</output>;
  }
  createRoot(document.querySelector('main')).render(<Fixture/>);`;
const js=(await build({stdin:{contents:fixture,loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',platform:'browser',
  define:{'process.env.NODE_ENV':'"production"','import.meta.env.DEV':'false'},write:false,logLevel:'silent'})).outputFiles[0].text;
let stage='first';
const entries=id=>[{turnId:id,item:{id,type:'userMessage',content:[{type:'text',text:id}]},startedAtMs:null,completedAtMs:null}];
const timings=id=>[{id,status:'completed',startedAt:1,completedAt:2,durationMs:1000}];
const browser=await chromium.launch({channel:process.env.REMOTE_BROWSER_CHANNEL ?? 'chrome',headless:true});
try{
  const context=await browser.newContext();
  await context.routeWebSocket('**/ws',()=>{});
  await context.route('**/*',async route=>{
    const pathname=new URL(route.request().url()).pathname, ok=body=>route.fulfill({json:body});
    switch(pathname){
      case '/fixture':return route.fulfill({contentType:'text/html',body:'<main></main>'});
      case '/api/thread/open':
        if(stage==='offline')return route.fulfill({status:400,json:{error:'synthetic unavailable'}});
        return ok({result:{thread},items:entries(stage),turns:timings(stage),nextCursor:'older',turnsCursor:null,
          activeTurnId:null,...(stage==='stale'?{snapshot:{stale:true,savedAt:1}}:{})});
      case '/api/thread/timings':return ok({turns:timings(stage),turnsCursor:null,activeTurnId:null});
      case '/api/thread/around':return ok({items:entries('older'),nextCursor:null,newerCursor:'latest'});
      case '/api/thread/outline':return ok({turns:[],nextCursor:null});
      case '/api/thread/dock/goal':return ok({goal:null});
      default:return ok({data:[],nextCursor:null});
    }
  });
  const page=await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
  const openPage=async()=>{await page.goto('https://snapshot.invalid/fixture');await page.addScriptTag({content:js});
    await page.waitForFunction(()=>typeof window.openLatest==='function');};
  const open=()=>page.evaluate(()=>window.openLatest());
  const shown=(id,provenance)=>page.waitForFunction(([id,provenance])=>{
    const view=document.querySelector('output');return view.textContent===id && view.dataset.snapshot===provenance;},[id,provenance]);
  const saved=async id=>{
    for(let attempt=0;attempt<60;attempt++){
      if(await page.evaluate(()=>window.saved())===id) return;
      await new Promise(r=>setTimeout(r,100));
    }
    throw Error('No verified fixture tail persisted: '+id);
  };
  const settleWrite=()=>page.evaluate(()=>new Promise(r=>setTimeout(r,950))); // production debounce is 700 ms
  await openPage(); await open(); await shown('first','verified'); await saved('first');
  assert(await page.evaluate(()=>window.openOlder())); await shown('older','verified');
  assert.equal(await page.locator('output').getAttribute('data-history'),'true');
  await settleWrite();assert.equal(await page.evaluate(()=>window.saved()),'first');
  stage='stale';await open();await shown('stale','failed');
  await settleWrite();assert.equal(await page.evaluate(()=>window.saved()),'first');
  stage='fresh';await open();await shown('fresh','verified');await saved('fresh');
  stage='offline';await openPage();await open();await shown('fresh','failed');assert.equal(await page.evaluate(()=>window.saved()),'fresh');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({indexedDB:true,latestSaved:true,olderWindowPreservedLatest:true,
    staleNativeWindowPreservedLatest:true,freshWindowReplacedLatest:true,failedReopenRestoredFresh:true}));
}finally{await browser.close();}
