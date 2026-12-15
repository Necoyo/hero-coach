// The same profile pipeline drives both pages. Only the view and startup differ.
function setAccount(next){ switchCoachProfile(next); }
(() => {
  const roleNames={support:'Support',damage:'DPS',tank:'Tank'};
  const search=byId('search'),matches=byId('matches'),dialog=byId('profiles');
  let chosen=null,mode='',hasAccount=false,rateState='idle',pair=null,expanded=false;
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
  const gallery=byId('gallery');
  const featured=['suravasa','kings-row','watchpoint-gibraltar','ilios','colosseo','new-junk-city'];
  const ordered=[...featured.map(k=>mapGuide.find(m=>m.key===k)),...mapGuide.filter(m=>!featured.includes(m.key))];
  for(const [index,m] of ordered.entries()){
    const b=node('button','','tile');
    b.append(mapImage(m),node('span',modeGuide[m.mode][0]),node('strong',m.name));
    b.hidden=index>=featured.length;
    b.onclick=()=>{select(m.mode,m);byId('resultsTitle').focus({preventScroll:true});byId('results').scrollIntoView({block:'nearest'});};
    gallery.append(b);
  }
  byId('resultsTitle').tabIndex=-1;
  byId('more').onclick=()=>{
    expanded=!expanded;
    for(const b of [...gallery.children].slice(featured.length))b.hidden=!expanded;
    byId('more').textContent=expanded?'Show fewer maps':'View all '+mapGuide.length+' maps';
    byId('more').setAttribute('aria-expanded',String(expanded));
    if(expanded)gallery.children[featured.length].focus({preventScroll:true});
    else byId('browse').scrollIntoView({block:'nearest'});
  };
  byId('more').textContent='View all '+mapGuide.length+' maps';
  group('roles',roleNames,key=>{selectedRole=key;render();});
  group('modes',Object.fromEntries(Object.entries(modeGuide).map(([k,v])=>[k,v[0]])),key=>select(key));
  byId('clear').onclick=()=>select('');
  byId('lessAim').onchange=()=>{
    personal=byId('lessAim').checked;
    if(hasAccount)persist();
    render();
  };
  function select(key,m=null){
    mode=key;chosen=m;hideMenu();
    byId('panorama').src=m?.image||'../assets/images/gibraltar-desktop.jpg';
    byId('place').hidden=!m;
    byId('placeName').textContent=m?.name||'';
    byId('country').textContent=m?.location||'';
    byId('subtitle').textContent=m?.tip||modeGuide[mode]?.[1]||'Find the right hero for your next match.';
    render();
  }
  byId('panorama').onerror=function(){if(this.src.startsWith('https://overfast-api.'))this.removeAttribute('src');};

  let options=[],cursor=-1;
  function hideMenu(){
    matches.hidden=true;search.setAttribute('aria-expanded','false');
    search.removeAttribute('aria-activedescendant');search.value=chosen?.name||'';cursor=-1;
  }
  function moveTo(i){
    if(!options.length)return;
    cursor=(i+options.length)%options.length;
    for(const el of matches.children)el.setAttribute('aria-selected',String(el===matches.children[cursor]));
    const active=matches.children[cursor];
    search.setAttribute('aria-activedescendant',active.id);active.scrollIntoView({block:'nearest'});
  }
  function showMenu(q){
    options=mapSearch(q);
    matches.replaceChildren();cursor=-1;search.removeAttribute('aria-activedescendant');
    for(const [i,m] of options.entries()){
      const option=node('div','','option');
      option.id='map-'+m.key;option.setAttribute('role','option');option.setAttribute('aria-selected','false');
      option.append(node('strong',m.name),node('small',modeGuide[m.mode][0]));
      option.onpointerdown=e=>{if(e.pointerType==='mouse')e.preventDefault();};
      option.onclick=()=>{select(m.mode,m);search.blur();};
      matches.append(option);
    }
    if(!options.length)matches.append(node('p','No maps found. Try a mode or country.'));
    matches.hidden=false;matches.scrollTop=0;search.setAttribute('aria-expanded','true');
  }
  search.onfocus=()=>{search.select();showMenu('');};
  search.onclick=()=>{if(matches.hidden)showMenu('');};
  search.oninput=()=>showMenu(search.value);
  search.onkeydown=e=>{
    if(e.key==='Escape'){e.preventDefault();hideMenu();}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();if(matches.hidden)showMenu('');
      moveTo(e.key==='ArrowDown'?cursor+1:cursor<0?options.length-1:cursor-1);
    }
    if(e.key==='Enter'&&!matches.hidden){
      e.preventDefault();const m=options[Math.max(0,cursor)];
      if(m)select(m.mode,m);
    }
    if(e.key==='Tab')hideMenu();
  };
  byId('openList').onclick=()=>{search.focus();showMenu('');search.select();};
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search')&&!matches.hidden)hideMenu();});
  document.addEventListener('focusin',e=>{if(!e.target.closest('.search')&&!matches.hidden)hideMenu();});

  function load(next){
    hasAccount=true;dialog.close();
    void refresh({nextAccount:next});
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
  byId('profileButton').onclick=byId('cta').onclick=byId('reconnect').onclick=showProfiles;
  byId('close').onclick=()=>dialog.close();
  byId('accountForm').onsubmit=e=>{
    e.preventDefault();
    load({player:byId('tag').value.trim().replace(/#(\d+)$/,'-$1'),platform:byId('platform').value,region:byId('region').value});
  };
  byId('profileProvider').onchange=()=>{profileProvider=byId('profileProvider').value;if(hasAccount)persist();};
  byId('refresh').onclick=()=>load(account);

  function pickCard(item,index,general){
    const {hero,usual,match,parts,level}=item;
    const card=node('article','','pick'+(!general&&!index?' first':''));
    const art=node('div','','art'),title=node('div','','identity');
    const position=general?'Example':index===0?'Top pick':'Alternative';
    const rank=node('small',general?roleNames[selectedRole]:('0'+(index+1)+'  /  '+position));
    title.append(rank,node('h3',hero.name));
    const img=portrait(hero);img.loading='eager';
    art.append(title,img);card.append(art);
    const copy=node('div','','copy');
    if(!general){
      const line=node('div','','stats');
      line.append(node('span','Usual #'+usual),node('span','Coach index '+(Number.isFinite(parts?.total)?parts.total.toFixed(1):'—')));
      copy.append(line);
      if(level!=='supported'||item.smallerSample){
        const label=item.early?'Early sample':item.smallerSample?'Smaller sample':level==='limited'?'Provisional':'Unassessed';
        copy.append(node('small',label+' · '+fmt(item.stats.games_played)+' games','warning'));
      }
    }
    if(match){
      const fit=node('div','','fit');
      fit.append(node('strong',match.label,match.weight>=4?'good':''),node('span',match.reason||''));
      copy.append(fit,node('p',match.tip));
    }else{
      const strong=parts?.assessment?.areas;
      copy.append(node('p',fmt(item.stats.games_played)+' games · '+percent(winrate(item.stats))+' wins'));
      if(strong?.length)copy.append(node('p',strong.length+' performance '+(strong.length===1?'area ahead':'areas ahead')+' of the hero benchmark.'));
    }
    if(item.rates){
      const r=item.rates;
      const row=node('div','','delta');
      row.append(node('small','Population win rate'),node('div',percent(r.here)+' here · '+percent(r.usual)+' all maps'),node('small',percent(r.pick)+' pick rate here'));
      copy.append(row);
    }
    card.append(copy);return card;
  }
  function draw(){
    const personalData=Object.keys(data).length>0;
    const general=!personalData;
    const needs=chosen?.needs||modeGuide[mode]?.[2];
    const role=roleNames[selectedRole],label=chosen?.name||modeGuide[mode]?.[0];
    const intro=general&&!needs;
    const list=byId('picks');
    let picks=[],explain='';
    if(general){
      if(needs){
        picks=generalPicks(selectedRole,needs);
        for(const p of picks)p.rates=compareRates(p.hero.key,pair);
      }
      explain=busy?'Loading '+displayTag()+'… Showing general guidance for now.':
        needs?'General suggestions for '+role+'. Load a profile to rank heroes you play.':'Browse maps or load your Hero Coach profile for personal picks.';
    }else{
      const pool=eligiblePicks(selectedRole);
      const result=mapOrder(pool,selectedRole,needs,pair);
      picks=result.picks;
      const lead=picks[0]?.hero.name;
      if(!picks.length)explain='No eligible '+role+' picks for this profile. Try another role or check hidden heroes in Hero Coach.';
      else if(result.changed)explain=lead+' moves up from #'+picks[0].usual+'. You perform similarly on '+lead+' and '+pool[0].hero.name+'. '+picks[0].match.reason+' gives '+lead+' the edge here.';
      else if(result.conflict)explain='The map rates and ability fit disagree. Keeping '+lead+' first.';
      else if(!needs)explain='Your usual Hero Coach order. Choose a map or mode to check the fit.';
      else if(picks[0].level!=='supported')explain='Keeping your usual order until there’s enough evidence for a switch.';
      else if(picks.slice(1).some(p=>p.match.weight>picks[0].match.weight))explain='Your results favour '+lead+' enough to keep the top spot despite a better fit elsewhere.';
      else explain=lead+' stays your top '+role+' pick here.';
      if(busy||referencePending.has([account.player.toLowerCase(),account.platform].join('|')))explain+=' Updating comparisons…';
    }
    byId('resultsTitle').textContent=intro?'Choose a map':label?label+' · '+role:'Your '+role+' picks';
    byId('context').hidden=general;
    byId('context').textContent=chosen?'Map advice':mode?'Mode advice':'Hero Coach';
    byId('cta').hidden=!general||busy;
    byId('explain').textContent=explain;
    list.replaceChildren(...picks.map((item,i)=>pickCard(item,i,general)));
    byId('browse').hidden=!intro;
    const info=byId('rates');info.hidden=!chosen;
    if(chosen){
      const rated=picks.filter(p=>p.rates);
      const state=rateState==='loading'?'Checking map rates…':!rated.length?'Map rates unavailable. Using ability fit only.':
        (rated.length<picks.length?'Partial coverage. ':'')+(rated.some(p=>p.rates.limited)?'Match count or patch unverified. ':'')+'Population rates via OverFast.';
      info.textContent=metaLabel(selectedRole)+' · '+state;
    }
  }
  const loadRates=createRateLoader(request,(status,value)=>{
    rateState=status;pair=value;
    if(status==='ready'||status==='missing')draw();
  });
  function update(){
    mark('roles',selectedRole);mark('modes',mode);
    byId('clear').disabled=!mode;
    byId('player').textContent=hasAccount?displayTag():'Load profile';
    byId('lessAim').checked=personal;
    byId('lessAim').disabled=!Object.keys(data).length;
    byId('lessAim').parentNode.title=byId('lessAim').disabled?'Load a profile to use Less Aim':'Prefer less aim-intensive heroes when your results support the pick';
    if(dialog.open)renderProviders();
    const base=metaURL(active,roleRank(selectedRole));
    loadRates(chosen?{base,url:base+'&map='+chosen.key,baseline:metaEntry(selectedRole)}:null);
    draw();
  }
  render=renderAdvice=update;
  restore();
  hasAccount=Object.keys(data).length>0;
  try{personal=JSON.parse(localStorage.getItem(storageKey))?.personal===true;}catch{}
  render();
  if(hasAccount){
    queueReferences();
    void refresh();
  }
})();
