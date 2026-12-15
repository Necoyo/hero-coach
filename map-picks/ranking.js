// Strengths in priority order, independent of the Hero Coach score.
const fitNames={speed:'Team movement',move:'Fast rotations',high:'High ground',hold:'Area control',close:'Close fights',range:'Long sightlines'};
const tradeoffs={
  speed:'You’ll need another way to speed up the whole team.',
  move:'Leave early to keep up when the fight moves.',
  high:'Plan a route to the high ground before the fight.',
  hold:'Watch a side entrance while allies hold the main one.',
  close:'Keep an escape route open when the fight gets tight.',
  range:'Use cover to shorten the distance across open lanes.'
};
function fitFor(key,needs) {
  const guide=heroGuide[key];
  if(!guide||!kitAssessment(key).reviewed)return {weight:0,label:'Kit under review',tip:'The current abilities need a fresh review.',reviewed:false};
  const traits=guide[0].split(' ');
  const priorities=needs.split(' ');
  const matches=priorities.filter(trait=>traits.includes(trait));
  const weight=priorities.reduce((n,trait,i)=>n+(traits.includes(trait)?[4,2,1][i]:0),0);
  return {weight,label:weight>=4?'Strong fit':weight?'Useful fit':'Situational',reviewed:true,
    reason:fitNames[matches[0]]||fitNames[traits[0]],
    tip:weight?guide[1]:tradeoffs[priorities[0]]+' '+guide[1]};
}
const rateLifetime=3600000;
function freshRates(entry,now=Date.now()){
  return entry&&entry.at<=now&&now-entry.at<rateLifetime&&validMeta(entry.rows);
}
function compareRates(key,pair,now=Date.now()){
  if(!pair||!freshRates(pair.map,now)||!freshRates(pair.all,now))return null;
  const here=pair.map.rows.find(r=>r.hero===key),usual=pair.all.rows.find(r=>r.hero===key);
  if(!here||!usual)return null;
  const patch=metaPatchId(here,pair.map),base=metaPatchId(usual,pair.all);
  if(patch!==base)return null;
  const sizes=[metaSampleSize(here),metaSampleSize(usual)];
  if(sizes.some(n=>n!==null&&n<100))return null;
  return {here:here.winrate,usual:usual.winrate,delta:here.winrate-usual.winrate,pick:here.pickrate,
    limited:!patch||sizes.includes(null)};
}
function rateConflict(lead,other){
  // A rate alone cannot earn a promotion. Without a denominator or patch,
  // only a pronounced contrary signal can veto a change between close picks.
  if(!lead||!other)return false;
  const margin=lead.limited||other.limited?3:2;
  return other.delta<=-margin/2 && lead.delta-other.delta>=margin;
}
function mapBenchmarkLabel(role){
  const label=metaLabel(role)+' benchmark';
  if(rankOverrides[role]!=='auto')return label+' · manual selection';
  return benchmarkRank(profile,account.platform,role).source==='default'
    ?label+' · rank unavailable (default)':label;
}

// Map Picks has a wider, bounded comparison window than Hero Coach. Never
// add the allowance to a player's score or compare against a promoted hero.
function canPromote(role,lead,item){
  if(lead.level!=='supported'||item.level!=='supported'||!lead.match?.reviewed||!item.match?.reviewed)return false;
  const edge=item.match.weight-lead.match.weight;
  if(item.match.weight<4||edge<2||compareLessAim(lead.aimFit,item.aimFit))return false;
  const allowance=Math.min(2.5,.5+.5*edge);
  if(role==='support')return lead.peerOrder-item.peerOrder<=allowance;

  // A neighbouring performance band costs half a point. Preserve Tank
  // survival and contribution safeguards even when the map fit is perfect.
  const bands=Math.abs(lead.band-item.band);
  if(bands>1)return false;
  if(role==='tank'){
    const a=lead.tankCore,b=item.tankCore;
    if(!a||!b||b.gaps>a.gaps||b.survivalGap>a.survivalGap||a.impactBand-b.impactBand>1)return false;
  }
  return Math.max(0,lead.closeIndex-item.closeIndex)+.5*bands<=allowance;
}
function mapOrder(pool,role,needs,pair,allies=[]){
  const team=teamPlan(allies,needs);
  const list=pool.map((item,index)=>({...item,usual:index+1,
    match:needs?teamFit(item.hero.key,needs,team):null,rates:compareRates(item.hero.key,pair)}))
    .filter(item=>!allies.includes(item.hero.key));
  const lead=list[0];
  let winner=lead,bestFit=null,conflict=false;
  // Coach order breaks equal fits. A failed comparison rules out only that
  // candidate. The ability highlight is independent of promotion eligibility.
  for(const item of list){
    if(item.level!=='supported'||!item.match?.reviewed||item.match.weight<4)continue;
    if(!bestFit||item.match.weight>bestFit.match.weight)bestFit=item;
    if(item===lead||!canPromote(role,lead,item))continue;
    if(rateConflict(lead.rates,item.rates)){conflict=true;continue;}
    if(item.match.weight>winner.match.weight)winner=item;
  }
  if(winner!==lead)list.unshift(...list.splice(list.indexOf(winner),1));
  return {picks:list.slice(0,3),lead,bestFit,changed:winner!==lead,conflict:conflict&&winner===lead};
}
function generalPicks(role,needs,allies=[]){
  const team=teamPlan(allies,needs);
  return catalog.filter(hero=>hero.role===role&&!ignoredHeroes.has(hero.key)&&!allies.includes(hero.key))
    .map(hero=>({hero,match:teamFit(hero.key,needs,team)}))
    .filter(x=>x.match.reviewed&&x.match.weight)
    .sort((a,b)=>b.match.weight-a.match.weight||a.hero.name.localeCompare(b.hero.name)).slice(0,3);
}

function mapSearch(query){
  const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  const q=normalize(query);
  const aliases={control:'point',hybrid:'payload capture',escort:'payload',flashpoint:'point',push:'robot'};
  return mapGuide.filter(m=>[m.name,m.location,m.mode,aliases[m.mode]].some(s=>normalize(s).includes(q)));
}

// Per-tab cache. A map request never writes to the all-map benchmark cache.
function createRateLoader(fetchJSON,report){
  const cache=new Map();
  let current,controller,timer,expires;
  function select(selection){
    if(current===selection?.url)return;
    clearTimeout(timer);
    clearTimeout(expires);
    controller?.abort();
    current=selection?.url;
    if(!selection){report('idle');return;}
    const {url,base,baseline}=selection;
    function ready(pair){
      const until=Math.min(pair.map.at,pair.all.at)+rateLifetime-Date.now();
      if(until<=0){report('missing');return;}
      cache.set(url,pair);
      expires=setTimeout(()=>{current=null;select(selection);},until);
      report('ready',pair);
    }
    const saved=cache.get(url);
    if(freshRates(saved?.map)&&freshRates(saved?.all)){ready(saved);return;}
    controller=new AbortController();
    const {signal}=controller;
    report('loading');
    timer=setTimeout(async()=>{
      try{
        const get=async endpoint=>{
          const rows=await fetchJSON(endpoint,signal);
          if(!validMeta(rows))throw Error('Missing hero rates');
          return {rows,at:Date.now()};
        };
        const all=freshRates(baseline)?baseline:await get(base);
        if(signal.aborted)return;
        const map=await get(url);
        if(!signal.aborted)ready({map,all});
      }catch{if(!signal.aborted)report('missing');}
    },350);
  }
  return select;
}
