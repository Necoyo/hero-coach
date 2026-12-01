// Hero Coach application section: 08-progress-tracking.js
function applyChristmas(){document.body?.classList.toggle('christmas',christmas);byId('christmasToggle').setAttribute('aria-checked',String(christmas));byId('christmasToggle').textContent="Toggle Christmas Mode";byId('christmasToggle').title="Christmas: "+(christmas?"on":"off");}
byId('christmasToggle').onclick=()=>{christmas=!christmas;applyChristmas();};

function metricCounterSnapshot(mode,key){
 const raw=career[mode]?.stats?.[key],entry=data[mode];
 if(!raw||career[mode].at<data[mode]?.at||careerErrors[mode]||errors[mode]||!Number.isFinite(raw.game?.time_played)||raw.game.time_played<=0)return null;
 const source=career[mode].source||'OverFast';
 if(mode==='competitive'&&!Number.isInteger(entry?.stats?._season??profile?.competitive?.[account.platform]?.season))return null;
 if(source!==entry?.source)return null;
 const take=(...v)=>v.find(x=>Number.isFinite(x)&&x>=0)??null;
 const values={healing:take(raw.assists?.healing_done),damage:take(raw.combat?.hero_damage_done),deaths:take(raw.combat?.deaths),finals:take(raw.combat?.final_blows),assists:take(raw.assists?.assists),mitigation:take(raw.combat?.damage_mitigated,raw.hero_specific?.damage_mitigated)};
 // Preserve explicit utility counters for inspection, never turn accuracy or rates into totals.
 for(const [k,v]of Object.entries(raw.hero_specific||{}))if(usefulUtility(k+'_avg_per_10_min')&&Number.isFinite(v)&&v>=0){
  const canonical=HeroCoachReference.canonicalRateKey(k+'_avg_per_10_min').replace(/_avg_per_10_min$/,'');
  if(k===canonical||values['utility:'+canonical]===undefined)values['utility:'+canonical]=v;
 }
 return {source,season:mode==='competitive'?(entry.stats._season??profile?.competitive?.[account.platform]?.season??null):null,time:raw.game.time_played,values};
}

function recentMetricTrend(hero){
 const list=(progressHistory[accountKey()]||[]).filter(s=>s.at<=Date.now()&&s.at>=Date.now()-14*86400000),last=list.at(-1);
 const empty={score:0,ready:false,metrics:[],minutes:0,intervals:0,reason:'Tracking starts with comparable metric snapshots saved in this browser. Missing totals are not reconstructed from rounded averages.'};
 if(!last)return empty;
 const combined={},observations=new Set();let observedSeconds=0,intervals=0;
 for(const mode of Object.keys(modes)){
  const end=last.modes[mode]?.heroes[hero.key]?.metric;if(!end||!end.values||!Number.isFinite(end.time))continue;
  // All required counters must move together within the same source/season segment.
  let base=end,changes=0;const markers=[];
  for(let i=list.length-2;i>=0;i--){
   const prior=list[i].modes[mode]?.heroes[hero.key]?.metric;
   if(!prior||prior.source!==end.source||prior.season!==end.season||!Number.isFinite(prior.time)||prior.time>base.time||!prior.values)break;
   const keys=Object.keys(end.values).filter(k=>Number.isFinite(end.values[k]));
   if(keys.some(k=>!Number.isFinite(prior.values[k])||prior.values[k]<0||prior.values[k]>base.values[k]))break;
   if(prior.time===base.time){if(keys.some(k=>prior.values[k]!==base.values[k]))break;continue;}
   changes++;markers.push(list[i+1].at);base=prior;
  }
  const elapsed=end.time-base.time;if(base.time<7200||elapsed<600||!changes)continue;
  observedSeconds+=elapsed;for(const at of markers)observations.add(at);intervals=observations.size;
  for(const [key,value]of Object.entries(end.values)){
   const before=base.values[key];if(!Number.isFinite(value)||!Number.isFinite(before)||value<before)continue;
   const v=combined[key]||(combined[key]={recentTotal:0,time:0,priorWeighted:0,segments:0});
   v.recentTotal+=value-before;v.time+=elapsed;v.priorWeighted+=(before*600/base.time)*elapsed;v.segments++;
  }
 }
 const metrics=Object.entries(combined).map(([key,v])=>({key,recent:v.recentTotal*600/v.time,previous:v.priorWeighted/v.time,minutes:v.time/60}));
 const by=Object.fromEntries(metrics.map(m=>[m.key,m]));
 const required=hero.role==='support'?['deaths','healing']:['deaths','damage','finals'];
 const impact=hero.role==='support'?['damage','finals','assists'].filter(k=>by[k]):['finals'];
 const coverage=required.every(k=>by[k])&&impact.length>0;
 const describe=metrics.filter(m=>['deaths','healing','damage'].includes(m.key)).map(m=>(m.key==='deaths'?'Deaths':m.key==='healing'?'Healing':'Damage')+' '+fmt(m.previous)+' → '+fmt(m.recent)+' / 10 min').join(' · ');
 const minutes=observedSeconds/60;
 if(!coverage)return {...empty,metrics,minutes,intervals,reason:describe?describe+'. Required contribution totals are incomplete; no trend score.':empty.reason};
 const change=k=>{const m=by[k];return Math.max(-1,Math.min(1,(m.recent-m.previous)/Math.max(m.previous,1)/.3))*(k==='deaths'?-1:1);};
 const weights=performanceWeights(hero);
 const available=Object.entries(weights).filter(([k,w])=>w>0&&by[k]);
 if(weights.finishing&&by.finals)available.push(['finals',weights.finishing]);
 const utilities=Object.keys(by).filter(k=>k.startsWith('utility:')&&usefulUtility(k.slice(8)+'_avg_per_10_min'));
 for(const key of utilities)available.push([key,weights.utility/utilities.length]);
 const weight=available.reduce((sum,[,w])=>sum+w,0);
 const effect=available.reduce((sum,[k,w])=>{
  const delta=change(k);
  return sum+w*Math.max(-1,delta-.5*Math.max(0,-delta-.4));
 },0)/weight;
 const ready=minutes>=30&&intervals>=2;
 const strength=Math.min(1,intervals/3)*minutes/(minutes+60);
 const score=ready?6*effect*strength:0;
 return {score,ready,metrics,minutes,intervals,reason:describe+'. '+(ready?'Recent observed play versus your earlier same-hero baseline. Improvement is not proof of rank readiness.':'Early observation; scoring starts after 30 minutes across at least two advancing intervals.')};
}
