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
let tick, now = 100;
const draw = new Proxy({}, {get: (obj, key) => obj[key] || (() => ({addColorStop(){}}))});
const canvas = () => ({style:{}, getContext:()=>draw});
const sandbox = vm.createContext({
  document:{createElement:canvas}, window:{}, performance:{now:()=>now},
  innerWidth:800, innerHeight:600, addEventListener(){}, requestAnimationFrame:f=>{tick=f},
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
fx.init(canvas(),canvas(),()=>[{x:10,y:100,w:160,rad:16,id:'test'}]);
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

run("GD.cfg.bar.quick=['search','tasks','tasks','unknown']");
assert.equal(run('GD.quick().join(",")'),'search,tasks');
assert.equal(run('Object.keys(GD.gallery).length'),8);
for(const url of run("Object.keys(GD.cursors).map(GD.pointerURL)"))assert.ok(fs.existsSync(dir+url),url);
assert.match(run("GD.dockIcon({name:'Other',icon:'own.png'},'night')"),/own.png/);
