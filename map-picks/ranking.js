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
  if(!guide||!reviewedHero(key))return {weight:0,label:'Kit under review',tip:'The current abilities need a fresh review.',reviewed:false};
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
  if(reviewState.latest&&Math.min(pair.map.at,pair.all.at)<Date.parse(reviewState.latest))return null;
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
  const relevant=sourceRecords(mapKey,hero,records).filter(([, , ,scope])=>!scope||
    ((!scope[0]||scope[0]===side)&&(scope.length===1||scope.slice(1).includes(section))));
  const active=relevant.filter(([id])=>!awaitingReview(mapKey,hero,id));
  const pending=relevant.length-active.length;
  const opinions=uniqueOpinions(active);
  const votes=opinions.filter(([,weight])=>weight!==0);
  const mixed=votes.some(([,weight])=>weight===null)||
    (votes.some(([,weight])=>weight>0)&&votes.some(([,weight])=>weight<0));
  const value=mixed?0:bounded(votes.reduce((n,[,weight])=>n+weight,0));
  return {value,opinions,pending,mixed,publicTrend,masterTrend,appearances,count:votes.length};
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
  const enemy=enemyFit(hero.key,context?.enemies);
  const responseWeight=enemy?.duels.length ? .05 : 0;
  const components={strategy:5*(mapWeights.strategy-(side?sideWeight:0)-responseWeight)*strategy,
    ...(enemy?{enemy:5*responseWeight*enemy.value}:{}),
    ...(side?{side:5*sideWeight*side.value}:{}),opinion:held?0:5*mapWeights.opinion*evidence.value,
    win:5*mapWeights.win*win,pick:5*mapWeights.pick*pick};
  const sum=Object.values(components).reduce((total,x)=>total+x,0);
  const points=Number(Math.max(-3,Math.min(3,sum)).toFixed(4));
  return {points,components,evidence,side,enemy,held,capped:Math.abs(sum)>3};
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
  const team=teamPlan(allies,needs,context?.format,role);
  const list=pool.map((item,index)=>({...item,usual:index+1}))
    .filter(item=>!allies.includes(item.hero.key));
  const lead=list[0],available=list.slice();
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
  const result={picks,lead,bestFit,others,changed:picks[0]!==lead,conflict:conflict&&picks[0]===lead};
  if(needs&&picks.length)result.decision=explainPick(result,available,role,needs);
  return result;
}
// Compare every viable first-slot challenger to the same personal leader.
// The nearest competitor can differ from second place after later rounds.
function explainPick({lead,picks,changed,conflict},available,role,needs){
  const first=picks[0],name=first.hero.name;
  const conditional=text=>({label:'Situational',text});
  if(!first.adjustment||first.level!=='supported'||first.early||first.smallerSample)
    return conditional(!first.match.reviewed?'The current kit needs review.':'More games would make this comparison stronger.');
  if(conflict)return conditional('The population trend vetoed a switch between close personal picks.');
  const challengers=[];
  for(const other of available.slice(1)){
    const gap=personalGap(role,lead,other);
    if(!Number.isFinite(gap)||gap>3||other.match.weight<Math.max(4,lead.match.weight)||rateConflict(lead.rates,other.rates))continue;
    challengers.push({other,gap,gain:other.adjustment.points-lead.adjustment.points-gap});
  }
  challengers.sort((a,b)=>b.gain-a.gain);
  const main=challengers.find(c=>c.other===first);
  const next=challengers.find(c=>c.other!==first);
  const rival=changed?lead:next?.other||available[1];
  if(!rival)return conditional(name+' is your only available pick for this role.');
  const gap=changed?main.gap:personalGap(role,lead,rival);
  const other=rival.hero.name;
  if(!Number.isFinite(gap)){
    if(rival.level!=='supported')return conditional('There are too few reliable results for '+other+' to challenge '+name+'.');
    if(!rival.adjustment)return conditional(other+' is awaiting an ability review.');
    if(compareLessAim(lead.aimFit,rival.aimFit))return conditional('Less Aim favours '+name+' over '+other+'.');
    if(Math.abs(lead.band-rival.band)>1)return conditional(name+' stays ahead of '+other+' because your results are more than one performance band apart.');
    if(role==='tank'&&lead.tankCore&&rival.tankCore){
      const metric=rival.tankCore.survivalGap>lead.tankCore.survivalGap?'survivability':
        rival.tankCore.gaps>lead.tankCore.gaps?'overall tank performance':'impact';
      return conditional('Your '+metric+' gives '+name+' a protected lead over '+other+'.');
    }
    return conditional('There isn’t enough comparable performance data to switch from '+name+' to '+other+'.');
  }
  const margin=changed?main.gain-Math.max(0,next?.gain||0):next?-next.gain:Infinity;
  const advantage=needs.split(' ').find(t=>heroGuide[first.hero.key][0].split(' ').includes(t)&&
    !heroGuide[rival.hero.key][0].split(' ').includes(t));
  const fields={strategy:advantage?fitNames[advantage].toLowerCase():first.match.teamTip?'team fit':'map fit',
    side:first.adjustment.side?sideLabels[first.adjustment.side.side]+' fit':'side fit',
    enemy:'enemy matchups',opinion:'guides and players',win:'map win rate',pick:'map pick rate'};
  const delta=k=>(first.adjustment.components[k]||0)-(rival.adjustment.components[k]||0);
  const factor=Object.keys(fields).sort((a,b)=>delta(b)-delta(a))[0];
  const strength=delta(factor)>.005?fields[factor]:'overall fit';
  const difference=first.adjustment.points-rival.adjustment.points;
  let text;
  if(changed)text=name+' gains '+difference.toFixed(2)+' adjustment points over '+rival.hero.name+
    ', enough to cover a '+gap.toFixed(2)+' personal gap. Biggest advantage · '+strength+'.';
  else if(gap>3)text='Your '+gap.toFixed(2)+' point lead over '+rival.hero.name+' exceeds the 3-point switch limit.';
  else if(!next&&rival.match.weight<Math.max(4,first.match.weight)){
    const focus=fitNames[needs.split(' ')[0]].toLowerCase();
    text=rival.match.weight<4?other+' misses the main priority here, '+focus+'.':
      name+' covers more of this setup’s priorities than '+other+(advantage?', especially '+fitNames[advantage].toLowerCase():'')+'.';
  }
  else if(!next)return conditional('The map win trend for '+other+' does not support a switch from '+name+'.');
  else if(difference<0)text=rival.hero.name+' gains '+(-difference).toFixed(2)+' here but needs more than '+(gap+.1).toFixed(2)+' to pass '+name+'.';
  else text=(gap<.005?'Your personal comparison is tied with '+other:name+' leads '+other+' by '+gap.toFixed(2)+' on personal performance')+
    (difference>.005?'. '+name+' gains '+difference.toFixed(2)+' here, mainly from '+strength+'.':'. Their map adjustments are tied.');
  if(changed&&next?.gain>0&&margin<.5)text+=' '+next.other.hero.name+' trails by '+margin.toFixed(2)+' points.';
  if(first.match.weight<4||first.adjustment.evidence.pending||first.adjustment.evidence.mixed||!first.rates||!rival.rates)
    return conditional(text);
  return {label:margin<.5?'Close call':'Clear favourite',text};
}
function generalPicks(role,needs,allies=[],mapKey='',pair=null,context){
  const team=teamPlan(allies,needs,context?.format,role);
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

function pickLoadingMessage(restoring,rateState){
  if(restoring||busy)return 'Checking your profile…';
  const key=[account.player.toLowerCase(),account.platform].join('|');
  if(referencePending.has(key)||pendingMeta.has(metaKey(active,roleRank(selectedRole))))return 'Checking your hero comparisons…';
  if(kitsLoading||catalogRequest)return 'Checking hero abilities…';
  if(rateState==='loading')return 'Checking map rates…';
  return '';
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
