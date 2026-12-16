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
  return {here:here.winrate,usual:usual.winrate,delta:here.winrate-usual.winrate,pick:here.pickrate,usualPick:usual.pickrate,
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

// No source can take another source's budget. A missing measurement contributes zero.
const mapWeights={strategy:.4,opinion:.25,win:.2,pick:.15};
// Reserve ten percentage points of ability fit for the selected side.
const sideWeight=.1;
function sideFit(key,mapKey,needs,context){
  const entry=sideGuide[key];
  if(!entry||!context?.side)return null;
  const mode=mapKey?mapGuide.find(m=>m.key===mapKey)?.mode:context.mode;
  const plan=sidePlan(mode,needs,context.side);
  if(!plan)return null;
  const index=plan.side==='attack'?0:1;
  const traits=entry[index].split(' ');
  const matches=plan.tasks.filter(task=>traits.includes(task));
  return {...plan,matches,value:matches.length-1,tip:entry[index+2]};
}
const bounded=value=>Math.max(-1,Math.min(1,value));
function mapEvidence(mapKey,hero,{side='',section=''}={}){
  const [publicTrend,masterTrend,appearances,...records]=mapResearch[mapKey]?.[hero]||[0,0,0];
  // Whole-map and Both selections do not inherit advice for a single point or side.
  const opinions=records.filter(([, , ,scope])=>!scope||
    ((!scope[0]||scope[0]===side)&&(scope.length===1||scope.slice(1).includes(section))));
  const votes=opinions.filter(([,weight])=>weight!==0);
  const mixed=votes.some(([,weight])=>weight===null)||
    (votes.some(([,weight])=>weight>0)&&votes.some(([,weight])=>weight<0));
  const value=mixed?0:bounded(votes.reduce((n,[,weight])=>n+weight,0));
  return {value,opinions,mixed,publicTrend,masterTrend,appearances,count:votes.length};
}
function mapAdjustment(item,mapKey,needs,context){
  const {match,rates,hero}=item;
  if(!match?.reviewed)return null;
  const evidence=mapEvidence(mapKey,hero.key,context);
  const side=sideFit(hero.key,mapKey,needs,context);
  // A single favourable recommendation needs corroboration when no priority matches.
  const held=match.weight===0&&evidence.value>0&&evidence.count===1;
  // Two priorities in mode-only advice, three on a map. Team help can
  // improve a strong fit by one step, but never lift it past the ceiling.
  const ceiling=needs.split(' ').length===2?6:7;
  const strategy=match.weight>=4?Math.min(1,.5+.5*(match.weight-4)/(ceiling-4)):match.weight/3-1;
  const reliability=!rates?0:rates.limited ? .5 : 1;
  const win=rates?bounded(rates.delta/5)*reliability:0;
  // Smooth small rates before comparing them. Doubling a tiny pick rate
  // should not earn the same credit as doubling a well-established one.
  const pick=rates?bounded(Math.log2((1+rates.pick)/(1+rates.usualPick)))*reliability:0;
  // An average signal of +/-0.30 gives +/-1.5 points, reaching the
  // maximum at +/-0.60. Side tasks replace part of the strategy budget.
  const components={strategy:5*(mapWeights.strategy-(side?sideWeight:0))*strategy,
    ...(side?{side:5*sideWeight*side.value}:{}),opinion:held?0:5*mapWeights.opinion*evidence.value,
    win:5*mapWeights.win*win,pick:5*mapWeights.pick*pick};
  const sum=Object.values(components).reduce((total,x)=>total+x,0);
  const points=Number(Math.max(-3,Math.min(3,sum)).toFixed(4));
  return {points,components,evidence,side,held,capped:Math.abs(sum)>3};
}

// Compare with the personal leader for this slot, never a chain of
// promoted challengers. Keep the underlying Coach order and scores intact.
function personalGap(role,lead,item){
  if(lead.level!=='supported'||item.level!=='supported'||!lead.adjustment||!item.adjustment)return null;
  if(!Number.isFinite(lead.parts?.total)||!Number.isFinite(item.parts?.total))return null;
  if(compareLessAim(lead.aimFit,item.aimFit))return null;
  const indexGap=lead.parts.total-item.parts.total;
  if(role==='support')return Math.max(0,indexGap,lead.peerOrder-item.peerOrder);
  const bands=Math.abs(lead.band-item.band);
  if(bands>1)return null;
  if(role==='tank'){
    const a=lead.tankCore,b=item.tankCore;
    if(!a||!b||b.gaps>a.gaps||b.survivalGap>a.survivalGap||a.impactBand-b.impactBand>1)return null;
  }
  return Math.max(0,indexGap,lead.closeIndex-item.closeIndex)+.5*bands;
}
function mapOrder(pool,role,needs,pair,allies=[],mapKey='',context){
  const team=teamPlan(allies,needs);
  const list=pool.map((item,index)=>({...item,usual:index+1}))
    .filter(item=>!allies.includes(item.hero.key));
  const lead=list[0];
  for(const item of list){
    item.match=needs?teamFit(item.hero.key,needs,team):null;
    item.rates=needs?compareRates(item.hero.key,pair):null;
    item.adjustment=mapAdjustment(item,mapKey,needs,context);
  }
  const eligible=list.filter(x=>x.level==='supported'&&x.match?.reviewed&&x.match.weight>=4);
  const bestFit=eligible.reduce((best,x)=>!best||x.match.weight>best.match.weight?x:best,null);
  const picks=[];
  // A small margin avoids flips from rounding or tiny population changes.
  let conflict=false;
  while(list.length&&picks.length<3){
    const base=list[0];
    let best=base,margin=.1;
    for(const other of list.slice(1)){
      const gap=personalGap(role,base,other);
      if(!Number.isFinite(gap)||gap>3||other.match.weight<4||other.match.weight<base.match.weight)continue;
      const gain=other.adjustment.points-base.adjustment.points-gap;
      if(gain<=margin+1e-8)continue;
      if(rateConflict(base.rates,other.rates)){if(!picks.length)conflict=true;continue;}
      best=other; margin=gain;
    }
    picks.push(best);
    list.splice(list.indexOf(best),1);
  }
  const others=eligible.filter(x=>!picks.includes(x))
    .sort((a,b)=>b.adjustment.points-a.adjustment.points||a.usual-b.usual);
  return {picks,lead,bestFit,others,changed:picks[0]!==lead,conflict:conflict&&picks[0]===lead};
}
function generalPicks(role,needs,allies=[],mapKey='',pair=null,context){
  const team=teamPlan(allies,needs);
  return catalog.filter(hero=>hero.role===role&&!ignoredHeroes.has(hero.key)&&!allies.includes(hero.key))
    .map(hero=>{
      const item={hero,match:teamFit(hero.key,needs,team),rates:compareRates(hero.key,pair)};
      item.adjustment=mapAdjustment(item,mapKey,needs,context);
      return item;
    })
    .filter(x=>x.match.reviewed&&x.match.weight)
    .sort((a,b)=>b.match.weight-a.match.weight||b.adjustment.points-a.adjustment.points||
      a.hero.name.localeCompare(b.hero.name)).slice(0,3);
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
