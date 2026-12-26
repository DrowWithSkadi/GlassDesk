// Work in 1600 × 900 logical coordinates for identical previews and exports.
const Walls = (() => {
  let page = 0, busy = false;
  function paint(seed, width) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = width * 9 / 16;
    const c = canvas.getContext('2d');
    c.scale(width / 1600, width / 1600);
    let state = (seed + 1) * 2654435761 >>> 0;
    const rand = () => (state = (Math.imul(state,1664525) + 1013904223) >>> 0) / 4294967296;
    const hue = (202 + seed * 137.508) % 360;
    const color = (offset,light,sat=58) => 'hsl('+(hue+offset)+' '+sat+'% '+light+'%)';
    const grad = (x,y,u,v,...colors) => {
      const g = c.createLinearGradient(x,y,u,v);
      colors.forEach((col,i) => g.addColorStop(i/(colors.length-1),col));
      return g;
    };
    c.fillStyle = grad(0,0,320,900,color(9,10),color(0,39),color(73,84));
    c.fillRect(0,0,1600,900);
    const x = 420 + rand()*760, y = 260 + rand()*200;
    const halo = c.createRadialGradient(x,y,0,x,y,700);
    halo.addColorStop(0,'#fff2dcba'); halo.addColorStop(1,'#ffb58500');
    c.fillStyle = halo; c.fillRect(0,0,1600,900);
    if (seed % 3 === 0) {
      c.fillStyle = '#fff8eacc'; c.beginPath(); c.arc(x,y,64,0,Math.PI*2); c.fill();
      for (let i=0;i<8;i++) {
        const base = 475+i*57, phase = rand()*6.28;
        c.fillStyle = grad(0,base-100,0,base+100,color(10,55-i*6,39),color(-12,39-i*4,50));
        c.beginPath(); c.moveTo(0,900);
        for (let k=0;k<=1600;k+=4)
          c.lineTo(k,base+82*Math.sin(k*.004+phase)+26*Math.cos(k*.011+phase)+5*Math.sin(k*.047)+rand()*3);
        c.lineTo(1600,900); c.fill();
      }
    } else if (seed % 3 === 1) {
      c.translate(800,450); c.rotate(rand()*1.5-.75);
      for (let i=0;i<16;i++) {
        c.rotate(.09);
        c.fillStyle = grad(-710,-360,520,380,color(-19,16),color(i*3,72),color(11,28),color(-8,9));
        c.beginPath(); c.ellipse(70,490-i*16,1090,440,0,0,Math.PI*2); c.fill();
        c.strokeStyle = '#ffffff52'; c.lineWidth=1.5; c.stroke();
      }
    } else {
      for (let i=0;i<9;i++) {
        const h = 100+i*100, a=rand()*900, b=rand()*870;
        c.fillStyle = grad(0,h-300,1250,h+200,color(i*5,12),color(-20,63),color(31,83),color(13,17));
        c.beginPath(); c.moveTo(-20,h); c.bezierCurveTo(560,h-a,990,h+b,1620,h-310);
        c.lineTo(1620,1200); c.lineTo(-20,1200); c.fill();
      }
    }
    return canvas;
  }
  function bind(root) {
    const grid = root.querySelector('#walls');
    if (!grid) return;
    const prev = root.querySelector('#prevWalls'), next = root.querySelector('#nextWalls');
    const info = root.querySelector('#wallInfo');
    function draw() {
      grid.replaceChildren();
      prev.disabled = page === 0;
      info.textContent = 'Коллекция ' + (page+1);
      for (let i=0;i<6;i++) {
        const seed = page*6+i, btn = document.createElement('button');
        btn.title = 'Установить обои №' + (seed+1);
        btn.append(paint(seed,320));
        btn.onclick = async () => {
          if (busy) return;
          busy = true;
          info.textContent = 'Подготовка обоев…';
          try {
            const blob = await new Promise(resolve => paint(seed,3840).toBlob(resolve,'image/jpeg',.94));
            await api.wallArt(new Uint8Array(await blob.arrayBuffer()));
            info.textContent = 'Установлено';
          } catch { info.textContent = 'Не удалось сохранить обои'; }
          finally { busy = false; }
        };
        grid.append(btn);
      }
    }
    prev.onclick = () => { if (!busy && page>0) { page--; draw(); } };
    next.onclick = () => { if (!busy) { page++; draw(); } };
    draw();
  }
  return {bind,paint};
})();
