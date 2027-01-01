// Actual WebView renderer and real pointer events. Replace only the OS bridge.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch(process.env.GLASSDESK_CHROMIUM ?
    {executablePath:process.env.GLASSDESK_CHROMIUM} : {channel:'msedge'});
  try {
    for(const preview of [true,false]){
      const page=await browser.newPage({viewport:{width:1120,height:620}});
      const errors=[];
      page.on('pageerror',err=>{errors.push(err.message);console.error(err.stack)});
      page.setDefaultTimeout(5000);
      await page.addInitScript(preview=>{
        const config={dock:{items:[{builtin:'files',id:'f',name:'Files'}],enabled:true,size:54,magnify:1.4},bar:{quick:['search','tasks'],opacity:92,enabled:true,wifi:true,vol:true,bt:true,clock:true,lang:true,app:true,pw:true},system:{previewAutoUpdate:true},widgets:[],effects:{snow:false,snowAmount:37,snowSettle:true,snowman:true,rain:true},glass:{},pointerPack:'system'};
        if(location.pathname.endsWith('/bar.html'))config.bar={mode:'always',pw:true,quick:['tray']};
        if(location.pathname.endsWith('/desktop.html')) {
          config.effects={snow:true,snowAmount:5,snowman:false};
          config.widgets=[{id:'one',x:1420,y:900},{id:'two',x:1630,y:900},{id:'other',screen:1,x:0,y:0}]
            .map(w=>({...w,type:'clock',size:'small',opts:{bare:true}}));
        }
        window.calls=[];
        const handlers={};
        window.pushUpdate=state=>handlers.update(state);
        window.pushScreens=slots=>handlers.wallpaper({slots,screens:slots.length});
        window.cover=value=>handlers['desk:covered'](value);
        window.api={
          getState:async()=>({config,preview,previewNumber:'42',winPos:{x:0,y:0},wallpaper:{screens:2},version:'test',sizes:{small:[170,170]},types:{clock:{name:'Часы',sizes:['small']}},presets:{}}),
          addWidget:async(type,size,opts,screen)=>{
            calls.push(['add',type,size,screen]);
            config.widgets.push({id:'extra',type,size,screen,opts:{},x:50,y:60});
            handlers.config(config);
          },
          on:(key,handler)=>handlers[key]=handler,
          sysState:async()=>({vol:{v:42,mute:false}}),
          barOpen:()=>{},
          sysDo:action=>calls.push(['sys',action]),
          activity:async id=>{
            calls.push(['activity',id]);
            return [{id:'test',name:'Player',background:true}];
          },
          mixer:async change=>{
            calls.push(['mix',change]);
            const choices=[{name:'Динамики',id:'a'},{name:'Наушники',id:'b'}];
            return {output:choices,outputId:change.kind==='output'?change.id:'a',
              input:[{id:'m',name:'USB Mic'},{id:'n',name:'Webcam'}],inputId:change.kind==='input'?change.id:'m',
              mic:{name:'Микрофон',level:50,id:'m',mute:false},
              apps:[{id:'p',name:'Player',level:40,mute:false}]};
          },
          updateState:async()=>({status:'idle'}),
          updateCheck:async()=>{
            calls.push(['check']);
            return {status:'available',number:43,version:'Preview 43',size:42*1048576};
          },
          installPreview:number=>{
            calls.push(['install',number]);
            return new Promise(resolve=>{window.finishInstall=resolve});
          },
          restoreScreens:async()=>{calls.push(['restore']); handlers['screens:restored']();},
          setHitRects:rects=>{window.hitRects=rects},
          deskInteractive(){},
          setEditMode:v=>calls.push(['edit',v]),
          close:()=>calls.push(['close']),
          pointerSet:async(k,p,spot,size)=>calls.push(['cursor',k,p.length,p.some(x=>x>0),spot,size]),
          setConfig:async patch=>{
            if (patch.system) Object.assign(config.system,patch.system);
            else if(patch.bar)Object.assign(config.bar,patch.bar);
            else Object.assign(config,patch);
            calls.push(['set',patch]);
            handlers.config(config);
          },
          theme:async(...args)=>{
            calls.push(['theme',...args]);
            if(window.failTheme)throw 'Ошибка смены фона';
          },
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
      await click('[data-s="home"]');
      assert.equal(await page.locator('[data-act="updCheck"]').isEnabled(),true);
      if(preview) {
        const status = page.locator('[data-upd]');
        assert.match(await status.innerText(),/GlassDesk Preview 42/);
        await page.evaluate(()=>pushUpdate({status:'available',number:43,version:'Preview 43',size:42*1048576}));
        assert.match(await status.innerText(),/Доступна Preview 43/);
        assert.equal(await page.locator('[data-s="system"] .bdg').count(),1);
        assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='install')),false);
        await click('[data-s="system"]');
        const auto=page.locator('[data-k="system.previewAutoUpdate"]');
        assert.equal(await auto.isEnabled(),true);
        assert.equal(await auto.isChecked(),true);
        await auto.click();
        assert.deepEqual(await last(),['set',{system:{previewAutoUpdate:false}}]);
        assert.equal(await page.locator('[data-k="system.autostart"]').isEnabled(),false);
        await click('[data-act="updPreview"]');
        assert.deepEqual(await last(),['install',43]);
        assert.equal(await page.locator('[data-act="updPreview"]').count(),0);
        assert.match(await status.innerText(),/Скачиваю Preview 43/);
        await click('[data-s="home"]');
        assert.match(await status.innerText(),/42 МБ/);
        await page.evaluate(()=>finishInstall({status:'error',error:'Проверка SHA-256 не пройдена'}));
        assert.match(await status.innerText(),/SHA-256/);
        await click('[data-act="updCheck"]');
        assert.deepEqual(await last(),['check']);
        await click('[data-act="updPreview"]');
        await page.evaluate(()=>pushUpdate({status:'installing',version:'Preview 43'}));
        assert.match(await status.innerText(),/Устанавливаю Preview 43/);
        await page.evaluate(()=>finishInstall({status:'restarting'}));
        assert.match(await status.innerText(),/Перезапускаю/);
        assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='close')),false);
        await page.evaluate(()=>pushUpdate({status:'latest',checked:Date.now()}));
        assert.equal(await page.locator('[data-s="system"] .bdg').count(),0);
        assert.match(await status.innerText(),/последняя Preview/);
      } else {
        await click('[data-s="system"]');
        assert.ok(await page.locator('[data-k="system.autoUpdate"]').isEnabled());
        assert.equal(await page.locator('[data-k="system.previewAutoUpdate"]').count(),0);
        await page.evaluate(()=>pushUpdate({status:'available',version:'2.10.1'}));
        assert.equal(await page.locator('[data-act="updPreview"]').count(),0);
        assert.equal(await page.locator('[data-act="updDownload"]').count(),1);
        await page.evaluate(()=>pushUpdate({status:'idle'}));
        await click('[data-s="home"]');
      }
      await click('[data-s="system"]');
      await click('[data-act="restoreScreens"]');
      assert.deepEqual(await last(),['restore']);
      assert.match(await page.locator('#screenStatus').innerText(),/обновлены/);
      await click('[data-k="system.displayMode"] [data-v="focus"]');
      assert.deepEqual(await last(),['set',{system:{displayMode:'focus'}}]);
      await click('[data-k="system.displayMode"] [data-v="auto"]');
      await page.evaluate(()=>GD.cfg.widgets.push({type:'clock',id:'legacy',size:'small',x:10,y:15,opts:{}}));
      await click('[data-s="widgets"]');
      assert.ok(await page.locator('[data-del="legacy"]').isVisible());
      await click('[data-screenpicker] [data-v="1"]');
      assert.equal(await page.locator('[data-del="legacy"]').count(),0);
      await click('[data-add="clock"]');
      assert.deepEqual(await last(),['add','clock','small',1]);
      assert.ok(await page.locator('[data-del="extra"]').isVisible());
      await click('[data-screenpicker] [data-v="0"]');
      assert.equal(await page.locator('[data-del="extra"]').count(),0);
      assert.ok(await page.locator('[data-del="legacy"]').isVisible());
      await page.evaluate(()=>pushScreens([1,0]));
      await click('[data-screenpicker] button:first-child');
      assert.ok(await page.locator('[data-del="extra"]').isVisible());
      await page.evaluate(()=>pushScreens(Array.from({length:100},(_,i)=>i)));
      assert.equal(await page.locator('#widgetMonitor option').count(),100);
      await page.selectOption('#widgetMonitor','99');
      assert.equal(await page.locator('[data-del]').count(),0);
      await page.evaluate(()=>pushScreens([0,1]));
      assert.ok(await page.locator('[data-del="legacy"]').isVisible());
      await click('[data-s="home"]');
      assert.equal(await page.locator('.desk .mw').count(),1);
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
      assert.equal(pointers,20);
      const distance=await page.locator('#main').evaluate(el=>{
        const fire=(deltaY,ctrlKey=false)=>el.dispatchEvent(new WheelEvent('wheel',{deltaY,ctrlKey,cancelable:true,bubbles:true}));
        el.scrollTop=0;fire(10);const first=el.scrollTop;fire(10,true);fire(120);return [first,el.scrollTop];
      });
      assert.deepEqual(distance,[20,20]);
      await page.locator('#pointerSize').press('End');
      assert.equal(await page.locator('#pointerValue').textContent(),'80 px');
      await click('[data-pointer="ice"]');
      await page.locator('[data-pointer]').last().scrollIntoViewIfNeeded();
      assert.ok(await page.locator('#pointerApply').evaluate(n=>n.getBoundingClientRect().top>=40));
      assert.equal(await page.locator('#pointerApply').isEnabled(),true);
      await click('#pointerApply');
      await page.waitForFunction(()=>calls.some(c=>c[0]==='cursor'));
      assert.deepEqual(await last(),['cursor','ice',25600,true,[17,5],80]);
      await click('[data-s="topbar"]');
      await click('[data-k="bar.mode"] [data-v="always"]');
      assert.deepEqual(await last(),['set',{bar:{mode:'always'}}]);
      await click('[data-k="bar.style"] [data-v="ink"]');
      assert.deepEqual(await last(),['set',{bar:{style:'ink'}}]);
      assert.equal(await page.locator('.styleSet [aria-pressed=true]').getAttribute('data-v'),'ink');
      await page.setViewportSize({width:720,height:540});
      assert.ok(await page.locator('#main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.setViewportSize({width:1120,height:620});
      await click('[data-quick="tray"]');
      assert.deepEqual(await last(),['set',{bar:{quick:['search','tasks','tray']}}]);
      await click('[data-quick="lib"]');
      assert.deepEqual(await last(),['set',{bar:{quick:['search','tasks','tray','lib']}}]);
      await click('[data-quick="tray"][data-shift="-1"]');
      assert.deepEqual(await last(),['set',{bar:{quick:['search','tray','tasks','lib']}}]);
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.quick),'tray');
      await click('[data-s="themes"]');
      await click('[data-scene="koi"]');
      await click('[data-style="graphite"]');
      await page.locator('.scene img').evaluate(img=>img.decode());
      assert.equal(await page.locator('.sampleDock .graphite').count(),1);
      assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='theme')),false);
      await click('#themeApply');
      assert.deepEqual(await last(),['theme','koi','graphite','both',null]);
      await click('#themeUndo');
      assert.equal((await last())[3],'undo');
      await click('#themeWall');
      assert.deepEqual(await last(),['theme','bloom','night','wall',null]);
      await click('#themeOnly');
      assert.deepEqual(await last(),['theme','bloom','night','theme',null]);
      await click('[data-s="effects"]');
      assert.equal(await page.locator('#snz, [data-k^="effects.snow"]').count(),0);
      assert.equal(await page.locator('[data-k="effects.rain"]').count(),1);
      const old=await page.evaluate(()=>JSON.stringify([calls,GD.cfg]));
      await page.fill('#findQ','снежок');
      await page.locator('#findQ').press('Enter');
      await page.waitForSelector('#snz');
      assert.ok(await page.locator('[data-scene="winter"][aria-pressed=true]').isVisible());
      await click('[data-scene="cat"]');
      assert.equal(await page.locator('#snz').count(),0);
      await click('[data-scene="winter"]');
      assert.equal(await page.locator('.winterSettings').evaluate(n=>getComputedStyle(n).animationName),'winterIn');
      assert.equal(await page.locator('[data-wall]').count(),6);
      for(const wall of await page.locator('[data-wall]').all()){
        await wall.click();
        const key=await wall.getAttribute('data-wall');
        const image=page.locator('.sceneImage');
        assert.equal(await image.getAttribute('src'),'../assets/winter/'+key+'.jpg');
        assert.deepEqual(await image.evaluate(async img=>{
          await img.decode();return [img.naturalWidth,img.naturalHeight];
        }),[1920,1080]);
      }
      await click('#zoomWall');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('.wallZoom img').getAttribute('src'),'../assets/winter/boulevard.jpg');
      await page.keyboard.press('Escape');
      await click('[data-wall="lake"]');
      const amount=page.locator('#snowAmount');
      assert.equal(await amount.inputValue(),'37');
      await amount.press('End');
      assert.equal(await page.locator('.snowRange output').textContent(),'100%');
      await click('[data-winter="snowSettle"]');
      assert.ok(await page.locator('[data-winter="snowman"]').isDisabled());
      await click('[data-winter="snowSettle"]');
      await click('[data-winter="snowman"]');
      await click('[data-winter="snow"]');
      assert.ok(await amount.isDisabled());
      await click('[data-winter="snow"]');
      assert.equal(await page.evaluate(()=>JSON.stringify([calls,GD.cfg])),old);
      await page.setViewportSize({width:760,height:560});
      assert.ok(await page.locator('#main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await click('#themeWall');
      assert.deepEqual(await last(),['theme','winter-lake','crystal','wall',null]);
      assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='set' && c[1].dock?.mode)),false);
      const snow={snow:true,snowAmount:100,snowSettle:true,snowman:false};
      await click('#themeOnly');
      assert.deepEqual(await last(),['theme','winter-lake','crystal','theme',snow]);
      await click('#themeApply');
      assert.deepEqual(await last(),['theme','winter-lake','crystal','both',snow]);
      await page.evaluate(()=>window.failTheme=true);
      await click('#themeApply');
      assert.match(await page.locator('#atelier [role=status]').textContent(),/Ошибка/);
      assert.ok(await page.locator('#themeOnly').isEnabled());
      await page.evaluate(()=>window.failTheme=false);
      await click('#themeUndo');
      assert.equal((await last())[3],'undo');
      await click('[data-s="home"]');
      await click('#winterShortcut');
      assert.equal(await page.locator('#snowAmount').inputValue(),'37');
      await page.setViewportSize({width:1120,height:620});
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
      await page.setViewportSize({width:1120,height:520});
      await page.goto('https://glassdesk.test/renderer/bar.html');
      await click('#pw');
      await click('[data-pw="off"]');
      await click('#powerCancel');
      assert.equal(await page.locator('#powerConfirm').isVisible(),false);
      await click('#trayButton');
      await click('.taskGrid button');
      assert.deepEqual(await last(),['activity','test']);
      assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='sys')),false);
      await click('#vol');
      await page.waitForSelector('.device');
      await page.dispatchEvent('#sVol input','wheel',{deltaY:8,deltaMode:0,bubbles:true,cancelable:true});
      await page.waitForTimeout(180);
      assert.equal(await page.evaluate(()=>calls.some(c=>c[0]==='sys')),false);
      await click('.device:first-child button');
      await click('.device:first-child button:text-is("Наушники")');
      await page.waitForFunction(()=>document.querySelector('.device b')?.textContent==='Наушники');
      await click('.device:nth-child(2) button');
      await click('.device:nth-child(2) button:text-is("Webcam")');
      await page.waitForFunction(()=>document.querySelector('.device:nth-child(2) b')?.textContent==='Webcam');
      await click('.channel button[aria-label="Без звука · Микрофон"]');
      assert.deepEqual(await last(),['mix',{kind:'mic',id:'m',mute:true}]);
      await page.locator('input[aria-label="Player"]').press('ArrowRight');
      await page.waitForFunction(()=>calls.some(c=>c[0]==='mix'&&c[1].kind==='app'));
      assert.deepEqual(await last(),['mix',{kind:'app',id:'p',level:41}]);
      await page.setViewportSize({width:1920,height:1079});
      await page.goto('https://glassdesk.test/renderer/desktop.html');
      await page.waitForFunction(()=>window.hitRects?.length===2);
      const positions=()=>page.locator('#layer .card').evaluateAll(cards=>cards.map(c=>[c.offsetLeft,c.offsetTop]));
      const initial=await positions();
      assert.deepEqual(initial,[[1420,900],[1630,900]]);
      assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgba(0, 0, 0, 0)');
      await page.setViewportSize({width:1536,height:863});
      await page.waitForFunction(()=>[...document.querySelectorAll('#layer .card')].every(c=>c.offsetTop+c.offsetHeight<=863 && c.offsetLeft+c.offsetWidth<=1536));
      const [a,b]=await positions();
      assert.ok(Math.abs(a[0]-b[0])>=170 || Math.abs(a[1]-b[1])>=170);
      await page.evaluate(()=>cover(true));
      assert.equal(await page.evaluate(()=>document.querySelector('#fxFront').width),1);
      await page.evaluate(()=>cover(false));
      await page.setViewportSize({width:1920,height:1079});
      await page.waitForFunction(()=>document.querySelector('#layer .card').offsetTop===900 && document.querySelector('#fxFront').width===1920);
      assert.deepEqual(await positions(),initial);
      assert.deepEqual(errors,[]);
      console.log('Settings interactions passed, preview='+preview);
      await page.close();
    }
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
