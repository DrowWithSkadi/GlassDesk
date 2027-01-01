const Themes = (() => {
  const scenes = {
    winter:['Зимняя тема','Лёд','crystal'],
    bloom:['Лунный ирис','Лёд','night'], surf:['Чёрный берег','Лёд','smoke'],
    cat:['Лесной дух','Шалфей','solar'], woods:['Тихий лес','Шалфей','graphite'],
    koi:['Лунный пруд','Лёд','crystal']
  };
  const winterWalls = {
    boulevard:'Вечерний бульвар', park:'Тихая аллея', stars:'Бумажные звёзды',
    lake:'Горное озеро', domes:'Огни Москвы', blocks:'Кубический лес'
  };
  const labels = {
    snow:'Снег', snowAmount:'Количество снега', snowSettle:'Снег на виджетах', snowman:'Снежок'
  };
  const winterTerms = [scenes.winter[0], ...Object.values(labels)];
  const sets = GD.gallery;
  let scene, pack, wall, draft, undo=false, busy=false, message='';
  const winterImage = (key, small=false) => `../assets/winter/${key}${small?'-small':''}.jpg`;
  const imageURL = () => scene==='winter' ? winterImage(wall) : `../assets/${scene}.png`;
  const title = () => scene==='winter' ? winterWalls[wall] : scenes[scene][0];

  // Keep the preview independent of the live config, including across redraws.
  function reset(config) {
    const {effects={},themeScene,wallpaper} = config;
    const file = wallpaper?.file || '';
    const match = Object.keys(winterWalls).find(key=>file.endsWith('theme-winter-'+key+'.jpg'));
    wall = match || Object.keys(winterWalls).find(key=>themeScene==='winter-'+key) || 'boulevard';
    const activeWinter = themeScene?.startsWith('winter-') || (!themeScene && effects.snow);
    scene = activeWinter ? 'winter' : Object.hasOwn(scenes,themeScene) ? themeScene :
      match ? 'winter' : Object.keys(scenes).find(id=>file.endsWith('theme-'+id+'.png')) || 'bloom';
    pack = Object.hasOwn(sets,config.iconPack) ? config.iconPack : scenes[scene][2];
    draft = {
      snow: activeWinter ? effects.snow !== false : true,
      snowAmount: Math.max(10, Math.min(100, effects.snowAmount ?? 40)),
      snowSettle: effects.snowSettle !== false,
      snowman: effects.snowman !== false
    };
  }
  function select(id) {
    if(!scene) reset(GD.cfg);
    if(scene!==id) { scene=id; pack=scenes[id][2]; }
    message='';
  }
  function search(term) {
    if(winterTerms.includes(term)) select('winter');
  }
  const samples = (key,indices) => indices.map(i=>GD.sprite(key,i)).join('');
  const all = Array.from({length:16},(_,i)=>i);
  function packs(){
    return `<div class="editionActions"><div><b>Общий оттенок</b><small>Док и библиотека GlassDesk</small></div>
      <input id="iconTint" aria-label="Цвет всех значков" type="color" value="${/^#[a-f0-9]{6}$/i.test(GD.cfg.iconTint)?GD.cfg.iconTint:'#a2b9ec'}">
      <button class="btn" id="toneOn">Тонировать</button><button class="btn" id="toneOff">Без тонировки</button></div>
      <div class="collection">${Object.entries(sets).map(([key,title])=>
      `<button class="edition" data-pack="${key}" aria-pressed="${GD.cfg.iconPack===key}">
        <div class="sheet">${samples(key,all)}</div><b>${title}</b><small>16 иконок</small>
      </button>`).join('')}</div>
      <button class="btn" data-pack="original">Вернуть оригинальные иконки</button>`;
  }

  function dockPreview(){
    const items = GD.cfg.dock.items.slice(0,9);
    return items.length ? items.map(it=>'<div>'+GD.dockIcon(it,pack)+'</div>').join('') :
      samples(pack,[0,1,6,9,2,4]);
  }

  function snowControls() {
    const toggle = key => `<label class="sw">
      <input type="checkbox" data-winter="${key}" aria-label="${labels[key]}" ${draft[key]?'checked':''}>
      <span></span></label>`;
    return `<section class="winterSettings box" aria-label="Настройки зимней темы">
      <div class="snowControls">
        <div class="snowLine" data-t="${labels.snow}">
          <b>${ln('snow',20)}Снег</b>${toggle('snow')}
        </div>
        <div class="snowRange" data-t="${labels.snowAmount}">
          <label for="snowAmount">${labels.snowAmount}<output for="snowAmount">${draft.snowAmount}%</output></label>
          <input type="range" id="snowAmount" data-winter="snowAmount" min="10" max="100" step="1" value="${draft.snowAmount}">
        </div>
        <div class="snowLine" data-t="${labels.snowSettle}">
          <div>${labels.snowSettle}<small>Смахивай его курсором</small></div>${toggle('snowSettle')}
        </div>
      </div>
      <div class="snowFriend" data-t="${labels.snowman}">
        <canvas id="snz" width="472" height="352" aria-hidden="true"></canvas>
        <div><div class="snowLine"><b>Снежок</b>${toggle('snowman')}</div>
        <small id="friendHint"></small></div>
      </div>
    </section>`;
  }

  function thumbnails() {
    return `<div class="winterWalls" role="group" aria-label="Зимние обои">
      ${Object.entries(winterWalls).map(([id,name])=>`<button data-wall="${id}" title="${name}"
        aria-label="${name}" aria-pressed="${wall===id}"><img src="${winterImage(id,true)}" alt="">
        <span>${ln('check',14)}</span></button>`).join('')}
    </div>`;
  }
  function view(){
    if(!scene) reset(GD.cfg);
    const winter=scene==='winter';
    return `<section id="atelier">
      <div class="pageHeading"><h2>Темы</h2>
      ${undo?'<button id="themeUndo" class="btn sm">Отменить применение</button>':''}</div>
      <div class="themeStrip" role="group" aria-label="Выбор темы">
        ${Object.entries(scenes).map(([id,[name]])=>`<button class="edition" data-scene="${id}"
          aria-pressed="${scene===id}" ${id==='winter'?'data-t="Зимняя тема"':''}>
          <img alt="" src="${id==='winter'?winterImage('boulevard',true):'../assets/'+id+'.png'}">
          <b>${name}</b></button>`).join('')}
      </div>
      <div class="themeInfo"><h3>${scenes[scene][0]}</h3>
        <span>Акцент «${scenes[scene][1]}» · Док 85% · <span id="packName">${sets[pack]}</span></span>
      </div>
      <div class="themeStudio${winter?' winter':''}">
        <div class="themePicture">
          <div class="scene">
            <img class="sceneImage" src="${imageURL()}" alt="${title()}">
            ${winter?'<canvas id="snowSample" width="960" height="540" aria-hidden="true"></canvas>':''}
            <div class="sampleDock" aria-hidden="true">${dockPreview()}</div>
            <button type="button" id="zoomWall" title="Посмотреть обои" aria-label="Посмотреть обои">${ln('expand',18)}</button>
          </div>
          ${winter?`<div class="wallCaption"><span id="wallName" aria-live="polite">${title()}</span>
            <span>1920 × 1080</span></div>${thumbnails()}`:''}
        </div>
        ${winter?snowControls():''}
      </div>
      <div class="pinnedActions themeActions">
        <div class="themeButtons">
          <button id="themeWall" class="btn" data-theme-mode="wall" title="Оставить текущее оформление и эффекты">${ln('wallpaper',17)}Использовать только обои</button>
          <button id="themeOnly" class="btn" data-theme-mode="theme" title="Оставить текущий фон Windows">${ln('layers',17)}Использовать только тему</button>
          <button id="themeApply" class="btn pri" data-theme-mode="both" title="Установить оформление и выбранные обои">${ln('check',18)}Применить тему</button>
        </div>
        <div role="status"></div>
      </div>
      <h3>Иконки в доке</h3><div class="collection themeIcons">
        ${Object.entries(sets).map(([key,name])=>`<button class="edition" data-style="${key}" aria-pressed="${pack===key}">
          <div class="sheet">${samples(key,[1,5,6,7,8,9,10,2])}</div><b>${name}</b></button>`).join('')}
      </div>
      <p class="note">Свои иконки и расположение виджетов сохранятся. Последнее применение можно отменить, пока открыты настройки.</p>
    </section>`;
  }

  function zoom(area, pick){
    const modal=document.createElement('dialog');
    modal.className='wallZoom';
    modal.setAttribute('aria-label','Просмотр обоев');
    modal.innerHTML=`<img><div><b aria-live="polite"></b>
      ${scene==='winter'?`<button class="btn" aria-label="Предыдущие обои" data-step="-1">${ln('back')}</button>
      <button class="btn" aria-label="Следующие обои" data-step="1">${ln('chev')}</button>`:''}
      <button class="btn" autofocus>Закрыть</button></div>`;
    const show=()=>{
      const img=modal.querySelector('img');
      img.src=imageURL(); img.alt=title();
      modal.querySelector('b').textContent=title();
    };
    const step=delta=>{
      const ids=Object.keys(winterWalls);
      pick(ids[(ids.indexOf(wall)+delta+ids.length)%ids.length]);
      show();
    };
    modal.onclick=e=>{
      const btn=e.target.closest('button');
      if(btn?.dataset.step)step(+btn.dataset.step);
      else if(btn || e.target===modal)modal.close();
    };
    modal.onkeydown=e=>{
      if(scene==='winter' && ['ArrowLeft','ArrowRight'].includes(e.key)) {
        e.preventDefault(); step(e.key==='ArrowLeft'?-1:1);
      }
    };
    modal.onclose=()=>modal.remove();
    area.after(modal);
    show();
    modal.showModal();
  }

  function bind(root){
    const area=root.querySelector('#atelier');
    if(!area)return;
    const status=area.querySelector('[role=status]');
    const snow=area.querySelector('.winterSettings');
    const sync=()=>{
      status.textContent=busy?'Применение…':message;
      for(const b of area.querySelectorAll('button'))b.disabled=busy;
      if(!snow)return;
      const amount=snow.querySelector('#snowAmount');
      fill(amount);
      snow.querySelector('output').textContent=draft.snowAmount+'%';
      const settle=draft.snow && draft.snowSettle;
      for(const n of snow.querySelectorAll('input')){
        n.disabled=busy || (n.dataset.winter!=='snow' && !draft.snow) ||
          (n.dataset.winter==='snowman' && !settle);
      }
      snow.querySelector('#friendHint').textContent=!draft.snow?'Сначала включи снег.':
        !settle?'Включи снег на виджетах.':'Гуляет по виджетам и чистит снег. Попробуй его погладить.';
    };
    sync();
    if(snow){
      setupSnowball(draft);
      snow.oninput=e=>{
        const n=e.target;
        if(!n.dataset.winter || busy)return;
        draft[n.dataset.winter]=n.type==='range'?n.valueAsNumber:n.checked;
        message=''; sync();
      };
    }
    const pick=id=>{
      wall=id;
      message=''; status.textContent='';
      area.querySelectorAll('[data-wall]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.wall===wall)));
      const img=area.querySelector('.sceneImage');
      img.src=imageURL(); img.alt=title();
      area.querySelector('#wallName').textContent=title();
    };
    const focus=selector=>root.querySelector(selector)?.focus({preventScroll:true});
    area.onclick=async e=>{
      const b=e.target.closest('button');
      if(!b || busy)return;
      const {scene:id,style,wall:choice,themeMode:mode}=b.dataset;
      if(id){
        if(id===scene)return;
        select(id);
        render();
        focus(`[data-scene="${id}"]`);
        return;
      }
      if(choice)return pick(choice);
      if(b.id==='zoomWall')return zoom(area,pick);
      if(style){
        pack=style;
        area.querySelector('.sampleDock').innerHTML=dockPreview();
        area.querySelector('#packName').textContent=sets[pack];
        area.querySelectorAll('[data-style]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.style===style)));
        message=''; status.textContent='';
        return;
      }
      const back=b.id==='themeUndo';
      if(!back && !mode)return;
      busy=true; sync();
      try {
        const winter=scene==='winter';
        const changes=await api.theme(winter?'winter-'+wall:scene, pack, back?'undo':mode,
          winter && !back && mode!=='wall' ? {...draft} : null);
        undo=!back;
        if(back)reset({...GD.cfg,...changes});
        message=back?'Предыдущее оформление восстановлено.':{
          wall:'Обои установлены. Оформление и эффекты сохранены.',
          theme:'Тема применена. Обои остались прежними.',
          both:'Тема и обои применены.'
        }[mode];
      } catch(error) {
        message=String(error);
      } finally {
        busy=false;
        if(cur==='themes'){
          const scroll=root.scrollTop;
          render();
          root.scrollTop=scroll;
          focus(back?'[data-scene][aria-pressed=true]':'#'+b.id);
        }
      }
    };
  }
  function choose(root,id){
    const dialog=document.createElement('dialog');
    dialog.className='iconShelf';
    dialog.innerHTML='<form method="dialog"><button class="btn">Закрыть</button></form>'+
      Object.entries(sets).map(([k,title])=>'<h3>'+title+'</h3><div class="glyphs">'+all.map(i=>
        '<button aria-label="'+title+' '+(i+1)+'" data-pick="gallery:'+k+':'+i+'">'+GD.sprite(k,i)+'</button>').join('')+'</div>').join('');
    dialog.onclick=e=>{
      const pick=e.target.closest('[data-pick]');
      if(pick){dialog.close();api.setConfig({customIcons:{[id]:pick.dataset.pick}})}
    };
    dialog.onclose=()=>dialog.remove();
    root.append(dialog);dialog.showModal();
  }
  return {view,bind,packs,choose,search,winterTerms};
})();
