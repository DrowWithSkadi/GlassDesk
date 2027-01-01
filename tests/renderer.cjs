const fs = require('node:fs');
const vm = require('node:vm');
const dir = 'dist/renderer/';
for (const filename of fs.readdirSync(dir)) {
  const text = fs.readFileSync(dir + filename, 'utf8');
  if (filename.endsWith('.js')) new vm.Script(text, {filename});
  if (filename.endsWith('.html')) {
    for (const [, body] of text.matchAll(/<script>([^]*?)<\/script>/g)) new vm.Script(body, {filename});
  }
}

const assert = require('node:assert/strict');
let tick, now = 100, requests = 0;
const draw = new Proxy({}, {get: (obj, key) => obj[key] || (() => ({addColorStop(){}}))});
const canvas = () => ({style:{}, getContext:()=>draw});
const sandbox = vm.createContext({
  document:{createElement:canvas}, window:{}, performance:{now:()=>now},
  innerWidth:800, innerHeight:600, addEventListener(){}, requestAnimationFrame:f=>{tick=f; requests++},
  location:{search:''}, URLSearchParams
});
const run = source => vm.runInContext(source,sandbox);
for (const name of ['effects','walls','common','icons','themes','settings']) {
  let src = fs.readFileSync(dir+name+'.js','utf8');
  if (name==='settings') src = src.slice(0,src.lastIndexOf('\n(async () => {'));
  run(src);
}
assert.equal(run('typeof Walls.bind'),'function');
run("GD.cfg = {dock:{items:[{id:'p',builtin:'settings',name:'Test'}],size:54,magnify:1.4},bar:{},iconPack:'night',pointerPack:'lime'}; GD.state={}");
assert.match(run('View.dock()'),/crystal-icon night/);
assert.match(run('View.topbar()'),/data-quick="tasks"/);
assert.equal(run('Object.keys(GD.cursors).length'),20);
assert.match(run('View.packs()'),/data-icon="0"/);
assert.match(run('View.pointer()'),/Bibata Ice/);
assert.match(run('View.wallpaper()'),/id="walls"/);
run("GD.cfg.customIcons={p:'data:image/png;base64,abc'}");
assert.match(run('View.dock()'),/base64,abc/);
const fx = run('FX');
const back=canvas(), front=canvas();
fx.init(back,front,()=>[{x:10,y:100,w:160,rad:16,id:'test'}]);
fx.sync({snow:true,snowAmount:0,snowman:false});
tick(now);
const pile = fx._st().piles.get('test');
assert.ok(pile.h[20]>0);
now+=40;
fx.cursor(90,95);
tick(now);
assert.equal(pile.h[20],0);
assert.ok(pile.h[5]>0);
now+=34; fx.cursor(145,95); tick(now);
assert.ok(pile.h.slice(21,34).every(h=>h<.1));
assert.ok(pile.h[5]>0);
assert.ok(!fs.readFileSync(dir+'effects.js','utf8').includes('drawRoll'));
for(const id of run('Object.keys(GD.cursors)')){
  for(const size of [24,40,64,80])assert.ok(run('GD.hotspot')(id,size).every(v=>v>=0&&v<size));
}
fx.sync({snow:true,snowAmount:2,snowman:false,snowSettle:false});
const particle={x:125,y:95,vx:0,vy:0,r:1,w:0,s:0,o:1};
fx._st().snow.push(particle);
now+=34; fx.cursor(170,95); tick(now);
assert.ok(particle.vx>0);
const momentum=particle.vx, pos=particle.x;
now+=34; tick(now);
assert.ok(particle.vx>0 && particle.vx<momentum && particle.x>pos);
const style={transform:'translateX(-50%)',removeProperty(){}};
const events={};
run('GD.interactive')({style,addEventListener:(k,fn)=>events[k]=fn});
events.mouseleave();
assert.equal(style.transform,'translateX(-50%)');
fx.sync({snow:false});
assert.equal(fx._st().piles.size,0);
assert.deepEqual([back.width,front.width],[1,1]);
const scheduled = requests;
fx.sync({snow:true,snowman:false},2);
assert.deepEqual([back.width,front.width],[1,800]);
for (let i=0;i<100;i++) {
  fx.pause(true);
  assert.deepEqual([back.width,front.width],[1,1]);
  fx.pause(false);
}
assert.equal(requests,scheduled,'only one outstanding animation frame across rapid resumes');
tick(now+=40);
assert.equal(requests,scheduled+1);
fx.sync({stars:true},100);
assert.deepEqual([back.width,front.width],[800,1]);
fx.sync({});
tick(now+=40);
assert.equal(requests,scheduled+1);

