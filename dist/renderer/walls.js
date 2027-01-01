const Walls = (() => {
  const topics = {mist:'Лес в тумане',moonlight:'Лунный свет',cozy:'Уют',rain:'Дождь',koi:'Карпы кои',sakura:'Сакура',landscape:'Пейзажи',mountains:'Горы',cityscape:'Город',minimalism:'Минимализм',space:'Космос',ocean:'Океан',forest:'Лес',cars:'Авто',architecture:'Архитектура',Japan:'Япония'};
  let topic='landscape', page=1, request=0;
  const cache = new Map();
  function button(label, fn) {
    const b=document.createElement('button');
    b.className='btn'; b.textContent=label; b.onclick=fn;
    return b;
  }
  function preview(root,item,thumb) {
    let img=new Image();
    const dialog=document.createElement('dialog'), row=document.createElement('div');
    dialog.className='art-preview'; row.className='row';
    img.alt='Wallhaven · '+item.id; img.src=thumb;
    const label=document.createElement('span'); label.className='g'; label.textContent='Загружаю оригинал…';
    const close=button('Закрыть',()=>dialog.close());
    const apply=button('Установить',async()=>{
      apply.disabled=true;
      try {
        const c=document.createElement('canvas'), scale=Math.min(1,5120/img.naturalWidth,2880/img.naturalHeight);
        c.width=Math.round(img.naturalWidth*scale); c.height=Math.round(img.naturalHeight*scale);
        c.getContext('2d').drawImage(img,0,0,c.width,c.height);
        const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.95));
        await api.wallArt(new Uint8Array(await blob.arrayBuffer()));
        dialog.close();
      } catch { label.textContent='Не удалось установить изображение'; apply.disabled=false; }
    });
    apply.classList.add('pri'); apply.disabled=true;
    row.append(label,close,apply); dialog.append(img,row); root.append(dialog);
    dialog.onclose=()=>dialog.remove(); dialog.showModal();
    const original=new Image();
    original.crossOrigin='anonymous'; original.referrerPolicy='no-referrer';
    original.onload=()=>{
      if (!dialog.isConnected) return;
      img.replaceWith(original); img=original;
      label.textContent='Wallhaven / '+item.id+'  ·  '+img.naturalWidth+' × '+img.naturalHeight;
      apply.disabled=false;
    };
    original.onerror=()=>label.textContent='Оригинал недоступен. Выбери другие обои.';
    original.src='https://w.wallhaven.cc/full/'+item.id.slice(0,2)+'/wallhaven-'+item.id+'.'+item.ext;
  }
  function bind(root) {
    const grid=root.querySelector('#walls'); if (!grid) return;
    const prev=root.querySelector('#prevWalls'), next=root.querySelector('#nextWalls'), info=root.querySelector('#wallInfo');
    const filters=root.querySelector('#wallTopics');
    const form=root.querySelector('#wallSearch'),query=form.querySelector('input');
    const number=root.querySelector('#wallPage'),jump=root.querySelector('#jumpWalls');
    query.value=Object.hasOwn(topics,topic)?'':topic;
    form.onsubmit=e=>{
      e.preventDefault();
      const text=query.value.trim();
      if(!/^[\p{L}\p{N} _-]*$/u.test(text)){info.textContent='Используй буквы, цифры и пробелы';return}
      topic=text;page=1;draw();
    };
    jump.onclick=()=>{if(number.value&&number.checkValidity()){page=+number.value;draw()}};
    async function draw() {
      const current=++request, key=topic+":"+page;
      filters.replaceChildren(...Object.entries(topics).map(([id,name])=>{
        const b=button(name,()=>{topic=id; query.value=""; page=1; draw()});
        b.classList.toggle('pri',topic===id); return b;
      }));
      grid.replaceChildren(); info.textContent='Загрузка…'; number.value=page;jump.disabled=prev.disabled=next.disabled=true;
      try {
        const data=cache.get(key)||await api.wallCatalog(topic,page);
        if (!grid.isConnected || current!==request) return;
        if (!data.items.length){info.textContent='Ничего не найдено';prev.disabled=page<=1;return}
        if (cache.size>=8) cache.delete(cache.keys().next().value);
        cache.set(key,data);
        for (const item of data.items) {
          const img=new Image(), size=document.createElement('small');
          img.loading='lazy'; img.referrerPolicy='no-referrer'; img.alt='Wallhaven '+item.id;
          img.src='https://th.wallhaven.cc/lg/'+item.id.slice(0,2)+'/'+item.id+'.jpg';
          const b=button('',()=>preview(root,item,img.src)); b.className='';
          size.textContent=item.w+' × '+item.h; b.append(img,size); grid.append(b);
        }
        number.max=Math.min(1000,data.last);jump.disabled=false;
        info.textContent=page+' / '+number.max; next.disabled=page>=+number.max;
      } catch {
        if (request!==current || !grid.isConnected) return;
        info.textContent='Wallhaven недоступен. Можно выбрать файл выше.';
        grid.append(button('Повторить',draw));
      }
      prev.disabled=page<=1;
    }
    prev.onclick=()=>{page--;draw()}; next.onclick=()=>{page++;draw()}; draw();
  }
  return {bind};
})();
