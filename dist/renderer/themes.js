const Themes = (() => {
  const scenes = {bloom:['Лунный ирис','Лёд','night'],surf:['Чёрный берег','Лёд','smoke'],cat:['Лесной дух','Шалфей','solar'],woods:['Тихий лес','Шалфей','graphite'],koi:['Лунный пруд','Лёд','crystal']};
  const sets = GD.gallery;
  let scene, pack, undo=false, busy=false, message='';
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
  function view(){
    scene ||= Object.keys(scenes).find(id=>GD.cfg.wallpaper?.file?.endsWith('theme-'+id+'.png'))||'bloom';
    pack ||= (Object.hasOwn(sets,GD.cfg.iconPack) ? GD.cfg.iconPack : scenes[scene][2]);
    const items = GD.cfg.dock.items.slice(0,9);
    const dock = items.length ? items.map(it=>'<div>'+GD.dockIcon(it,pack)+'</div>').join('') :
      samples(pack,[0,1,6,9,2,4]);
    return `<h2>Темы</h2><section id="atelier">
      <div class="scene"><img src="../assets/${scene}.png" alt="${scenes[scene][0]}">
        <div class="sampleDock">${dock}</div>
      </div>
      <div class="pinnedActions"><div class="editionActions"><div><b>${scenes[scene][0]}</b>
        <small>Акцент «${scenes[scene][1]}» · Док 85% · ${sets[pack]}</small></div>
        ${undo?'<button id="themeUndo" class="btn">Отменить</button>':''}
        <button id="themeWall" class="btn">Только обои</button>
        <button id="themeApply" class="btn pri">Применить тему</button>
      </div>
      <div role="status"></div></div>
      <h3>Обои Windows</h3><div class="collection">
      ${Object.entries(scenes).map(([id,[title]])=>`<button class="edition" data-scene="${id}" aria-pressed="${scene===id}">
        <img src="../assets/${id}.png" alt=""><b>${title}</b></button>`).join('')}</div>
      <h3>Иконки в доке</h3><div class="collection">
      ${Object.entries(sets).map(([key,title])=>`<button class="edition" data-style="${key}" aria-pressed="${pack===key}">
        <div class="sheet">${samples(key,[1,5,6,7,8,9,10,2])}</div><b>${title}</b></button>`).join('')}</div>
      <p class="note">На примере показано до девяти значков. Свои иконки и расположение виджетов сохранятся. Можно отменить последнее применение до закрытия настроек.</p>
    </section>`;
  }
  function bind(root){
    const area=root.querySelector('#atelier');
    if(!area)return;
    const update=()=>{
      area.querySelectorAll('button').forEach(el=>el.disabled=busy);
      area.querySelector('[role=status]').textContent=busy?'Применение…':message;
    };
    update();
    area.onclick=async e=>{
      const b=e.target.closest('button');
      if(!b||busy)return;
      message='';
      if(b.dataset.scene){scene=b.dataset.scene;pack=scenes[scene][2];}
      else if(b.dataset.style)pack=b.dataset.style;
      else {
        const back=b.id==='themeUndo';
        busy=true;
        update();
        try {
          const wallOnly=b.id==='themeWall';
          await api.theme(back?'undo':scene,wallOnly?'wall':pack);
          undo=!back;
          message=back?'Предыдущее оформление восстановлено.':wallOnly?'Обои установлены.':'Тема применена.';
          if(back)scene=pack=null;
        }catch(error){message=String(error);}
        finally{busy=false;}
      }
      if(cur==='themes'){
        const target=b.dataset.scene?'[data-scene="'+scene+'"]':b.dataset.style?'[data-style="'+pack+'"]':'#themeApply';
        render();
        document.querySelector(target)?.focus({preventScroll:true});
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
  return {view,bind,packs,choose};
})();
