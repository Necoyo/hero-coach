// Ordered priorities for standard objectives. Section names on payload routes
// describe progress along the route, independent of which team owns the cart.
// Stage references and maintenance notes are in README.md.
const objectives={
  'antarctic-peninsula':{'Drilling Rig':'hold close high',Icebreaker:'close high hold',Anomaly:'move close hold'},
  busan:{Downtown:'high range move',Sanctuary:'range hold move','MEKA Base':'close hold high'},
  ilios:{Well:'hold move close',Lighthouse:'close hold speed',Ruins:'range high move'},
  'lijiang-tower':{'Control Center':'close hold speed',Garden:'hold move high','Night Market':'speed close hold'},
  nepal:{Village:'high close move',Shrine:'range move hold',Sanctum:'hold close range'},
  oasis:{'City Center':'move high speed',Gardens:'high hold range',University:'close hold speed'},
  samoa:{Beach:'move high close',Downtown:'high close hold',Volcano:'hold range move'},
  aatlis:{Station:'move high speed',Garden:'range move hold','Town Center':'hold close speed',Bazaar:'close hold move',Resort:'high move range'},
  'new-junk-city':{Arena:'close hold speed','The Ducts':'hold close move',Refinery:'move high hold',Junkyard:'high hold move','Bomb Flats':'range move close'},
  suravasa:{Market:'close hold speed',Garden:'range move high',Palace:'hold close move',Temple:'speed hold close',Ruins:'move range high'}
};
const routeGuide={
  // Approach, middle, final stretch. Hybrid begins with the capture point.
  'blizzard-world':['hold high speed','high range move','close hold speed'],
  'circuit-royal':['range high move','high range hold','close hold move'],
  dorado:['high move range','high hold move','close high hold'],
  eichenwalde:['hold speed close','high range move','close hold speed'],
  grimsvotn:['range high move','high move hold','hold close high'],
  havana:['range high move','close high hold','range hold high'],
  hollywood:['hold high close','high range move','close hold high'],
  junkertown:['range move high','high hold range','close high hold'],
  'kings-row':['hold close speed','close speed hold','high hold close'],
  midtown:['hold high speed','high range move','close hold high'],
  'neon-junction':['high hold speed','move high range','hold close high'],
  numbani:['high move range','move high close','hold range high'],
  paraiso:['high range speed','high move close','close hold high'],
  rialto:['range hold high','high range move','hold close speed'],
  'route-66':['high range move','range high hold','close hold speed'],
  'shambali-monastery':['high range move','hold close high','range high hold'],
  'watchpoint-gibraltar':['high range move','high move hold','hold high close'],
  // Push is symmetric. These refer to the current position of the robot.
  colosseo:['range move high','high hold move','close speed hold'],
  esperanca:['high move range','move high hold','speed close hold'],
  'new-queen-street':['move close high','high hold range','close speed move'],
  runasapi:['move high close','high range hold','speed hold close']
};
function mapSections(map){
  if(!map)return {};
  if(objectives[map.key])return objectives[map.key];
  const route=routeGuide[map.key];
  if(!route)return {};
  const labels=map.mode==='push'?['Centre','Checkpoint','Final push']:
    [map.mode==='hybrid'?'Capture point':'First stretch','Second stretch','Final stretch'];
  return Object.fromEntries(labels.map((label,i)=>[label,route[i]]));
}
function hasSides(mode){return ['escort','hybrid'].includes(mode);}
const sideLabels={attack:'Attack',defense:'Defense'};
// The same terrain poses different tasks for each team. Use the first two
// distinct tasks in route order, so a choke never counts twice.
const sideTasks={
  attack:{
    lane:'Pressure long sightlines',dive:'Challenge high ground',
    cross:'Help allies cross a choke',breach:'Push through a corner'
  },
  defense:{
    watch:'Cover long sightlines',perch:'Hold an elevated angle',
    deny:'Deny the entrance',peel:'Protect nearby allies'
  }
};
const routeTasks={
  attack:{range:'lane',high:'dive',hold:'cross',speed:'cross',move:'breach',close:'breach'},
  defense:{range:'watch',high:'perch',hold:'deny',speed:'deny',move:'peel',close:'peel'}
};
function sidePlan(mode,needs,side){
  if(!hasSides(mode)||!Object.hasOwn(sideLabels,side))return null;
  const tasks=[...new Set(needs.split(' ').map(need=>routeTasks[side][need]))].slice(0,2);
  if(tasks.length!==2||tasks.includes(undefined))return null;
  return {side,tasks};
}
const focusTips={
  speed:'Move through the entrance together before the other team can regroup.',
  move:'Keep a quick route back to your team as the fight shifts.',
  high:'Take the overlooking ledge before contesting the objective.',
  hold:'Control the entrances and leave room for your team to regroup.',
  range:'Cover the longer approaches from a safe angle.',
  close:'Use nearby cover to bring the fight into close range.'
};
function roundPlan(map,mode,section,side){
  const area=mapSections(map)[section];
  const base=area||map?.needs||modeGuide[mode]?.[2];
  if(!base)return {};
  const priorities=base.split(' ');
  let title=area?section:'';
  if(hasSides(mode)&&Object.hasOwn(sideLabels,side)){
    // Choose the first job for this side while retaining the terrain. A
    // long approach still rewards range on Attack, even on a moving cart.
    const [first,second]=priorities;
    const focus=side==='attack'?
      ({close:'speed',hold:'speed',high:'high',range:'range',move:'move',speed:'speed'})[first]:
      ({close:'hold',hold:'hold',high:second==='hold'?'hold':'range',range:'range',move:'hold',speed:'hold'})[first];
    const backup=side==='attack'?'move':'hold';
    const needs=[...new Set([focus,...priorities,backup])].slice(0,3).join(' ');
    const plan=sidePlan(mode,needs,side);
    title=[sideLabels[side],title].filter(Boolean).join(' · ');
    const tip=plan.tasks.map(task=>sideTasks[side][task]).join(' · ');
    return {needs,title,tip};
  }
  return {needs:base,title,tip:area?focusTips[priorities[0]]:map?.tip||modeGuide[mode][1]};
}

