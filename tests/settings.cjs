// Actual WebView renderer and real pointer events. Replace only the OS bridge.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({channel:'msedge'});
  try {
    for(const preview of [true,false]){
      const page=await browser.newPage({viewport:{width:1120,height:620}});
      const errors=[];
      page.on('pageerror',err=>{errors.push(err.message);console.error(err.stack)});
      page.setDefaultTimeout(5000);
      await page.addInitScript(preview=>{
        const config={dock:{items:[{builtin:'files',id:'f',name:'Files'}],enabled:true,size:54,magnify:1.4},bar:{quick:['search','tasks'],opacity:92},system:{},widgets:[],effects:{},glass:{},pointerPack:'system'};
        window.calls=[];
        const handlers={};
        window.api={
          getState:async()=>({config,preview,wallpaper:{},version:'test',sizes:{},types:{},presets:{}}),
          on:(key,handler)=>handlers[key]=handler,
          updateState:async()=>({status:'idle'}),
          setEditMode:v=>calls.push(['edit',v]),
          close:()=>calls.push(['close']),
          pointerSet:async(k,p)=>calls.push(['cursor',k,p.length,p.some(x=>x>0)]),
          setConfig:async patch=>{
            if(patch.bar)Object.assign(config.bar,patch.bar);
            else Object.assign(config,patch);
            calls.push(['set',patch]);
            handlers.config(config);
          },
          theme:async(scene,pack)=>calls.push(['theme',scene,pack]),
          wallCatalog:async (topic,page)=>{calls.push(['catalog',topic,page]);return {items:[{id:'abcdef',w:1920,h:1080}],last:45}}
        };
      },preview);
      // Same-origin local assets, like Tauri. file: pages taint canvas reads.
      await page.route('https://glassdesk.test/**',route=>{
        const file=path.resolve('dist','.'+new URL(route.request().url()).pathname);
        if(!file.startsWith(path.resolve('dist')+path.sep))return route.abort();
        return route.fulfill({path:file});
      });
      await page.route('https://th.wallhaven.cc/**',r=>r.abort());
      await page.goto('https://glassdesk.test/renderer/settings.html');
      const click=selector=>page.locator(selector).click();
      const last=()=>page.evaluate(()=>calls.at(-1));
      await click('#editBtn');
      assert.deepEqual(await last(),['edit',true]);
      await click('[data-s="pointer"]');
      const pointers=await page.locator('[data-pointer] img').evaluateAll(async images=>{
        const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
        for(const img of images){
          await img.decode();ctx.clearRect(0,0,32,32);ctx.drawImage(img,0,0,32,32);
          if(!ctx.getImageData(0,0,32,32).data.some(x=>x))throw Error(img.src);
        }
        return images.length;
      });
      assert.equal(pointers,35);
      await click('[data-pointer="fluenta"]');
      assert.equal(await page.locator('#pointerApply').isEnabled(),true);
      await click('#pointerApply');
      await page.waitForFunction(()=>calls.some(c=>c[0]==='cursor'));
      assert.deepEqual(await last(),['cursor','fluenta',4096,true]);
      await click('[data-s="topbar"]');
      await click('[data-quick="tray"]');
      assert.deepEqual(await last(),['set',{bar:{quick:['search','tasks','tray']}}]);
      await click('[data-quick="lib"]');
      assert.deepEqual(await last(),['set',{bar:{quick:['search','tasks','tray','lib']}}]);
      await click('[data-s="themes"]');
      await click('[data-scene="koi"]');
      await click('[data-style="graphite"]');
      await page.locator('.scene img').evaluate(img=>img.decode());
      assert.equal(await page.locator('.sampleDock .graphite').count(),1);
      assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='theme')),false);
      await click('#themeApply');
      assert.deepEqual(await last(),['theme','koi','graphite']);
      await click('#themeUndo');
      assert.equal((await last())[1],'undo');
      await click('#themeWall');
      assert.deepEqual(await last(),['theme','bloom','wall']);
      await click('[data-s="packs"]');
      assert.equal(await page.locator('[data-pack="graphite"] .graphite').count(),16);
      await click('[data-pack="graphite"]');
      assert.deepEqual(await last(),['set',{iconPack:'graphite'}]);
      await click('#toneOn');
      assert.deepEqual(await last(),['set',{iconTint:'#a2b9ec'}]);
      await click('[data-browse="0"]');
      assert.equal(await page.locator('[data-pick]').count(),128);
      await click('[data-pick="gallery:night:1"]');
      assert.deepEqual(await last(),['set',{customIcons:{f:'gallery:night:1'}}]);
      await click('[data-pack="crystal"]');
      assert.deepEqual(await last(),['set',{iconPack:'crystal'}]);
      await click('[data-s="wallpaper"]');
      await click('#wallTopics button:text-is("Лес в тумане")');
      assert.deepEqual(await last(),['catalog','mist',1]);
      await page.fill('#wallSearch input','dark ocean');
      await click('#wallSearch button');
      await page.fill('#wallPage','32');
      await click('#jumpWalls');
      assert.deepEqual(await last(),['catalog','dark ocean',32]);
      for(const id of ['dock','system','home'])await click('[data-s="'+id+'"]');
      await click('#bClose');
      assert.deepEqual(await last(),['close']);
      assert.deepEqual(errors,[]);
      console.log('Settings interactions passed, preview='+preview);
      await page.close();
    }
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
