// The same profile pipeline drives both pages. Only the view and startup differ.
function setAccount(next){ switchCoachProfile(next); }
(() => {
  applyMapUpdates();
  byId('updateStatus').textContent=updateDescription();
  byId('sourceCheck').textContent='Source check · '+mapUpdates.checked+' · Latest patch detected · '+mapUpdates.latest+
    (mapUpdates.pending.length?' · Some advice is paused for review.':'');
  const roleNames={support:'Support',damage:'DPS',tank:'Tank'};
  const search=byId('search'),matches=byId('matches'),dialog=byId('profiles');
  // Opt in for this map or mode only. Never carry the choice in a shared link.
  let generalRequested=false;
  let chosen=null,mode='',hasAccount=false,rateState='idle',pair=null,expanded=false;
  let side='',section='',allies=[],enemies=[],draft=[],lastLink='',editing='allies',lineups={};
  let format=defaultFormat,draftFormat=defaultFormat;
  const icon=id=>{
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use=document.createElementNS(svg.namespaceURI,'use');
    use.setAttribute('href','#'+id);svg.append(use);svg.setAttribute('aria-hidden','true');
    return svg;
  };
  function group(id,items,choose){
    for(const [key,label] of Object.entries(items)){
      const button=node('button',label);
      button.prepend(icon(key));button.dataset.key=key;
      button.onclick=()=>choose(key);
      byId(id).append(button);
    }
  }
  function mark(id,value){
    for(const b of byId(id).children)b.setAttribute('aria-pressed',String(b.dataset.key===value));
  }
  function mapImage(map){
    const img=node('img');img.alt='';img.loading='lazy';img.src=map.image;
    img.onerror=()=>img.remove();return img;
  }
  const gallery=byId('gallery'),browse=byId('browse'),more=byId('more');
  const picker=search.closest('.picker'),home=byId('mapHome');
  const featured=['suravasa','kings-row','watchpoint-gibraltar','ilios','colosseo','new-junk-city'];
  byId('resultsTitle').tabIndex=-1;
  const roleButtons=byId('roles'),roleDock=byId('roleDock'),settings=roleButtons.parentElement;
  function placeRoles(){
    const parent=browse.hidden?settings:roleDock;
    if(roleButtons.parentElement!==parent){
      if(browse.hidden)parent.prepend(roleButtons);
      else parent.append(roleButtons);
    }
    settings.hidden=!mode&&!Object.keys(data).length;
  }
  function showPicks(){
    browse.hidden=true;
    placeRoles();
    byId(chosen?'placeName':'resultsTitle').focus({preventScroll:true});
    // Keep side and role switches within reach after collapsing a long gallery.
    picker.scrollIntoView({block:'start'});
  }
  function preview(m){
    const tile=node('div','','mapCard');
    tile.dataset.map=m.key;
    const open=key=>{select(m.mode,m,null,key);showPicks();};
    const cover=node('button','','tile');
    cover.append(mapImage(m));
    if(!mode)cover.append(node('span',modeGuide[m.mode][0]));
    cover.append(node('strong',m.name));
    cover.onclick=()=>open('');
    tile.append(cover);
    if(hasSides(m.mode)){
      cover.title='Both sides';
      cover.setAttribute('aria-label',m.name+' · Both sides');
      const actions=node('div','','mapSides');
      for(const [key,label] of Object.entries(sideLabels)){
        const button=node('button',label);
        button.dataset.side=key;
        button.setAttribute('aria-label',label+' · '+m.name);
        button.prepend(icon(key));
        button.onclick=()=>open(key);
        actions.append(button);
      }
      tile.append(actions);
    }
    return tile;
  }
  function showMaps(){
    const maps=mode?mapGuide.filter(m=>m.mode===mode):
      expanded?mapGuide:featured.map(k=>mapGuide.find(m=>m.key===k));
    browse.hidden=false;
    browse.classList.toggle('filtered',!!mode);
    byId('galleryTitle').textContent=mode?modeGuide[mode][0]+' maps':expanded?'All maps':'Choose a map';
    byId('modeOnly').hidden=!mode;
    more.hidden=!!mode;
    more.textContent=expanded?'Show featured':'View all '+mapGuide.length+' maps';
    more.setAttribute('aria-expanded',String(expanded));
    gallery.replaceChildren(...maps.map(preview));
  }
  more.onclick=()=>{expanded=!expanded;showMaps();};
  byId('modeOnly').onclick=showPicks;
  function browseMode(key){
    select(key);
    if(gallery.getBoundingClientRect().bottom>innerHeight)picker.scrollIntoView({block:'start'});
  }
  group('roles',roleNames,key=>{selectedRole=key;render();});
  group('modes',Object.fromEntries(Object.entries(modeGuide).map(([k,v])=>[k,v[0]])),browseMode);
  function clearMap(){
    if(location.hash)history.replaceState(history.state,'',location.pathname+location.search);
    select('');
  }
  byId('clear').onclick=clearMap;
  home.onclick=event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
    event.preventDefault();
    selectedRole='support';
    const resetAim=personal;
    personal=false;
    if(resetAim&&hasAccount)persist();
    for(const panel of document.querySelectorAll('.coach-help,.coach-help details'))panel.open=false;
    findAlly.value='';
    draft=[];
    draftFormat=defaultFormat;
    clearMap();
    home.focus({preventScroll:true});
    window.scrollTo(0,0);
  };
  byId('lessAim').onchange=()=>{
    personal=byId('lessAim').checked;
    if(hasAccount)persist();
    render();
  };
  function select(key,m=null,setup=null,selectedSide=''){
    generalRequested=false;
    mode=key;chosen=m;hideMenu();
    side=setup?.side||selectedSide;
    section=setup?.section||'';
    expanded=false;
    if(m||setup)browse.hidden=true;
    else showMaps();
    if(!mode){allies=[];enemies=[];format=defaultFormat;}
    if(setup){
      allies=setup.allies;enemies=setup.enemies;
      format=setup.format;
      selectedRole=setup.role;
      personal=setup.aim;
    }
    const area=byId('area');
    area.replaceChildren(new Option('Whole map',''));
    for(const name of Object.keys(mapSections(chosen)))area.add(new Option(name,name));
    area.value=section;
    byId('areaLabel').querySelector('span').textContent=['control','flashpoint'].includes(mode)?'Point':'Section';
    byId('verdict').open=false;
    byId('caution').open=false;
    byId('extraFit').open=false;
    byId('intro').hidden=!!m;
    const homeParent=m?picker:byId('brand');
    if(home.parentNode!==homeParent)homeParent.prepend(home);
    byId('place').hidden=!m;
    if(m){
      byId('panorama').src=m.image;
      byId('mapMode').replaceChildren(icon(mode),modeGuide[mode][0]);
    }else byId('panorama').removeAttribute('src');
    byId('placeName').textContent=m?.name||'';
    byId('country').textContent=m?.location||'';
    render();
  }
  byId('panorama').onerror=function(){this.removeAttribute('src');};

  for(const b of byId('sides').children)b.onclick=()=>{side=b.dataset.key;render();};
  byId('area').onchange=e=>{section=e.target.value;render();};
  const teamDialog=byId('team'),findAlly=byId('findAlly');
  const slots=byId('teamSlots');
  function showSlots(limit){
    slots.replaceChildren();
    for(const [i,key] of draft.entries()){
      const hero=catalog.find(h=>h.key===key);
      const remove=node('button');
      const name=hero?.name||key;
      remove.title='Remove '+name;
      remove.dataset.shortName=name.slice(0,3);
      remove.setAttribute('aria-label',remove.title);
      if(hero)remove.append(portrait(hero));
      remove.append(node('span','×'));
      remove.onclick=()=>{
        draft.splice(i,1);
        markAllies();
        const remaining=slots.querySelectorAll('button');
        (remaining[i]||remaining[i-1]||findAlly).focus();
      };
      slots.append(remove);
    }
    for(let i=draft.length;i<limit;i++){
      const empty=node('span');
      empty.append(icon('person'));
      slots.append(empty);
    }
  }
  function markAllies(){
    const teamLimit=teammateLimit(draftFormat),opponents=editing==='enemies';
    const limit=teamLimit+Number(opponents);
    const over=lineups.allies.length>teamLimit?'teammate':lineups.enemies.length>teamLimit+1?'enemy':'';
    const label=opponents?'enemies':'teammates';
    mark('lineupTabs',editing);
    for(const b of byId('lineupTabs').children){
      const team=b.dataset.key;
      b.textContent=(team==='allies'?'Teammates':'Enemies')+' ('+lineups[team].length+')';
    }
    byId('teamSlots').setAttribute('aria-label','Selected '+label);
    byId('resetTeam').textContent=opponents?'Clear enemies':'Clear team';
    findAlly.setAttribute('aria-label',opponents?'Find an enemy hero':'Find a teammate’s hero');
    mark('formats',draftFormat);
    byId('teamLimit').textContent=over?'Remove one '+over+' to play 5v5.':'Choose up to '+limit+' '+label+'.';
    byId('teamLimit').classList.toggle('warning',over);
    byId('teamCount').textContent=draft.length+' / '+limit;
    byId('applyTeam').disabled=over;
    byId('resetTeam').disabled=!draft.length;
    showSlots(limit);
    for(const b of byId('rosterChoices').querySelectorAll('button')){
      const active=draft.includes(b.dataset.hero);
      b.setAttribute('aria-pressed',String(active));
      b.disabled=!active&&draft.length>=limit;
    }
  }
  let rosterRole='all';
  const filters=byId('rosterFilter');
  for(const [key,label] of Object.entries({all:'All',tank:'Tank',damage:'DPS',support:'Support'})){
    const b=node('button',label);
    b.dataset.key=key;
    b.onclick=()=>{rosterRole=key;findAlly.value='';showRoster();};
    filters.append(b);
  }
  function showRoster(){
    mark('rosterFilter',rosterRole);
    const root=byId('rosterChoices');
    const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
    const q=norm(findAlly.value);
    root.replaceChildren();
    for(const role of ['tank','damage','support']){
      if(!q&&rosterRole!=='all'&&role!==rosterRole)continue;
      const heroes=catalog.filter(h=>h.role===role&&norm(h.name).includes(q));
      if(!heroes.length)continue;
      const choices=node('div','','allyChoices');
      root.append(node('h3',roleNames[role]),choices);
      for(const h of heroes){
        const b=node('button');b.dataset.hero=h.key;b.append(portrait(h),node('span',h.name));
        b.onclick=()=>{
          if(draft.includes(h.key))draft.splice(draft.indexOf(h.key),1);
          else if(draft.length<teammateLimit(draftFormat)+Number(editing==='enemies'))draft.push(h.key);
          markAllies();
          if(q){findAlly.value='';showRoster();findAlly.focus();}
        };
        choices.append(b);
      }
    }
    if(q){
      for(const button of filters.children)button.setAttribute('aria-pressed',String(button.dataset.key==='all'));
    }
    if(!root.childElementCount)root.append(node('p','No matching heroes.'));
    root.scrollTop=0;markAllies();
  }
  findAlly.oninput=showRoster;
  findAlly.onkeydown=e=>{
    if(e.isComposing||e.key!=='Enter'||!findAlly.value.trim())return;
    e.preventDefault();
    const available=byId('rosterChoices').querySelectorAll('button:not(:disabled)');
    const exact=Array.from(available).find(b=>b.textContent.trim().toLowerCase()===findAlly.value.trim().toLowerCase());
    (exact||(available.length===1?available[0]:null))?.click();
  };
  for(const button of byId('formats').children)button.onclick=()=>{
    draftFormat=button.dataset.key;
    markAllies();
  };
  function editSide(key){
    rosterRole='all';editing=key;draft=lineups[key];findAlly.value='';showRoster();
  }
  for(const button of byId('lineupTabs').children)button.onclick=()=>editSide(button.dataset.key);
  byId('teamButton').onclick=()=>{
    draftFormat=format;lineups={allies:[...allies],enemies:[...enemies]};
    editSide('allies');teamDialog.showModal();
  };
  byId('cancelTeam').onclick=()=>teamDialog.close();
  byId('resetTeam').onclick=()=>{draft.length=0;findAlly.value='';showRoster();};
  byId('applyTeam').onclick=()=>{
    if(lineups.allies.length>teammateLimit(draftFormat)||lineups.enemies.length>teammateLimit(draftFormat)+1)return;
    format=draftFormat;allies=[...lineups.allies];enemies=[...lineups.enemies];teamDialog.close();render();
  };

  function roundControls(){
    placeRoles();
    byId('round').hidden=!chosen&&!hasSides(mode);
    byId('copySetup').hidden=byId('teamButton').hidden=!mode;
    byId('sides').hidden=!hasSides(mode);mark('sides',side);
    byId('areaLabel').hidden=!chosen||!Object.keys(mapSections(chosen)).length;
    const heroes=allies.map(k=>catalog.find(h=>h.key===k)).filter(Boolean);
    byId('teamLabel').textContent=enemies.length?format+' · '+enemies.length+(enemies.length===1?' enemy':' enemies'):format==='6v6'?'Team · 6v6 ('+heroes.length+')':
      heroes.length?'Team ('+heroes.length+')':'Team & enemies';
    byId('teamButton').setAttribute('aria-label','Teammates and enemies · '+format+' · '+heroes.length+' teammates and '+enemies.length+' enemies');
    byId('teamButton').title=[heroes.map(h=>h.name).join(', '),catalog.filter(h=>enemies.includes(h.key)).map(h=>h.name).join(', ')].filter(Boolean).join(' vs ')||'Choose teammates and enemies';
    byId('faces').replaceChildren(...heroes.map(h=>portrait(h)));
    const link=setupFragment(chosen,mode,selectedRole,side,section,allies,personal,format,enemies);
    if(lastLink!==link){
      lastLink=link;
      byId('linkFeedback').hidden=byId('setupURL').hidden=true;
    }
  }
  byId('copySetup').onclick=async()=>{
    const link=lastLink;
    const value=location.origin+location.pathname+link;
    const note=byId('linkFeedback'),field=byId('setupURL');
    try{
      await navigator.clipboard.writeText(value);
      if(link!==lastLink)return;
      note.textContent='Setup link copied. Profile details are excluded.';
      field.hidden=true;
    }catch{
      if(link!==lastLink)return;
      note.textContent='Copy this setup link. Profile details are excluded.';
      field.hidden=false;field.value=value;field.focus();field.select();
    }
    note.hidden=false;
  };
  function showCautions(heroes,needs,picks){
    const container=byId('caution');
    const harder=difficultPicks(heroes,needs,new Set([...allies,...picks.map(p=>p.hero.key)]));
    container.hidden=!harder.length;
    if(!harder.length)return;
    byId('cautionReason').textContent='These heroes are less suited to '+harder[0].priority.toLowerCase()+
      '. '+tradeoffs[needs.split(' ')[0]];
    const rows=harder.map(({hero,strength})=>{
      const item=node('div');
      item.append(portrait(hero),node('strong',hero.name),node('span','Best for '+strength.toLowerCase()));
      return item;
    });
    byId('cautionHeroes').replaceChildren(...rows);
  }

  let options=[],cursor=-1,sideCursor=0;
  function hideMenu(){
    matches.hidden=true;search.setAttribute('aria-expanded','false');
    search.removeAttribute('aria-activedescendant');search.value=chosen?.name||'';cursor=-1;
  }
  function moveTo(i,column=0){
    if(!options.length)return;
    cursor=(i+options.length)%options.length;
    const row=matches.children[cursor];
    sideCursor=(column+row.children.length)%row.children.length;
    const active=row.children[sideCursor];
    for(const el of matches.querySelectorAll('[role=option]'))el.setAttribute('aria-selected',String(el===active));
    search.setAttribute('aria-activedescendant',active.id);active.scrollIntoView({block:'nearest'});
  }
  function showMenu(q){
    options=mapSearch(q.trim());
    matches.replaceChildren();cursor=-1;sideCursor=0;search.removeAttribute('aria-activedescendant');
    for(const m of options){
      const row=node('div','','searchRow');
      row.setAttribute('role','group');row.setAttribute('aria-label',m.name);
      const sided=hasSides(m.mode);
      for(const key of sided?['','attack','defense']:['']){
        const option=node('div','','option');
        option.id='map-'+m.key+(key?'-'+key:'');
        option.setAttribute('role','option');option.setAttribute('aria-selected','false');
        option.setAttribute('aria-label',m.name+' · '+(key?sideLabels[key]:sided?'Both sides':modeGuide[m.mode][0]));
        if(key){
          option.dataset.side=key;
          option.append(icon(key),node('span',sideLabels[key]));
        }else{
          option.append(node('strong',m.name),node('small',modeGuide[m.mode][0]+(sided?' · Both':'')));
        }
        option.onpointerdown=e=>{if(e.pointerType==='mouse')e.preventDefault();};
        option.onclick=()=>{select(m.mode,m,null,key);showPicks();};
        row.append(option);
      }
      matches.append(row);
    }
    if(!options.length)matches.append(node('p','No maps found. Try a mode or country.'));
    matches.hidden=false;matches.scrollTop=0;search.setAttribute('aria-expanded','true');
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='/'||e.ctrlKey||e.altKey||e.metaKey||e.repeat||dialog.open||teamDialog.open||
       e.target.closest('input,textarea,select,[contenteditable]'))return;
    e.preventDefault();search.focus();search.select();showMenu('');
  });
  search.onfocus=()=>{search.select();showMenu('');};
  search.onclick=()=>{if(matches.hidden)showMenu('');};
  search.oninput=()=>showMenu(search.value);
  search.onkeydown=e=>{
    if(e.isComposing)return;
    if(!matches.hidden&&cursor>=0&&['ArrowLeft','ArrowRight'].includes(e.key)&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey){
      e.preventDefault();moveTo(cursor,sideCursor+(e.key==='ArrowRight'?1:-1));return;
    }
    if(e.key==='Escape'){e.preventDefault();hideMenu();}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();if(matches.hidden)showMenu('');
      moveTo(e.key==='ArrowDown'?cursor+1:cursor<0?options.length-1:cursor-1);
    }
    if(e.key==='Enter'&&!matches.hidden){
      e.preventDefault();
      if(options.length)matches.children[Math.max(0,cursor)].children[cursor<0?0:sideCursor].click();
    }
    if(e.key==='Tab')hideMenu();
  };
  byId('openList').onclick=()=>{search.focus();showMenu('');search.select();};
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search')&&!matches.hidden)hideMenu();});
  document.addEventListener('focusin',e=>{if(!e.target.closest('.search')&&!matches.hidden)hideMenu();});

  function load(next){
    generalRequested=false;
    globalThis.overwatchNav?.choose();
    hasAccount=true;dialog.close();
    void refresh({nextAccount:next});
    picker.scrollIntoView({block:'nearest'});
  }
  function showProfiles(){
    byId('tag').value=hasAccount?displayTag():'';
    byId('platform').value=account.platform;byId('region').value=account.region;
    byId('profileProvider').value=profileProvider;
    byId('refresh').disabled=busy||!hasAccount;
    renderProviders();
    const presets=byId('presets');presets.replaceChildren();
    const keys=new Set([...presetPlayers.map(p=>p+':pc'),...Object.keys(savedAccounts)]);
    for(const key of keys){
      const [player,platform]=key.split(':');
      if(!['pc','console'].includes(platform)||!/^.{2,32}-\d{3,12}$/.test(player))continue;
      const b=node('button',player.replace(/-\d+$/,'')+(platform==='pc'?'':' · Console'));
      b.title=player.replace(/-(\d+)$/,'#$1');b.setAttribute('aria-pressed',String(hasAccount&&key===accountKey()));
      b.onclick=()=>load({player,platform,region:account.region});presets.append(b);
    }
    dialog.showModal();
  }
  byId('profileButton').onclick=byId('cta').onclick=showProfiles;
  byId('showGeneral').onclick=()=>{
    generalRequested=true;
    render();
    byId('resultsTitle').focus({preventScroll:true});
  };
  function openConnection(){
    if(dialog.open)dialog.close();
    const panel=byId('connection');
    panel.open=true;
    panel.querySelector('summary').focus({preventScroll:true});
    panel.scrollIntoView({block:'start'});
  }
  byId('reconnect').onclick=byId('connectionShortcut').onclick=openConnection;
  byId('close').onclick=()=>dialog.close();
  byId('accountForm').onsubmit=e=>{
    e.preventDefault();
    load({player:byId('tag').value.trim().replace(/#(\d+)$/,'-$1'),platform:byId('platform').value,region:byId('region').value});
  };
  byId('profileProvider').onchange=()=>{
    if(busy)return;
    profileProvider=byId('profileProvider').value;
    if(hasAccount){persist();refreshProfile();}
  };
  function refreshProfile(){
    if(!hasAccount||busy)return;
    generalRequested=false;
    loadRates(null);
    void refresh();
  }
  byId('refresh').onclick=()=>{dialog.close();refreshProfile();};
  byId('healthAction').onclick=()=>hasAccount?refreshProfile():showProfiles();
  byId('retryRates').onclick=()=>{loadRates(null);update();};
  // Refresh only the display. Personal health comes from the same checks as
  // Hero Coach. No profile or rate request is started by opening this panel.
  function showHealth(picks){
    if(hasAccount)renderCoachHealth();
    const checking=rateState==='loading'||busy;
    const showRates=chosen&&(generalRequested||Object.keys(data).length>0);
    const status=byId('mapRateHealth');
    byId('mapHealth').hidden=!showRates;
    if(!showRates)return;
    const rated=picks.filter(p=>p.rates);
    const missing=rateState==='missing'||(rateState==='ready'&&picks.length&&!rated.length);
    const partial=!missing&&rated.length<picks.length;
    const limited=rated.some(p=>p.rates.limited);
    const message=checking?'Checking map stats…':missing?'Map stats unavailable':partial?'Partial map stats':
      limited?'Map stats available · sample or patch unverified':'Map stats available';
    status.textContent=chosen.name+' · '+message;
    status.dataset.state=checking?'pending':missing||partial||limited?'limited':'ok';
    byId('retryRates').hidden=busy||rateState!=='missing';
    const badge=byId('healthStatus');
    if(hasAccount&&badge.dataset.state==='ok'&&(checking||missing||partial)){
      badge.dataset.state=checking?'pending':'limited';
      badge.textContent=checking?'Update pending':'Limited data';
      byId('healthHint').textContent=checking?'Checking rates for '+chosen.name+'…':
        'Some map stats are missing. Your personal results and available tactical advice still apply.';
    }
  }

  function showExtraFit(others){
    const box=byId('extraFit'),root=byId('otherHeroes');
    box.hidden=!others.length;
    box.querySelector('summary').textContent='Other heroes suited to this '+(chosen?'map':'mode')+' ('+others.length+')';
    root.replaceChildren(...others.map(item=>{
      const row=node('div','','otherHero'),text=node('div');
      const {hero,usual,match}=item;
      text.append(node('strong',hero.name),node('small','Hero Coach #'+usual),node('p',match.reason+' · '+(item.adjustment.side?.tip||match.tip)));
      text.append(adjustmentDetails(item));
      row.append(portrait(hero),text);
      return row;
    }));
  }
  function adjustmentDetails(item){
    const {evidence,held,side:fit,enemy}=item.adjustment;
    const details=node('details','','calculation');
    details.dataset.hero=item.hero.key;
    details.append(node('summary','Why this pick?'));
    if(item.parts){
      const areas=item.parts.assessment?.areas;
      if(item.level==='supported'&&areas?.length)details.append(node('p','Your strengths on '+item.hero.name+' include '+areas.slice(0,2).join(' and ').toLowerCase()+'.'));
      else details.append(node('p','Your Hero Coach ranking puts '+item.hero.name+' at #'+item.usual+' for this role.'));
    }else details.append(node('p','This suggestion uses the map and match setup without personal stats.'));
    if(!item.match.weight)details.append(node('p','This hero misses the main priorities here. Check the alternatives if your team needs a different approach.'));
    else if(item.match.reason)details.append(node('p',item.hero.name+' can help with '+item.match.reason.toLowerCase()+'.'));
    if(enemy)for(const d of enemy.duels)details.append(node('small',d.name+' · '+d.tip));
    if(fit){
      for(const task of fit.tasks){
        const label=fit.matches.includes(task)?'You can help ':'Ask a teammate to ';
        details.append(node('small',label+sideTasks[fit.side][task].toLowerCase()+'.'));
      }
    }
    if(!chosen){
      details.append(node('p','Choose a map for published opinions and population rates.'));
      return details;
    }
    if(evidence.pending)details.append(node('small','Advice awaiting review is excluded.','warning'));
    const note=held?'One source favors this pick, but the hero misses the main map priorities.':
      evidence.mixed?'Guides and players disagree.':!evidence.count?'No current advice for this setup.':
      evidence.count===1?'One relevant source':'Several sources agree';
    details.append(node('strong',note,'reviewNote'));
    for(const [id,weight,at,scope] of evidence.opinions){
      const [label,url]=reviewSources[id];
      const status=weight===null?'mixed':weight===0?'historical':weight>0?'favourable':'caution';
      const stage=scope?[sideLabels[scope[0]],scope.slice(1).join(' or ')].filter(Boolean).join(' · '):'';
      const link=node('a',[label,stage,status].filter(Boolean).join(' · '),'opinionSource');
      link.href=url+(at?'&t='+at+'s':'');link.target='_blank';link.rel='noopener noreferrer';
      details.append(link);
    }
    const trend=x=>x>0?'more often':x<0?'less often':'no clear shift';
    const history=node('details','','pastTrends');
    history.append(node('summary','Historical trends'));
    history.append(node('small','PC pick trends · EU and Americas · 16 Dec 2026'));
    history.append(node('p','All ranks · '+trend(evidence.publicTrend)+' / Grandmaster · '+trend(evidence.masterTrend)+'.'));
    if(evidence.appearances){
      const link=node('a','OWCS snapshot · '+evidence.appearances+(evidence.appearances===1?' team appearance':' team appearances'));
      link.href='https://github.com/napori0929/owcs-stats/blob/c6eb543cdf6da604e2260e61273a84771f452538/data/hero_usage_by_map.csv';
      link.target='_blank';link.rel='noopener noreferrer';history.append(link);
    }
    history.append(node('small','Regional trends and tournament appearances are shown for context.'));
    details.append(history);
    return details;
  }
  function pickCard(item,index,general){
    const {hero,usual,match,parts,level}=item;
    const card=node('article','','pick'+(!general&&!index?' first':''));
    const art=node('div','','art'),title=node('div','','identity');
    const position=index===0?'Recommended':usual===1?'Personal #1':'Alternative';
    const rank=node('small','0'+(index+1)+'  /  '+(general?(index?'Alternative':'Top pick'):position));
    title.append(rank,node('h3',hero.name));
    const img=portrait(hero);img.loading='eager';
    art.append(title,img);card.append(art);
    const copy=node('div','','copy');
    copy.dataset.title=(index===0?'Top pick':position)+' · '+hero.name;
    if(!general){
      const line=node('div','','stats');
      line.append(node('span','Hero Coach #'+usual),node('span',fmt(item.stats.games_played)+(item.stats.games_played===1?' game':' games')));
      copy.append(line);
      if(level!=='supported'||item.smallerSample){
        const label=item.early?'Early sample':item.smallerSample?'Smaller sample':level==='limited'?'Provisional':'Unassessed';
        copy.append(node('small',label,'warning'));
      }
    }
    if(match){
      const fit=node('div','','fit');
      fit.append(node('strong',match.label,match.weight>=4?'good':''),node('span',match.reason||''));
      copy.append(fit,node('p',item.adjustment?.side?.tip||match.tip));
      if(item.adjustment?.enemy)copy.append(node('p',item.adjustment.enemy.tip,'enemyTip'));
      if(match.teamTip)copy.append(node('p','Team fit · '+match.teamTip,'teamTip'));
    }else{
      const strong=parts?.assessment?.areas;
      copy.append(node('p','Personal win rate · '+percent(winrate(item.stats))));
      if(strong?.length)copy.append(node('p',strong.length+' performance '+(strong.length===1?'area ahead':'areas ahead')+' of the hero benchmark.'));
    }
    if(item.adjustment)copy.append(adjustmentDetails(item));
    if(item.rates){
      const r=item.rates;
      const row=node('div','','delta');
      row.append(node('small','Population win rate · whole map'),node('div',percent(r.here)+' here · '+percent(r.usual)+' all maps'),node('small','Pick rate '+percent(r.pick)+' here · '+percent(r.usualPick)+' all maps'));
      copy.append(row);
    }
    card.append(copy);return card;
  }
  // On narrow screens show all three portraits at once. Selecting another
  // hero only changes which card is expanded. It never changes the ranking.
  let inspecting='',lastChoice='';
  function shortlist(picks,general){
    const row=byId('shortlist'),cards=byId('picks');
    const choice=[lastLink,general,account.player,picks[0]?.hero.key].join('|');
    const hadFocus=row.contains(document.activeElement);
    if(choice!==lastChoice||!picks.some(p=>p.hero.key===inspecting)){
      inspecting=picks[0]?.hero.key||'';
      byId('verdict').open=false;
    }
    lastChoice=choice;
    row.hidden=!mode||picks.length<2;
    row.replaceChildren();
    byId('results').classList.toggle('hasChoices',!row.hidden);
    function inspect(key){
      inspecting=key;
      mark('shortlist',key);
      Array.from(cards.children).forEach((el,i)=>el.classList.toggle('inspecting',picks[i].hero.key===key));
      byId('results').classList.toggle('alternative',key!==picks[0]?.hero.key);
    }
    if(!row.hidden){
      for(const [i,{hero}] of picks.entries()){
        const button=node('button');
        button.dataset.key=hero.key;
        button.setAttribute('aria-controls','picks');
        button.setAttribute('aria-label',(i===0?'Top pick':'Pick '+(i+1))+' · '+hero.name+' · Show details');
        button.append(portrait(hero),node('span',String(i+1)),node('strong',hero.name));
        button.onclick=()=>inspect(hero.key);
        row.append(button);
      }
    }
    inspect(inspecting);
    if(hadFocus)row.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  // A complete daily GitHub scan already compares every kit to the bundled
  // review. Avoid repeating the entire roster request on a cold profile.
  const checkKits=loadKits;
  loadKits=async()=>{
    const age=Date.now()-Date.parse(mapUpdates.checked);
    const verified=age>=0&&age<48*3600000&&!mapUpdates.changedKits.length&&
      !mapUpdates.unavailable.some(key=>key.startsWith('kit/'))&&
      catalog.every(h=>kitAssessment(h.key).reviewed);
    if(!verified)await checkKits();
  };
  let restoring=false;
  function draw(){
    const personalData=Object.keys(data).length>0;
    const general=!personalData&&generalRequested;
    const {needs,title,tip}=roundPlan(chosen,mode,section,side);
    byId(chosen?'mapTip':'subtitle').textContent=tip||(personalData?'Choose a map to see your top picks.':'Choose a map to get personal or general picks.');
    byId('modeOnly').textContent=personalData?'See mode picks':'Use mode only';
    const role=roleNames[selectedRole],label=chosen?.name||modeGuide[mode]?.[0];
    const waiting=personalData||general||restoring||busy?pickLoadingMessage(restoring,rateState):'';
    const prompt=!personalData&&!general&&!waiting;
    const list=byId('picks');
    let picks=[],explain='',heroes=[],others=[],decision;
    const matchContext={mode,side,section,format,enemies};
    const team=teamPlan(allies,needs,format,selectedRole);
    const lineup=byId('lineup');
    const opponents=catalog.filter(h=>enemies.includes(h.key)).map(h=>h.name);
    lineup.hidden=!team&&!opponents.length;
    lineup.textContent=[team?.summary?allies.length+(allies.length===1?' teammate · ':' teammates · ')+team.summary:'',opponents.length?'Against '+opponents.join(', '):''].filter(Boolean).join(' · ');
    // Render empty pick lists on every pending path, including a change
    // of profile or map while an older request is still in flight.
    byId('mystery').hidden=!waiting;
    byId('reason').hidden=!!waiting||prompt;
    list.setAttribute('aria-busy',String(!!waiting));
    if(waiting||prompt){
      if(waiting){
        lineup.hidden=true;
        lineup.textContent='';
      }
      byId('cautionHeroes').replaceChildren();
      byId('cautionReason').textContent='';
    }else if(general){
      heroes=catalog.filter(h=>h.role===selectedRole);
      picks=generalPicks(selectedRole,needs,allies,chosen?.key,pair,matchContext);
      explain=picks.length?'Based on '+(chosen?'map':'mode')+' fit and match settings. No personal stats used.':
        'No available heroes fit this setup. Try a different role or check your team.';
    }else{
      const pool=eligiblePicks(selectedRole);
      heroes=pool.map(p=>p.hero);
      const result=mapOrder(pool,selectedRole,needs,pair,allies,chosen?.key,matchContext);
      picks=result.picks;
      others=result.others;
      decision=result.decision;
      const lead=picks[0]?.hero.name;
      if(!picks.length)explain=pool.length?'Teammates have taken all your eligible picks. Check the team or choose another role.':'No eligible '+role+' picks for this profile. Try another role or check hidden heroes in Hero Coach.';
      else if(result.changed){
        const winner=picks[0];
        const base=result.lead;
        const factors={strategy:winner.match.teamTip?'team fit':winner.match.reason.toLowerCase(),
          side:(sideLabels[side]||'Side')+' tasks',opinion:'guide and player advice',enemy:'enemy matchups',
          win:'the map win-rate trend',pick:'the map pick-rate trend'};
        const edge=k=>(winner.adjustment.components[k]||0)-(base.adjustment.components[k]||0);
        const best=Object.keys(factors).sort((a,b)=>edge(b)-edge(a))[0];
        explain=lead+' moves from #'+winner.usual+' to #1 ahead of '+base.hero.name+'. '+
          (best==='strategy'&&!winner.match.teamTip?'The advantage is '+factors[best]+'.':'The biggest difference comes from '+factors[best]+'.');
      }
      else if(picks[0].usual>1)explain=pool[0].hero.name+' is already on your team. '+lead+' is your strongest available pick.';
      else if(result.conflict)explain='The map rates and ability fit disagree. Keeping '+lead+' first.';
      else if(!needs)explain='Your usual Hero Coach order. Choose a map or mode to check the fit.';
      else if(picks[0].level!=='supported')explain=lead+' stays first until there’s enough personal evidence for a switch.';
      else if(picks[0].match.weight<4){
        const alternative=picks.slice(1).find(p=>p.level==='supported'&&p.match.weight>=4);
        explain=lead+' stays first on your personal results. '+(alternative?'Consider '+alternative.hero.name+' for '+alternative.match.reason.toLowerCase()+'.':picks[0].match.reviewed?'The map favours '+fitNames[needs.split(' ')[0]].toLowerCase()+'.':'The hero’s abilities are under review.');
      }
      else explain=lead+' is your usual #1 and fits this '+(chosen?'map':'mode')+' for '+picks[0].match.reason.toLowerCase()+'.';
    }
    showHealth(picks);
    const heading=byId('resultsTitle');
    heading.textContent=prompt?'No profile loaded':general?'General picks':waiting?role+' picks':
      !chosen&&label?label+' · '+role:'Your '+role+' picks';
    byId('pickHeader').classList.toggle('prompt',prompt);
    const hint=byId('pickHint');
    hint.hidden=!prompt;
    hint.textContent=prompt?'Load a public profile to rank '+role+' heroes for '+label+' using your stats.':'';
    byId('showGeneral').hidden=!prompt;
    if(chosen)heading.setAttribute('aria-label',[heading.textContent,chosen.name,title].filter(Boolean).join(' · '));
    else heading.removeAttribute('aria-label');
    byId('context').hidden=!personalData||!!waiting;
    byId('context').textContent=title||(chosen&&hasSides(mode)?'Both sides':chosen?'Map advice':mode?'Mode advice':'Hero Coach');
    byId('cta').hidden=personalData||!!waiting;
    byId('verdict').hidden=!decision;
    byId('why').textContent=decision?'Why '+picks[0].hero.name+'?':'';
    byId('confidence').textContent=decision?.label||'';
    byId('confidence').dataset.level=decision?.label||'';
    byId('comparison').textContent=decision?.text||'';
    byId('explain').textContent=waiting||prompt?'':(chosen?.provisional?'New map · using mode priorities. ':'')+explain;
    showExtraFit(others);
    list.replaceChildren(...picks.map((item,i)=>pickCard(item,i,general)));
    shortlist(picks,general);
    showCautions(heroes,needs,picks);
    byId('results').hidden=prompt&&!needs;
    const info=byId('rates');
    info.hidden=prompt||(!waiting&&!chosen&&general);
    if(waiting||prompt){
      if(info.textContent!==waiting)info.textContent=waiting;
      return;
    }
    info.textContent=info.hidden?'':mapBenchmarkLabel(selectedRole);
    if(!info.hidden&&format==='6v6')info.textContent+=' · 6v6 team uses standard benchmarks';
    if(chosen){
      const rated=picks.filter(p=>p.rates);
      const state=!rated.length?'Map rates unavailable. These picks use the other available evidence.':
        (rated.length<picks.length?'Partial coverage. ':'')+(rated.some(p=>p.rates.limited)?'Match count or patch unverified. ':'')+'Population rates via OverFast.';
      info.textContent+=(hasSides(mode)?' · Whole map, both sides · ':' · Whole map · ')+state;
    }
  }
  const loadRates=createRateLoader(request,(status,value)=>{
    rateState=status;pair=value;
    if(status==='loading'||status==='ready'||status==='missing'){
      const open=new Set([...document.querySelectorAll('.calculation[open]')].map(d=>d.dataset.hero));
      draw();
      for(const d of document.querySelectorAll('.calculation'))d.open=open.has(d.dataset.hero);
    }
  });
  function update(){
    roundControls();
    mark('roles',selectedRole);mark('modes',mode);
    byId('clear').disabled=!mode;
    byId('player').textContent=hasAccount?displayTag():'Load profile';
    byId('lessAim').checked=personal;
    byId('lessAim').disabled=!Object.keys(data).length;
    byId('lessAim').parentNode.title=byId('lessAim').disabled?'Load a profile to use Less Aim':'Prefer less aim-intensive heroes when your results support the pick';
    renderProviders();
    byId('dataDetails').replaceChildren(...Object.entries(modes).map(([key,label])=>{
      const entry=data[key];
      const info=entry?[entry.source,Number.isFinite(entry.at)?date(entry.at):'Unknown retrieval time']:['No profile data'];
      return node('p',[label,...info,errors[key],careerErrors[key]].filter(Boolean).join(' · '));
    }));
    const base=metaURL(active,roleRank(selectedRole));
    loadRates(chosen&&(generalRequested||Object.keys(data).length)?{base,url:base+'&map='+chosen.key,baseline:metaEntry(selectedRole)}:null);
    draw();
  }
  render=renderAdvice=update;
  restore();
  try{personal=JSON.parse(localStorage.getItem(storageKey))?.personal===true;}catch{}
  const linked=globalThis.overwatchNav?.connect();
  restoring=hasAccount=linked||Object.keys(data).length>0;
  const setup=parseSetup(location.hash);
  if(linked&&setup)setup.aim=personal;
  if(setup)select(setup.mode,setup.map,setup);else {showMaps();render();}
  window.addEventListener('hashchange',()=>{
    const next=parseSetup(location.hash);
    if(next)select(next.mode,next.map,next);
    else if(!location.hash)select('');
  });
  restoring=false;
  if(hasAccount){
    if(Object.keys(data).length)queueReferences();
    void refresh();
  }
})();