// The team signal can only help an already strong fit. It never changes
// evidence, hides a weakness or makes the same hero available twice.
function squad(keys){
  return catalog.filter(h=>keys.includes(h.key)&&reviewedHero(h.key)).map(h=>({
    ...h,skills:kitAssessment(h.key).traits,traits:heroGuide[h.key][0].split(' ')
  }));
}
function teamPlan(keys,needs,format='5v5',role){
  const allies=squad(keys);
  if(!allies.length||!needs)return null;
  const count=t=>allies.filter(h=>h.traits.includes(t)).length;
  const priorities=needs.split(' ');
  // Count each teammate once. A dive hero often also has the brawl tag.
  const groups={Dive:[],Brawl:[],Poke:[]};
  for(const h of allies){
    const type=h.skills.includes('dive')?'Dive':h.skills.includes('brawl')?'Brawl':
      h.skills.includes('poke')&&h.traits.includes('range')?'Poke':null;
    if(type)groups[type].push(h);
  }
  const styles=Object.keys(groups).sort((a,b)=>groups[b].length-groups[a].length);
  const style=groups[styles[0]].length>=2&&groups[styles[0]].length>groups[styles[1]].length?styles[0]:'';
  const descriptions={
    speed:'Help close-range allies reach the fight together.',
    move:'Keep up as your team switches angles.',
    high:'Join the push onto high ground.',
    hold:'Cover the objective when teammates move out to take angles.',
    range:'Cover the longer lane while your teammates play closer.',
    close:'Stay near the point when your teammates need space.'
  };
  const missing=priorities.find(t=>!count(t));
  let trait=missing;
  if(count('close')>=2&&!count('speed')&&priorities.includes('speed'))trait='speed';
  else if(style==='Dive'&&priorities.includes('move'))trait='move';
  else if(style==='Poke'&&!count('hold')&&priorities.includes('hold'))trait='hold';
  else if(!trait&&count('move')>=2&&priorities.includes('move'))trait='move';
  else if(!trait)trait=priorities.find(t=>count(t)<2)||priorities[0];
  const partner=format==='6v6'&&role==='tank'&&allies.find(h=>h.role==='tank');
  if(partner&&missing)trait=missing;
  const overlap=priorities.find(t=>count(t)>=2&&t!==trait);
  const names=style?groups[style].map(h=>h.name).slice(0,2).join(' + '):'';
  const tip=(partner?'Alongside '+partner.name+', '+descriptions[trait][0].toLowerCase()+descriptions[trait].slice(1):descriptions[trait]);
  const summary=[style?style+' · '+names:partner?'Tank partner · '+partner.name:'Team fit',
    overlap?fitNames[overlap]+' already covered':'',(count(trait)?'Coordinate':'Add')+' '+fitNames[trait].toLowerCase()].filter(Boolean).join(' · ');
  return {style,trait,tip,summary,overlap};
}
function teamFit(key,needs,plan){
  const match=fitFor(key,needs);
  if(plan&&match.reviewed&&heroGuide[key][0].split(' ').includes(plan.trait)){
    match.teamTip=plan.tip;
    if(match.weight>=4)match.weight+=1;
  }
  return match;
}
// Estimate responses to observed pressure. One enemy gets one vote, even if
// their kit has several tags. Never infer a counter win rate from a trait.
function enemyFit(key,keys){
  if(!keys?.length||!reviewedHero(key))return null;
  const traits=heroGuide[key][0].split(' '),skills=kitAssessment(key).traits;
  const responds=(...tags)=>tags.some(t=>skills.includes(t));
  const duels=[];
  for(const enemy of squad(keys)){
    const has=t=>enemy.skills.includes(t);
    const add=(answer,tip,warning)=>duels.push({name:enemy.name,answer,tip:answer?tip:warning});
    if(has('dive'))add(responds('peel','save','control','escape'),
      'Keep a defensive ability ready for the dive.','Stay near help when they dive.');
    else if(has('air')&&enemy.role==='damage')add(traits.includes('range')&&responds('aimed-shot','tracking','burst'),
      'Use your range to pressure them in the air.','Use overhead cover and watch the aerial angle.');
    else if(has('poke')&&enemy.traits.includes('range'))add(traits.includes('range')||responds('barrier','dive'),
      'Contest the long angle or deny their line of sight.','Cross open lanes from cover to cover.');
    else if(has('brawl'))add(responds('control','peel','area')||traits.includes('range'),
      'Pressure the approach before they get close.','Keep a retreat path when they close the gap.');
  }
  if(!duels.length)return null;
  const value=duels.filter(d=>d.answer).length/duels.length;
  const example=duels.find(d=>d.answer===(value>=.5))||duels[0];
  return {value,tip:example.name+' · '+example.tip,duels};
}
function difficultPicks(pool,needs,excluded){
  if(!needs)return [];
  const [priority]=needs.split(' ');
  return pool.filter(h=>!excluded.has(h.key)&&!ignoredHeroes.has(h.key))
    .filter(h=>{const fit=fitFor(h.key,needs);return fit.reviewed&&fit.weight===0;})
    .slice(0,3).map(hero=>({hero,strength:fitNames[heroGuide[hero.key][0].split(' ')[0]],priority:fitNames[priority]}));
}

