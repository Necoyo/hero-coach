// Hero Coach application section: 03-advice-engine.js
function structuredCloneSafe(value){return JSON.parse(JSON.stringify(value));}
let heroKits = structuredCloneSafe(reviewedKits);
let kitsLoading = false;
let kitError = '';

// Traits describe kit requirements, not a ranking. Reworks invalidate the reviewed mapping.
const traitLabels={"aimed-shot":"precise individual shots",poke:"ranged pressure",tracking:"tracking",projectile:"projectile trajectories",burst:"burst weapons",spread:"weapon spread",melee:"melee attacks",area:"area pressure",brawl:"close-range combat",dive:"engaging",barrier:"barriers",control:"disruption",peel:"peeling for allies","ally-heal":"healing target selection",deploy:"deployable support",save:"saves",boost:"amplifying team pressure",air:"aerial movement",escape:"escape",sustain:"self-sustain",speed:"team tempo"};
const traitWeight=key=>['aimed-shot','tracking','projectile','burst','spread','melee'].includes(key)?3:['poke','brawl','area','dive','barrier'].includes(key)?2:1;
const kitSignature=kit=>kit?.abilities?.map(a=>[a.name,a.description].map(text=>text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ')||'').join(':')).sort().join('|');
const reviewedKitSignatures=Object.fromEntries(Object.entries(reviewedKits).map(([key,kit])=>[key,kitSignature(kit)]));
function kitAssessment(key){
  const kit=heroKits[key],review=heroReview[key];
  if(!kit)return {aim:0,traits:[],note:"Kit data unavailable.",reviewed:false};
  if(review && kitSignature(kit)===reviewedKitSignatures[key])
    return {aim:review[0],traits:review[1].split(','),note:review[2],reviewed:true};
  // A single ability can suggest shared traits. It cannot establish that the
  // rest of a changed or unreviewed kit is forgiving.
  const text=kit.abilities[0]?.description||'',traits=[];let aim=0;
  if(/melee|greatsword|frontal.cone/i.test(text))traits.push('melee','brawl');
  if(/projectile|launcher/i.test(text))traits.push('projectile');
  if(/explosive|damage in an area|wide projectile/i.test(text))traits.push('area');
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
 return ['support','damage','tank'].flatMap(role=>recommendations(role)).filter(i=>played(i.stats)&&!ignoredHeroes.has(i.hero.key)&&kitFeatures(i.hero.key).length)
  .map(i=>({...i,assessment:performanceAssessment(i.hero)}))
  .filter(i=>i.assessment.areas?.length&&i.assessment.effect>0)
  .map(i=>({...i,strength:1+i.assessment.score}));
}
function trialShortfall(item,assessment){
 const core=new Set(['deaths',item.hero.role==='support'?'healing':'damage']);
 if(item.hero.role==='tank')core.add('mitigation');
 if(item.hero.role==='damage'){core.add('finals');core.add('elims');}
 if(item.stats?.games_played>=5&&item.stats.time_played>=1800){
   const metric=assessment.rows.find(row=>core.has(row.key)&&row.n>=5&&row.effect<0&&meaningfulMetric(row)
     &&Math.abs(row.difference)>=.25*Math.abs(row.baseline));
   if(metric)return {reason:'metric',metric};
 }
 return assessment.risk||(assessment.effect<-.25&&assessment.confidence>=.2)?{reason:'performance'}:null;
}
function trialSelection(role){
  const shown=new Set(recommendations(role).map(x=>x.hero.key)),sources=transferSources(),choices=[];
  const excluded=[];
  for(const item of candidates(role)){
    if(shown.has(item.hero.key))continue;
    const reject=reason=>excluded.push({item,reason});
    if(ignoredHeroes.has(item.hero.key)){reject('ignored');continue;}
    if(!item.fit.eligible){reject('practice');continue;}
    if(!heroKits[item.hero.key]){reject('kit');continue;}
    const part=scoreParts(item),performance=part.assessment;
    const shortfall=trialShortfall(item,performance);
    if(shortfall){excluded.push({item,...shortfall});continue;}
    let best=null;
    for(const source of sources){
      if(source.hero.key===item.hero.key)continue;
      const similarity=kitSimilarity(source.hero.key,item.hero.key);
      if(similarity.shared.length<2||similarity.weight<4)continue;
      const signal=Math.min(5,source.strength)*similarity.value*(source.hero.role===role?1:.5);
      if(!best||signal>best.signal)best={source,similarity,signal};
    }
    const assessment=kitAssessment(item.hero.key),hours=hoursSignal(item.hero);
    const transfer=best&&best.signal>=.5?best:null;
    const hasStrength=performance.areas?.length>0&&performance.effect>0&&performance.confidence>=.25;
    const reason=transfer?'transfer':hasStrength?'strength':part.aim>=2?'comfort':null;
    if(!reason){reject('noMatch');continue;}
    const signal=transfer?.signal||0;
    choices.push({...item,...transfer,reason,assessment,flexIndex:50+signal*2+performance.score+.75*part.aim+(part.base-50)*.5+hours.novelty*2-part.uncertainty});
  }
  const pick=choices.sort((a,b)=>b.flexIndex-a.flexIndex||a.hero.name.localeCompare(b.hero.name))[0]||null;
  return {pick,excluded};
}
function flexChoice(role){return trialSelection(role).pick;}
function validKit(value){return value && Array.isArray(value.abilities)&&value.abilities.length>0&&value.abilities.every(a=>typeof a.name==='string'&&typeof a.description==='string')&&Number.isFinite(value.at)&&value.at<=Date.now();}
function restoreKits(value){for(const [key,kit] of Object.entries(value||{}))if(/^[a-z0-9-]+$/.test(key)&&validKit(kit)){if(!heroKits[key]||kit.at>heroKits[key].at)heroKits[key]=kit;}}
async function loadKits(){
  if(kitsLoading)return;
  const needed=catalog.filter(hero=>!heroKits[hero.key]||Date.now()-heroKits[hero.key].at>=86400000);
  if(!needed.length)return;
  kitsLoading=true;kitError='';renderAdvice();let failures=0;
  try{
    for(const hero of needed){
      try{
        const result=await request('https://overfast-api.tekrop.fr/heroes/'+encodeURIComponent(hero.key)+'?locale=en-us');
        const entry={abilities:result.abilities,at:Date.now()};
        if(!validKit(entry))throw new Error("No usable hero description.");
        heroKits[hero.key]={abilities:entry.abilities.map(a=>({name:a.name,description:a.description})),at:entry.at};
      }catch(error){failures++;kitError="Some mechanics could not be refreshed. "+errorText(error);if(failures>=3)break;}
      // Respect the public endpoint's rate limit, including for the first full catalog load.
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }finally{kitsLoading=false;persist();render();}
}

let playerPreferences = {}; // Legacy import compatibility only; never contributes to scoring.
function applyPreferences(value){
  if(!value || typeof value!=='object' || Array.isArray(value))return;
  playerPreferences=Object.fromEntries(Object.entries(value).filter(([key,item])=>/^[a-z0-9-]+$/.test(key)&&item&&[-1,0,1].includes(item.value)).map(([key,item])=>[key,{value:item.value,note:typeof item.note==='string'?item.note.slice(0,500):''}]));
}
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
function careerMetric(samples,category,key) {
  const rows=samples.filter(({raw})=>Number.isFinite(raw?.[category]?.[key]));
  const seconds=rows.reduce((total,row)=>total+row.seconds,0);
  return seconds ? rows.reduce((total,{raw,seconds})=>total+raw[category][key]*seconds,0)/seconds : null;
}
const roleCriteria = {
  support:{title:"Support contribution",text:"Healing, offensive pressure, finishing blows, survival and hero-specific utility together form the support profile. This includes saves, assists, amplification and disruption where measured by the source. High healing alone does not prove strong overall contribution.",fields:[['Healing done','healing_done','healing'],['Hero damage','hero_damage_done'],['Final blows','final_blows'],['Deaths ↓','deaths','deaths'],['Assists','assists','assists']]},
  damage:{title:"DPS contribution",text:"Hero damage, finishing blows, eliminations, survival and offensive utility together form the DPS profile. High damage without finishing blows does not prove effective pressure. Aim stats depend on the weapon and measurement context.",fields:[['Hero damage','hero_damage_done'],['Final blows','final_blows'],['Eliminations','eliminations','eliminations'],['Deaths ↓','deaths','deaths']]},
  tank:{title:"Tank contribution",text:"Survival, pressure on heroes, finishing blows, available damage mitigation and utility together form the tank profile. Blocked damage and objective time alone do not prove good space control or protection. Assessing that timing requires replay footage.",fields:[['Hero damage','hero_damage_done'],['Final blows','final_blows'],['Deaths ↓','deaths','deaths'],['Mitigation','damage_mitigated'],['Objective contest time (sec)','objective_contest_time']]}
};
function personalSamples(key){
 const samples=[];
 for(const mode of Object.keys(modes)){
  const entry=data[mode],detail=career[mode],summary=entry?.stats?.heroes?.[key];
  const matching=!entry?.source||!detail?.source||entry.source===detail.source;
  const stale=entry?.source==='OverFast'&&(careerErrors[mode]||(Number.isFinite(entry.at)&&detail?.at<entry.at));
  const raw=matching&&!stale?detail?.stats?.[key]:null;
  const seconds=raw?.game?.time_played||summary?.time_played;
  const games=raw?.game?.games_played??summary?.games_played;
  if(seconds>0)samples.push({mode,raw,summary,seconds,games,missingDetails:entry?.source==='OverFast'&&!raw});
 }
 return samples;
}
function rateSample(samples){
 const seconds=samples.reduce((time,sample)=>time+sample.seconds,0);
 const games=samples.every(sample=>Number.isFinite(sample.games))?samples.reduce((total,sample)=>total+sample.games,0):null;
 return {seconds,games,early:seconds<1800||(games!==null&&games<5)};
}
function personalMeasurements(key,samples=personalSamples(key)){
 return HeroCoachReference.combineRates(samples).metrics;
}
function mitigationMetric(key){return personalMeasurements(key).mitigation??null;}
function heroMetrics(hero) {
  const samples=personalSamples(hero.key),result=[],criteria=roleCriteria[hero.role],measured=personalMeasurements(hero.key,samples);
  for(const [label,field] of criteria?.fields||[]){
    const key=field+'_avg_per_10_min',id=Object.keys(HeroCoachReference.fields).find(k=>HeroCoachReference.fields[k]===field);
    const value=id?(measured[id]??null):careerMetric(samples,'average',key)??careerMetric(samples,'average','obj_contest_time_avg_per_10_min');
    if(value===null)continue;
    result.push({label:label+' / 10 min',value,key,core:true});
  }
  let environmental=careerMetric(samples,'combat','environmental_kills_avg_per_10_min');
  if(environmental===null){const recorded=samples.filter(({raw})=>Number.isFinite(raw?.combat?.environmental_kills));const seconds=recorded.reduce((a,s)=>a+s.seconds,0);if(seconds)environmental=600*recorded.reduce((a,s)=>a+s.raw.combat.environmental_kills,0)/seconds;}
  if(environmental!==null)result.push({label:'Environmental kills / 10 min',value:environmental,key:'environmental_kills_avg_per_10_min',core:true});
  const keys=new Set(samples.flatMap(({raw})=>Object.keys(raw?.hero_specific||{})));
  for(const key of [...keys].sort())if(key.endsWith('_avg_per_10_min') && !/self_healing|best|most_in/.test(key)){
    const canonical=HeroCoachReference.canonicalRateKey(key);
    const value=usefulUtility(key)?measured['utility:'+canonical]??null:careerMetric(samples,'hero_specific',key);
    if(value!==null&&!result.some(m=>m.key===canonical))result.push({label:metricName(canonical,hero)+' / 10 min',value,key:canonical,core:false});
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