run("GD.cfg.bar.quick=['search','tasks','tasks','unknown']");
assert.equal(run('GD.quick().join(",")'),'search,tasks');
assert.equal(run('Object.keys(GD.gallery).length'),8);
for(const url of run("Object.keys(GD.cursors).map(GD.pointerURL)"))assert.ok(fs.existsSync(dir+url),url);
assert.match(run("GD.dockIcon({name:'Other',icon:'own.png'},'night')"),/own.png/);

// Legacy installations keep snow preferences. Opening or browsing the
// collection never enables effects or changes the Windows background.
run("GD.cfg.effects={snow:true,snowAmount:65,snowSettle:false,snowman:true}; GD.cfg.wallpaper={mode:'system'}");
const configBefore = run('JSON.stringify(GD.cfg)');
const studio = run('View.themes()');
assert.match(studio,/data-scene="winter"\s+aria-pressed="true"/);
assert.match(studio,/data-winter="snowAmount".*value="65"/);
assert.equal((studio.match(/data-wall="/g)||[]).length,6);
assert.doesNotMatch(studio,/data-k="effects\.|data-mode=/);
assert.doesNotMatch(run('View.effects()'),/Снег|Снежок|effects\.snow/);
assert.equal(run('JSON.stringify(GD.cfg)'),configBefore);
for (const [,name] of studio.matchAll(/data-wall="([a-z]+)"/g)) {
  for (const suffix of ['', '-small']) {
    const data=fs.readFileSync(dir+'../assets/winter/'+name+suffix+'.jpg');
    assert.equal(data.readUInt16BE(0),0xffd8);
    assert.equal(data.readUInt16BE(data.length-2),0xffd9);
  }
  assert.ok(fs.readFileSync('src-tauri/src/themes.rs','utf8').includes('"winter-'+name+'"'));
}

// A legacy widget has no screen field. Disconnecting a display must not
// migrate its widgets to the primary or mutate the saved configuration.
run("GD.cfg.widgets=[{id:'legacy'},{id:'main',screen:0},{id:'right',screen:1}]");
assert.equal(run("GD.widgetsFor().map(w=>w.id).join()"),'legacy,main');
assert.equal(run("GD.widgetsFor(1).map(w=>w.id).join()"),'right');
assert.equal(run("GD.widgetsFor(2).length"),0);
assert.equal(run("GD.cfg.widgets.length"),3);
// Reproduce a 1920x1080 desktop rendered at a transient 125% scale.
const sizes={small:[170,170],medium:[364,170],large:[364,364]};
const cards=[
  ['calendar',32,450,'large'],['photo',32,838],['countdown',416,838],
  ['music',1520,272],['notes',1520,480],['tasks',1520,672],['weather',1710,850,'small'],
  ['day',778,50]
].map(([id,x,y,size='medium'])=>({id,x,y,size}));
const saved=JSON.stringify(cards);
const layout=run('GD.widgetLayout');
for(let cycle=0;cycle<100;cycle++) {
  for (const [width,height] of [[1536,863],[1280,719],[1920,1079]]) {
    const positions=layout(cards,sizes,width,height), placed=[];
    for(const card of cards) {
      const {x,y}=positions.get(card.id), [w,h]=sizes[card.size];
      if (width===1920) assert.deepEqual([x,y],[card.x,card.y]);
      assert.ok(x>=0 && y>=0 && x+w<=width && y+h<=height,card.id);
      for(const p of placed) assert.ok(x+w<=p.x || p.x+p.w<=x || y+h<=p.y || p.y+p.h<=y,
        JSON.stringify({width,card,x,y,p}));
      placed.push({id:card.id,x,y,w,h});
    }
  }
}
assert.equal(JSON.stringify(cards),saved);
console.log('Passed 100 cycles of DPI reflow, widget restoration and animation pause/resume.');
const capabilities = JSON.parse(fs.readFileSync('src-tauri/capabilities/default.json'));
for(const role of ['desktop','dock','bar']) {
  assert.ok(capabilities.windows.includes(role));
  assert.ok(capabilities.windows.includes(role+'-*'));
}

// Run the geometry checks in the Windows build alongside renderer tests.
// These do not modify the Windows desktop or require physical monitors.
if (process.platform==='win32' && process.env.GITHUB_ACTIONS) {
  const {execFileSync}=require('node:child_process');
  const exe=require('node:path').resolve('screen-tests.exe');
  execFileSync('rustc',['--edition','2021','--test','src-tauri/src/screens.rs','-o',exe],{stdio:'inherit'});
  try { execFileSync(exe,[],{stdio:'inherit'}); } finally { fs.rmSync(exe,{force:true}); }
}