const defaultFormat='5v5';
function teammateLimit(format){return format==='6v6'?5:4;}

// A portable link holds game choices only. Never put a BattleTag, imported
// profile, hidden picks or scores in a URL.
function setupFragment(map,mode,role,side,section,allies,aim,format=defaultFormat,enemies=[]){
  if(!mode)return '';
  const q=new URLSearchParams();
  if(map)q.set('map',map.key);else q.set('mode',mode);
  q.set('role',role);
  if(side)q.set('side',side);
  if(section)q.set('area',section);
  if(format==='6v6')q.set('format',format);
  if(allies.length)q.set('team',allies.slice(0,teammateLimit(format)).join(','));
  if(enemies.length)q.set('enemies',enemies.slice(0,teammateLimit(format)+1).join(','));
  if(aim)q.set('aim','1');
  return '#'+q;
}
function parseSetup(hash){
  const q=new URLSearchParams(hash.replace(/^#/,''));
  const map=mapGuide.find(m=>m.key===q.get('map'))||null;
  const mode=map?.mode||q.get('mode');
  if(!Object.hasOwn(modeGuide,mode))return null;
  const role=['support','damage','tank'].includes(q.get('role'))?q.get('role'):'support';
  // Links shared before the spelling change still resolve to the same side.
  const requested=q.get('side')==='defence'?'defense':q.get('side');
  const side=hasSides(mode)&&Object.hasOwn(sideLabels,requested)?requested:'';
  const area=q.get('area');
  const section=Object.hasOwn(mapSections(map),area)?area:'';
  const format=q.get('format')==='6v6'?'6v6':defaultFormat;
  const allies=[...new Set((q.get('team')||'').split(','))].filter(k=>catalog.some(h=>h.key===k)).slice(0,teammateLimit(format));
  const enemies=[...new Set((q.get('enemies')||'').split(','))].filter(k=>catalog.some(h=>h.key===k)).slice(0,teammateLimit(format)+1);
  return {map,mode,role,side,section,format,allies,enemies,aim:q.get('aim')==='1'};
}

