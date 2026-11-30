// Hero Coach application section: 03-advice-engine.js
function structuredCloneSafe(value){return JSON.parse(JSON.stringify(value));}
let heroKits = structuredCloneSafe(reviewedKits);
let kitsLoading = false;
let kitError = '';

// Traits describe kit requirements, not a ranking. Reworks invalidate the reviewed mapping.
const traitLabels={"aimed-shot":"precise individual shots",poke:"ranged pressure",tracking:"tracking",projectile:"projectile trajectories",burst:"burst weapons",spread:"weapon spread",melee:"melee attacks",area:"area pressure",brawl:"close-range combat",dive:"engaging",barrier:"barriers",control:"disruption",peel:"peeling for allies","ally-heal":"healing target selection",deploy:"deployable support",save:"saves",boost:"amplifying team pressure",air:"aerial movement",escape:"escape",sustain:"self-sustain",speed:"team tempo"};
const traitWeight=key=>['aimed-shot','tracking','projectile','burst','spread','melee'].includes(key)?3:['poke','brawl','area','dive','barrier'].includes(key)?2:1;
const kitSignature=kit=>kit?.abilities?.map(a=>a.name.trim().toLowerCase()+':'+a.description.replace(/\s+/g,' ').trim().toLowerCase()).sort().join('|');
function kitAssessment(key){
  const kit=heroKits[key],review=heroReview[key];
  if(!kit)return {aim:0,traits:[],note:"Kit data unavailable.",reviewed:false};
  if(review && kitSignature(kit)===kitSignature(reviewedKits[key]) && Date.now()-reviewedKits[key].at<90*86400000)
    return {aim:review[0],traits:review[1].split(','),note:review[2],reviewed:true};
  // New/reworked heroes are not assigned obsolete curated bonuses. Conservative primary-weapon inference only.
  const text=kit.abilities[0]?.description||'',traits=[];let aim=0;
  if(/melee|greatsword|frontal.cone/i.test(text)){traits.push('melee','brawl');aim=3;}
  if(/projectile|launcher/i.test(text))traits.push('projectile');
  if(/explosive|damage in an area|wide projectile/i.test(text)){traits.push('area');aim=Math.max(aim,2);}
  if(/rifle|sniper|accurate/i.test(text)){traits.push('aimed-shot','poke');aim=-2;}
  if(/heals? allies|heal an ally/i.test(text))traits.push('ally-heal');
  return {aim,traits:[...new Set(traits)],note:"New or changed kit: cautious automatic assessment based on the primary weapon; not yet manually reviewed.",reviewed:false};
}
function kitFeatures(key){return kitAssessment(key).traits.map(key=>({key,label:traitLabels[key]||key}));}
function kitSimilarity(source,target){
  const a=kitFeatures(source),b=kitFeatures(target),bkeys=new Set(b.map(x=>x.key)),shared=a.filter(x=>bkeys.has(x.key));
  const union=[...new Set([...a,...b].map(x=>x.key))],weight=shared.reduce((n,x)=>n+traitWeight(x.key),0);
  return {shared,value:union.length?weight/union.reduce((n,k)=>n+traitWeight(k),0):0,weight};
}
function transferSources(){
 return ['support','damage','tank'].flatMap(role=>recommendations(role)).filter(i=>played(i.stats)&&!ignoredHeroes.has(i.hero.key)&&kitFeatures(i.hero.key).length).map(i=>({hero:i.hero,stats:i.stats,meta:i.meta,assessment:performanceAssessment(i.hero),strength:Math.max(.5,1+performanceAssessment(i.hero).score)}));
}
function practiceCandidates(role){return candidates(role).filter(i=>i.fit.kind==='practice'&&!ignoredHeroes.has(i.hero.key)).sort((a,b)=>(b.stats?.time_played||0)-(a.stats?.time_played||0));}
function flexChoice(role){
  const shown=new Set(recommendations(role).map(x=>x.hero.key)),sources=transferSources(),choices=[];
  for(const item of candidates(role)){
    if(!item.fit.eligible||shown.has(item.hero.key)||ignoredHeroes.has(item.hero.key)||!heroKits[item.hero.key])continue;
    const n=played(item.stats)?item.stats.games_played:0,hours=hoursSignal(item.hero);
    // Discovery must not become a fourth established main. Poor heroes remain in a separate practice warning.
    // A familiar alternative can also be a fun fourth choice.
    let best=null;
    for(const source of sources){
      if(source.hero.key===item.hero.key)continue;
      const similarity=kitSimilarity(source.hero.key,item.hero.key);
      if(similarity.shared.length<2||similarity.weight<4)continue;
      const signal=Math.min(5,source.strength)*similarity.value*(source.hero.role===role?1:.5);
      if(!best||signal>best.signal)best={source,similarity,signal};
    }
    const part=scoreParts(item),assessment=kitAssessment(item.hero.key),comfort=personal?Math.max(0,assessment.aim):0;
    if(part.assessment.effect<-.25&&part.assessment.confidence>=.2)continue;
    if(!best||best.signal<.5)continue; // A flex suggestion must connect to this player's supported top three.
    const reason='transfer';
    const signal=best?.signal||0;
    choices.push({...item,...best,signal,reason,assessment,flexIndex:50+signal*2+part.peerAdjustment+part.comfort+(part.base-50)*.5+hours.novelty-part.uncertainty});
  }
  const transfer=choices.sort((a,b)=>b.flexIndex-a.flexIndex||a.hero.name.localeCompare(b.hero.name))[0];
  if(transfer)return transfer;
  // Always offer a fourth experiment when any unhidden hero remains. If the
  // profile has no comparable data, fall back to rank context and novelty;
  // if every option has a supported concern, label the least-poor one a challenge.
  const remaining=candidates(role).filter(i=>!shown.has(i.hero.key)&&!ignoredHeroes.has(i.hero.key));
  if(!remaining.length)return null;
  const eligible=remaining.filter(i=>i.fit.eligible),pool=eligible.length?eligible:remaining;
  return pool.map(item=>{
    const part=scoreParts(item),hours=hoursSignal(item.hero),assessment=kitAssessment(item.hero.key),risk=!item.fit.eligible;
    const aimFit=personal?Math.max(0,assessment.aim)*.5:0;
    return {...item,reason:risk?'challenge':'discovery',assessment,flexIndex:part.total+hours.novelty*2+aimFit-(risk?10:0)};
  }).sort((a,b)=>b.flexIndex-a.flexIndex||a.hero.name.localeCompare(b.hero.name))[0]||null;
}
function validKit(value){return value && Array.isArray(value.abilities)&&value.abilities.length>0&&value.abilities.every(a=>typeof a.name==='string'&&typeof a.description==='string')&&Number.isFinite(value.at)&&value.at<=Date.now();}
function restoreKits(value){for(const [key,kit] of Object.entries(value||{}))if(/^[a-z0-9-]+$/.test(key)&&validKit(kit)){if(!heroKits[key]||kit.at>heroKits[key].at)heroKits[key]=kit;}}
async function loadKits(token){
  if(kitsLoading)return;
  const needed=catalog.filter(hero=>!heroKits[hero.key]||Date.now()-heroKits[hero.key].at>=86400000);
  if(!needed.length)return;
  kitsLoading=true;kitError='';renderAdvice();let failures=0;
  try{
    for(const hero of needed){
      if(token!==generation)return;
      try{
        const result=await request('https://overfast-api.tekrop.fr/heroes/'+encodeURIComponent(hero.key)+'?locale=en-us');
        const entry={abilities:result.abilities,at:Date.now()};
        if(!validKit(entry))throw new Error("No usable hero description.");
        heroKits[hero.key]={abilities:entry.abilities.map(a=>({name:a.name,description:a.description})),at:entry.at};
      }catch(error){failures++;kitError="Some mechanics could not be refreshed. "+errorText(error);if(failures>=3)break;}
      // Respect the public endpoint's rate limit, including for the first full catalog load.
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }finally{kitsLoading=false;persist();if(token===generation)render();}
}

let playerPreferences = {}; // Legacy import compatibility only; never contributes to scoring.
function applyPreferences(value){
  if(!value || typeof value!=='object' || Array.isArray(value))return;
  playerPreferences=Object.fromEntries(Object.entries(value).filter(([key,item])=>/^[a-z0-9-]+$/.test(key)&&item&&[-1,0,1].includes(item.value)).map(([key,item])=>[key,{value:item.value,note:typeof item.note==='string'?item.note.slice(0,500):''}]));
}
function preference(hero){if(!personal)return null;const a=kitAssessment(hero);return a.aim?[a.aim,"Less aim: "+a.note+" This is a playstyle preference, not a measured aim score."]:null;}

function evidence(hero) {
  return Object.entries(data).map(([mode,entry])=>({mode,stats:entry.stats.heroes[hero]})).filter(x=>played(x.stats));
}
function modeConflict(hero) {
  const rows=evidence(hero);
  // Continuous disagreement measure. No fixed pass/fail threshold or mode suppression.
  return rows.length===2 ? Math.abs(winrate(rows[0].stats)-winrate(rows[1].stats)) : null;
}
// Role-aware coaching guards, not fabricated population/rank benchmarks.
function combatEvidence(hero){
  const rows=Object.entries(data).map(([mode,entry])=>{
    const stats=entry.stats.heroes[hero];if(!stats)return null;
    const raw=career[mode]?.stats?.[hero];
    const eliminations=Number.isFinite(stats.total?.eliminations)?stats.total.eliminations:raw?.combat?.eliminations;
    const deaths=Number.isFinite(stats.total?.deaths)?stats.total.deaths:raw?.combat?.deaths;
    if(!Number.isFinite(eliminations)||!Number.isFinite(deaths)||eliminations<0||deaths<0)return null;
    return {mode,eliminations,deaths,time:stats.time_played||0,games:stats.games_played||0};
  }).filter(Boolean);
  const result=rows.reduce((s,r)=>({eliminations:s.eliminations+r.eliminations,deaths:s.deaths+r.deaths,time:s.time+r.time,games:s.games+r.games}),{eliminations:0,deaths:0,time:0,games:0});
  return {...result,rows,ratio:result.deaths>0?result.eliminations/result.deaths:null,adequate:result.deaths>=20 && (result.time>=3600||result.games>=10)};
}
function performanceRisk(hero,stats,meta){
 const measured=performanceAssessment(hero);if(measured.risk)return {kind:'metrics',reason:'Several relevant same-hero measurements are weak. '+measured.reason};
 const combat=combatEvidence(hero.key);
 if(hero.role==='damage'&&combat.adequate&&combat.ratio<1)return {kind:'combat',reason:'Deaths exceed eliminations in a substantial DPS sample. Review survival before making this a main; this is a coaching safeguard, not a rank standard.'};
 return null;
}
function suitability(hero,stats,meta){
 const risk=performanceRisk(hero,stats,meta);if(risk)return {eligible:false,reason:risk.reason,kind:'practice',risk};
 return {eligible:true,reason:played(stats)?'Personal fit uses same-hero metrics where comparisons are available. Missing comparisons remain provisional.':'Personal performance unknown; population context only.',kind:played(stats)?'candidate':'sample'};
}

// Use explicit API fields. Missing metrics remain null, never zero.
function careerMetric(hero,category,key) {
  const rows=Object.values(career).map(e=>e.stats?.[hero]).filter(s=>s?.game?.time_played>0 && Number.isFinite(s[category]?.[key]));
  const t=rows.reduce((a,s)=>a+s.game.time_played,0);
  return t ? rows.reduce((a,s)=>a+s[category][key]*s.game.time_played,0)/t : null;
}
const roleCriteria = {
  support:{title:"Support contribution",text:"Healing, offensive pressure, finishing blows, survival and hero-specific utility together form the support profile. This includes saves, assists, amplification and disruption where measured by the source. High healing alone does not prove strong overall contribution.",fields:[['Healing done','healing_done','healing'],['Hero damage','hero_damage_done'],['Final blows','final_blows'],['Deaths ↓','deaths','deaths'],['Assists','assists','assists']]},
  damage:{title:"DPS contribution",text:"Hero damage, finishing blows, eliminations, survival and offensive utility together form the DPS profile. High damage without finishing blows does not prove effective pressure. Aim stats depend on the weapon and measurement context.",fields:[['Hero damage','hero_damage_done'],['Final blows','final_blows'],['Eliminations','eliminations','eliminations'],['Deaths ↓','deaths','deaths']]},
  tank:{title:"Tank contribution",text:"Survival, pressure on heroes, finishing blows, available damage mitigation and utility together form the tank profile. Blocked damage and objective time alone do not prove good space control or protection. Assessing that timing requires replay footage.",fields:[['Hero damage','hero_damage_done'],['Final blows','final_blows'],['Deaths ↓','deaths','deaths'],['Mitigation','damage_mitigated'],['Objective contest time (sec)','objective_contest_time']]}
};
function mitigationMetric(key){
  const samples=[];
  for(const entry of Object.values(career)){
    const hero=entry.stats?.[key],time=hero?.game?.time_played;if(!(time>0))continue;
    let value=null;
    for(const group of ['average','combat','assists','hero_specific'])for(const name of ['damage_mitigated','damage_mitigation','mitigation']){
      const rate=hero[group]?.[name+'_avg_per_10_min'],total=hero[group]?.[name];
      if(value===null&&Number.isFinite(rate))value=rate;
      if(value===null&&Number.isFinite(total))value=total*600/time;
    }
    if(value!==null)samples.push({value,time});
  }
  const time=samples.reduce((n,s)=>n+s.time,0);return time?samples.reduce((n,s)=>n+s.value*s.time,0)/time:null;
}
function heroMetrics(hero) {
  const result=[],criteria=roleCriteria[hero.role];
  for(const [label,field,fallback] of criteria?.fields||[]){
    const key=field+'_avg_per_10_min';let value=field==='damage_mitigated'?mitigationMetric(hero.key):careerMetric(hero.key,'average',key);
    if(value===null)value=careerMetric(hero.key,'hero_specific',key);
    if(value===null&&field==='objective_contest_time')value=careerMetric(hero.key,'average','obj_contest_time_avg_per_10_min');
    if(value===null && fallback){const v=combinedHero(hero.key)?.average?.[fallback];if(Number.isFinite(v))value=v;}
    if(field==='damage_mitigated'&&value===null)continue;
    result.push({label:label+' / 10 min',value,key,core:true});
  }
  let environmental=careerMetric(hero.key,'combat','environmental_kills_avg_per_10_min');
  if(environmental===null){const samples=Object.values(career).map(e=>e.stats?.[hero.key]).filter(s=>s?.game?.time_played>0&&Number.isFinite(s.combat?.environmental_kills));const seconds=samples.reduce((a,s)=>a+s.game.time_played,0);if(seconds)environmental=600*samples.reduce((a,s)=>a+s.combat.environmental_kills,0)/seconds;}
  if(environmental!==null)result.push({label:'Environmental kills / 10 min',value:environmental,key:'environmental_kills_avg_per_10_min',core:true});
  const keys=new Set(Object.values(career).flatMap(e=>Object.keys(e.stats?.[hero.key]?.hero_specific||{})));
  for(const key of [...keys].sort())if(key.endsWith('_avg_per_10_min') && !/self_healing|best|most_in/.test(key)){
    const value=careerMetric(hero.key,'hero_specific',key);if(value!==null)result.push({label:key.replace(/_avg_per_10_min$/,'').replaceAll('_',' ')+' / 10 min',value,key,core:false});
  }
  return result;
}
function contribution(hero) {
  const metrics=heroMetrics(hero),criteria=roleCriteria[hero.role];
  let text=criteria?.text||"Hero-specific contribution.";
  text+=" Accuracy is not compared across weapons. Damage and healing per 10 minutes describe output, but damage to tanks and overhealing do not prove decisive impact. Environmental kills are valuable but already included in eliminations; no double bonus. High healing does not automatically offset low utility or frequent deaths.";
  text+=" There are no official rank standards for these output stats. Reference comparisons show checked public profiles and their limitations; same-hero comparisons form the primary performance signal, adjusted for sample quality.";
  if(hero.role==='tank'&&mitigationMetric(hero.key)===null)text+=" Mitigation is missing from the public source; shield damage blocked is not automatically the same measurement.";
  if(!metrics.some(m=>Number.isFinite(m.value)))text+=" Measurements are not yet available.";
  return {title:criteria?.title||"Hero contribution",text,metrics};
}

function candidates(role) {
  return catalog.filter(hero => hero.role === role).map(hero => {
    const stats = combinedHero(hero.key);
    const meta = metaFor(hero.key,role);
    return {hero,stats,meta,target:targetFor(hero.key),fit:suitability(hero,stats,meta)};
  });
}
function populationContext(row,rows,role){
 if(!Number.isFinite(row?.winrate))return null;
 const roleKeys=new Set(catalog.filter(h=>h.role===role).map(h=>h.key));
 const picks=(rows||[]).filter(r=>roleKeys.has(r.hero)&&Number.isFinite(r.pickrate)&&r.pickrate>0).map(r=>r.pickrate).sort((a,b)=>a-b);
 const mid=Math.floor(picks.length/2),median=picks.length?(picks.length%2?picks[mid]:(picks[mid-1]+picks[mid])/2):null;
 const ratio=picks.length>=3&&Number.isFinite(row.pickrate)&&row.pickrate>=0&&median>0?row.pickrate/median:null;
 // Pick share is not a match count or statistical confidence interval.
 // Only temper positive win-rate outliers; rarity must not hide poor results.
 const presence=ratio===null?1:.75+.25*Math.min(1,ratio);
 const win=row.winrate-50,winContext=win>0?win*presence:win;
 const viable=Math.max(0,Math.min(1,(row.winrate-48)/4));
 const popularity=ratio===null||ratio<=1?0:.75*Math.min(1,Math.log2(ratio))*viable;
 const bans=0; // Ban rates describe availability and frustration as well as strength; display only.
 return {score:50+winContext+popularity+bans,winrate:row.winrate,presence,popularity,bans,ratio};
}
function metaSampleSize(row){
 for(const key of ['sample_size','sample_count','match_count','matches','games_played','total_games','games'])if(Number.isFinite(row?.[key])&&row[key]>0)return row[key];
 return null;
}
function metaPatchId(row,entry){
 const value=row?.patch_id??row?.patch??row?.season_id??entry?.patch_id??entry?.patch??entry?.season_id;
 return value===undefined||value===null||value===''?null:String(value);
}
function metaDisclosure(role){
 const entry=metaEntry(role),rows=entry?.rows||[],hasSample=rows.some(row=>metaSampleSize(row)!==null),patches=[...new Set(rows.map(row=>metaPatchId(row,entry)).filter(Boolean))];
 return 'Meta source: OverFast rank win/pick rates; '+(hasSample?'a per-hero sample count is available and confidence-adjusted.':'no match denominator is supplied, so confidence is conservatively reduced.')+' '+(patches.length?'Source patch label: '+patches.join(', ')+'. Rank targets are combined only when their labels match.':'No patch ID is supplied; patch alignment cannot be verified.')+' Meta contribution stays capped and directional.';
}
function metaQuality(row,entry){
 if(!row||!entry||!Number.isFinite(entry.at))return {confidence:0,sampleSize:null,patchId:null,age:Infinity};
 const age=Math.max(0,Date.now()-entry.at),freshness=Math.max(0,1-age/(72*3600000)),sampleSize=metaSampleSize(row),patchId=metaPatchId(row,entry);
 // OverFast's documented hero aggregate exposes rates but no denominator or patch ID.
 // Missing provenance is treated conservatively; never invent a sample size or patch match.
 const sampleConfidence=sampleSize===null ? .5 : sampleSize/(sampleSize+500),patchConfidence=patchId?1:.8;
 return {confidence:freshness*sampleConfidence*patchConfidence,sampleSize,patchId,age};
}
function adjustedMetaContext(context,row,entry){
 if(!context)return null;
 const quality=metaQuality(row,entry);
 return {...context,score:50+(context.score-50)*quality.confidence,quality};
}
function metaScoreDetail(item){
 const role=item.hero.role,currentEntry=metaEntry(role),current=adjustedMetaContext(populationContext(item.meta,currentEntry?.rows,role),item.meta,currentEntry);
 if(!current)return {score:null,confidence:0,source:'unavailable'};
 const targetEntry=usableMeta(metaCache[metaKey('competitive',goalFor(role))]),targetCandidate=adjustedMetaContext(populationContext(item.target,targetEntry?.rows,role),item.target,targetEntry);
 const patchMismatch=Boolean(targetCandidate?.quality.patchId&&current.quality.patchId&&targetCandidate.quality.patchId!==current.quality.patchId),target=patchMismatch?null:targetCandidate;
 const goalWeight=target?model.goalWeight:0;
 const confidence=current.quality.confidence*(1-goalWeight/100)+(target?.quality.confidence||0)*goalWeight/100;
 return {score:current.score*(1-goalWeight/100)+(target?.score||current.score)*goalWeight/100,confidence,current:current.quality,target:target?.quality||null,patchMismatch,source:'OverFast rank aggregate'};
}
function metaScore(item) {
 return metaScoreDetail(item).score;
}

const endpoint = mode => "https://overfast-api.tekrop.fr/players/" + encodeURIComponent(account.player) + "/stats/summary?platform=" + account.platform + "&gamemode=" + mode;
