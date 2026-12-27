// Popovers are owned by the bar window. No Explorer UI or external flyouts.
function barControls({active, close, hits}) {
  const el=id=>document.getElementById(id), esc=GD.esc;
  let generation=0, expanded='', queue=Promise.resolve();
  const audio=el('mixBody'), tasks=el('activityBody');
  const paint=()=>requestAnimationFrame(hits);
  const title=(label,n)=>`<div class="sectionTitle">${label}<span>${n}</span></div>`;
  function channel(item,kind){
    const row=document.createElement('div');
    row.className='sl channel';
    row.innerHTML=`<div class="h"><b title="${esc(item.name)}">${esc(item.name)}</b><span></span></div>
      <div class="r"><button aria-label="Без звука · ${esc(item.name)}"></button>
      <input type="range" min="0" max="100" aria-label="${esc(item.name)}"></div>`;
    const slider=row.querySelector('input'), mute=row.querySelector('button');
    slider.value=item.level;
    const update=()=>{
      mute.innerHTML=Icons.line(kind==='mic'?(item.mute?'micOff':'microphone'):(item.mute?'vol0':'vol2'),18);
      mute.title=(item.mute?'Включить':'Отключить')+' · '+item.name;
      mute.setAttribute('aria-pressed',String(item.mute));
      slider.style.setProperty('--v',slider.value+'%');
      row.querySelector('span').textContent=(item.mute?'Выкл. · ':'')+slider.value+'%';
    };
    let timer;
    function save(){
      clearTimeout(timer);
      submit({kind,id:item.id,level:item.level},false);
    }
    slider.oninput=()=>{item.level=+slider.value;update();clearTimeout(timer);timer=setTimeout(save,100)};
    slider.onchange=save;
    mute.onclick=()=>{item.mute=!item.mute;update();submit({kind,id:item.id,mute:item.mute},false)};
    update();return row;
  }
  function devices(data,kind,label){
    const items=data[kind], current=items.find(d=>d.id===data[kind+'Id']);
    const box=document.createElement('div');
    box.className='device';
    box.innerHTML=`<button class="t" aria-expanded="${expanded===kind}">${Icons.line(kind==='input'?'microphone':'headset',19)}<div><small>${label}</small>
      <b>${esc(current?.name||(items.length?'Выбрать устройство':'Нет устройств'))}</b></div>${Icons.line('chev',16)}</button>`;
    box.firstChild.disabled=!items.length;
    box.firstChild.onclick=()=>{
      expanded=expanded===kind?'':kind;render(data);
      audio.querySelectorAll('.device>button:first-child')[kind==='input'?1:0].focus({preventScroll:true});
    };
    if(expanded===kind)for(const d of items){
      const b=document.createElement('button');
      b.className='t';b.innerHTML=Icons.line('check',16)+esc(d.name);b.setAttribute('aria-pressed',String(current===d));
      b.onclick=()=>{
        expanded='';
        if(current===d)return render(data);
        el('mixStatus').textContent='Переключение…';
        submit({kind,id:d.id},true);
      };
      box.append(b);
    }
    return box;
  }
  function render(data){
    const channels=data.apps.map(a=>channel(a,'app'));
    audio.replaceChildren(devices(data,'output','Вывод звука'),devices(data,'input','Ввод звука'));
    if(data.mic)audio.append(channel(data.mic,'mic'));
    audio.insertAdjacentHTML('beforeend',title('Микшер приложений',channels.length));
    if(!channels.length)audio.insertAdjacentHTML('beforeend','<small class="emptyState">Включи звук в приложении и нажми «Обновить».</small>');
    audio.append(...channels);paint();
  }
  function submit(change={},redraw=true){
    const token=generation;
    queue=queue.then(async()=>{
      try{
        const data=await api.mixer(change);
        if(token!==generation||active()!=='sound')return;
        if(change.kind==='input'||change.kind==='output'){
          if(data[change.kind+'Id']!==change.id)throw Error();
        }
        el('mixStatus').textContent='';
        if(redraw) render(data);
      }catch{
        if(token===generation){
          el('mixStatus').textContent='Изменение не подтверждено. Нажми «Обновить», чтобы проверить звук.';
          paint();
        }
      }
    });
  }
  async function activity(){
    const token=++generation;
    tasks.textContent='Загрузка…';paint();
    try{
      const data=await api.activity();
      if(token!==generation||active()!=='activity')return;
      tasks.replaceChildren();
      if(!data.length)tasks.innerHTML='<small class="emptyState">Нет запущенных приложений из библиотеки.</small>';
      for(const bg of [true,false]){
        const rows=data.filter(a=>a.background===bg);
        if(!rows.length)continue;
        tasks.insertAdjacentHTML('beforeend',title(bg?'В фоновом режиме':'С открытыми окнами',rows.length));
        const grid=document.createElement('div');grid.className='taskGrid';
        for(const a of rows){
          const btn=document.createElement('button');
          btn.title=a.name;
          btn.innerHTML=`<div>${GD.dockIcon(a)}</div><span>${esc(a.name)}</span>`;
          btn.onclick=async()=>{
            try{await api.activity(a.id);if(token===generation)close()}catch{if(token===generation)activity()}
          };
          grid.append(btn);
        }
        tasks.append(grid);
      }
    }catch{if(token===generation)tasks.textContent='Список недоступен. Повтори попытку.'}
    paint();
  }
  for(const id of ['mixRefresh','taskRefresh']){
    el(id).innerHTML=Icons.line('refresh',15)+' Обновить';
  }
  el('taskManager').innerHTML=Icons.line('activity',17)+' Диспетчер задач';
  el('mixRefresh').onclick=()=>{expanded='';submit()};
  el('taskRefresh').onclick=activity;
  el('taskManager').onclick=()=>{close();api.sysDo('manager')};
  return k=>{
    generation++;
    if(k==='activity')activity();
    if(k==='sound'){
      expanded='';audio.textContent='Загрузка…';el('mixStatus').textContent='';submit();
    }
  };
}
