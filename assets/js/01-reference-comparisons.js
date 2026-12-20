// Hero Coach application section: 01-reference-comparisons.js

const {rankOrder, rankRoleKey, normalizeRankRecord, competitiveRankSet, usefulUtility, tankProtectionLimits, abilityReadings, abilityPeerKey} = HeroCoachReference;

// Reference data are account/platform/hero scoped; missing data never becomes a zero statistic.
const referenceCache={},referenceBatch={},referencePending=new Set(),referencePendingInputs=new Map();
const referenceLabels={damage:'Hero damage',healing:'Healing',deaths:'Deaths',finals:'Final blows',elims:'Eliminations',assists:'Assists',mitigation:'Damage Mitigated (MIT)'};
const abilityLabels={life_grip_deaths_prevented:'Life Grip deaths prevented',
 immortality_field_deaths_prevented:'Immortality Field deaths prevented',
 sound_barrier_damage_mitigated:'Sound Barrier damage mitigated',adaptive_shielding_created:'Adaptive Shielding created'};
const referenceBase='https://raw.githubusercontent.com/Necoyo/hero-coach/main/references/';
const counterwatchMinimum=100, counterwatchMaxAge=4*86400000;
let counterwatchLoad;
function loadCounterwatch(platform){
 if(platform!=='pc')return Promise.resolve(null);
 if(counterwatchLoad&&Date.now()-counterwatchLoad.at<15*60000)return counterwatchLoad.promise;
 const promise=(async()=>{try{
   const response=await fetch(referenceBase+'counterwatch.json',{credentials:'omit',signal:AbortSignal.timeout(4500)});
   if(!response.ok)return null;
   const value=await response.json();
   return value?.version===1&&value.queue==='5v5-ranked'&&value.divisions&&Number.isFinite(value.at)
     &&value.at<=Date.now()&&Date.now()-value.at<counterwatchMaxAge?value:null;
 }catch{return null;}})();
 counterwatchLoad={at:Date.now(),promise};return promise;
}
function benchmarkValue(metric){return metric?.source==='counterwatch'?metric.average:metric?.median;}
function mergeCounterwatch(fallback,snapshot,hero,division){
 const pool=snapshot?.divisions?.[division],entry=pool?.heroes?.[hero.key];
 if(!entry||!Number.isFinite(pool.date)||pool.date>Date.now()||Date.now()-pool.date>=counterwatchMaxAge
  ||!Number.isSafeInteger(entry.matches)||entry.matches<counterwatchMinimum)return fallback;
 const stats=entry.stats,primary=hero.role==='support'?'healing':'damage';
 const observed=key=>Number.isFinite(stats?.[key])&&stats[key]>=0;
 if(!observed('deaths')||!observed(primary)||stats[primary]===0)return fallback;
 const metrics={...fallback?.metrics};
 // The match scoreboard does not expose final blows or hero-specific utility.
 // Keep matched career stats for those fields and label their provenance.
 for(const key of ['damage','healing','deaths','elims','assists','mitigation']){
  if(observed(key))metrics[key]={n:entry.matches,average:stats[key],source:'counterwatch'};
 }
 return {...fallback,division,metrics,careerMetrics:fallback?.metrics,source:'counterwatch',matches:entry.matches,sourceDate:pool.date};
}
function mergeRankSummary(previous,incoming,platform){
 const merged={...(previous||{}),...(incoming||{}),_fetchedAt:Date.now()},oldComp=previous?.competitive||{},newComp=incoming?.competitive||{},oldBucket=oldComp?.[platform]||{},newBucket=newComp?.[platform]||{},oldRanks=competitiveRankSet(previous,platform),newRanks=competitiveRankSet(incoming,platform),sameSeason=oldRanks.season===null||newRanks.season===null||oldRanks.season===newRanks.season,bucket={...(sameSeason?oldBucket:{}),...newBucket};
 // Public profile providers can refresh at different times around a season change.
 if(Number.isInteger(oldRanks.season)&&Number.isInteger(newRanks.season)&&oldRanks.season>newRanks.season)return previous;
 delete bucket.roles;delete bucket.ranks;delete merged.ratings;
 for(const role of ['tank','damage','support','open']){const rank=newRanks.roles[role]||(sameSeason&&oldRanks.roles[role]);if(rank)bucket[role]=rank;}
 if(!Number.isInteger(bucket.season))bucket.season=newRanks.season??oldRanks.season;
 merged.competitive={...oldComp,...newComp,[platform]:bucket};return merged;
}
function benchmarkRank(summary,platform,role){
 const {roles}=competitiveRankSet(summary,platform),known=roles[role];
 if(known)return {division:known.division,tier:known.tier??null,source:'role',label:'Known role rank'};
 return {division:'platinum',tier:5,source:'default',label:'Default baseline for an unranked role'};
}
function referenceKey(hero){return [account.player.toLowerCase(),account.platform,hero].join('|');}
function abilityReferenceMinimum(group){return Math.max(10,Math.ceil((group?.n||0)/2));}
function referenceResult(hero){const r=referenceCache[referenceKey(hero)];return r?.state==='ready'&&r.version===2&&r.at<=Date.now()&&Date.now()-r.at<48*3600000?r:null;}
function performanceWeights(hero){
 // Every role is judged on the output and survival its job needs. Utility shares
 // its allocation across the useful per-10 metrics the source exposes. Final
 // blows and eliminations share one finishing allocation so correlated counters
 // cannot count twice as two independent strengths.
 const roles={tank:{deaths:.30,damage:.24,mitigation:.20,finishing:.18,utility:.08},damage:{deaths:.32,damage:.28,finishing:.32,utility:.08},support:{deaths:.22,healing:.25,assists:.10,damage:.15,finishing:.13,utility:.15}};
 // Kit-specific exceptions keep metrics that are not normal contribution for
 // that hero out of the score; the rest still adapts to their available data.
 const exceptions={mercy:{deaths:.32,healing:.30,assists:.16,finishing:0,damage:0,utility:.22},lifeweaver:{deaths:.30,healing:.32,damage:.10,assists:.12,finishing:0,utility:.16}};
 return exceptions[hero.key]||roles[hero.role];
}
function supportRescueMetric(key){
 return /^utility:players_(saved|protected|resurrected)_avg_per_10_min$/.test(key);
}
function supportOutputWeights(weights,utilityKeys,metrics){
 const rescue=utilityKeys.filter(supportRescueMetric);
 if(!rescue.length)return {healing:weights.healing,...Object.fromEntries(utilityKeys.map(key=>[key,weights.utility/utilityKeys.length]))};
 const other=utilityKeys.filter(key=>!supportRescueMetric(key));
 // Rescue and raw healing share credit. Increase the shift gradually as
 // more comparable profiles report a measurable rescue rate.
 const reliability=rescue.map(key=>metrics[key].n/(metrics[key].n+20));
 const shift=.35*weights.healing*Math.max(...reliability);
 const rescueBudget=(other.length?weights.utility/2:weights.utility)+shift;
 const totalReliability=reliability.reduce((sum,value)=>sum+value,0);
 return {
  healing:weights.healing-shift,
  ...Object.fromEntries(rescue.map((key,i)=>[key,rescueBudget*reliability[i]/totalReliability])),
  ...Object.fromEntries(other.map(key=>[key,weights.utility/2/other.length]))
 };
}
function personalRates(hero,samples){
 return personalMeasurements(hero.key,samples);
}
function metricName(key,hero){
 if(typeof key!=='string'||!key)return 'Other stat';
 if(referenceLabels[key])return referenceLabels[key];
 const field=key.replace(/^(?:utility|context):/,'').replace(/_avg_per_10_min$/,'');
 if(abilityLabels[field])return abilityLabels[field];
 if(field==='all_damage_done')return 'All damage';
 if(field==='damage_amplified'&&hero?.key==='zenyatta')return 'Damage amplified by Discord';
 const words=field.replaceAll('_',' ').replace(/\b(emp|bob)\b/gi,word=>word.toUpperCase());
 return words.charAt(0).toUpperCase()+words.slice(1);
}
function peerMetricDirection(row,canPraiseSurvival){
 if(row.n<10||!meaningfulMetric(row))return 0;
 if(row.key==='deaths'&&row.effect>0&&!canPraiseSurvival)return 0;
 return Math.sign(row.effect);
}
function metricEffect(key,value,peer){
 const baseline=benchmarkValue(peer),community=peer.source==='counterwatch';
 const spread=community?Math.abs(baseline)*.40:(peer.q75-peer.q25)||0;
 const scale=Math.max(spread,Math.abs(baseline)*.25,key.includes(':')?.1:.5);
 return Math.max(-1,Math.min(1,(key==='deaths'?-1:1)*(value-baseline)/scale));
}
function matchedMetric(role,group,key,samples,readings){
 const ability=key.includes(':'),metrics=group.metrics;
 const career=group.careerMetrics?.[key]??metrics[key];
 const options=readings.flatMap(({mode,value,seconds})=>{
  const sample=samples.find(s=>s.mode===mode);
  const exact=ability?metrics[abilityPeerKey({key,mode},role)]:metrics['core:'+mode+':'+key];
  const targets=[
   !ability&&mode==='competitive'&&metrics[key]?.source==='counterwatch'&&{peer:metrics[key],mode,minimum:counterwatchMinimum},
   {peer:exact,mode,minimum:10},
   career?.source!=='counterwatch'&&{peer:career,mode:'career',minimum:ability?abilityReferenceMinimum(group):10}
  ].filter(t=>t?.peer?.n>=3&&Number.isFinite(benchmarkValue(t.peer))&&benchmarkValue(t.peer)>=0);
  const target=targets.find(t=>t.peer.n>=t.minimum)??targets[0];
  if(!target)return [];
  const {peer,minimum}=target;
  return [{mode,value,seconds,sample,peer,benchmarkMode:target.mode,baseline:benchmarkValue(peer),
   usable:peer.n>=minimum,early:rateSample([sample]).early,effect:metricEffect(key,value,peer)}];
 });
 if(!options.length)return null;
 // A short stint or a sparse benchmark cannot borrow the other mode's evidence.
 const usable=options.filter(item=>item.usable);
 const available=usable.length?usable:options;
 const established=available.filter(item=>!item.early);
 const parts=established.length?established:available;
 const sample=rateSample(parts.map(p=>p.sample));
 const comp=parts.find(p=>p.mode==='competitive');
 const units=comp?Math.min(comp.sample.games??0,comp.seconds/480):0;
 // Shift at most half the remaining weight to ranked performance. Brief swaps
 // don't qualify, and a substantial ranked record can never erase Quick Play.
 const boost=Math.min(.5,Math.max(0,units-4)/32);
 for(const part of parts){
  part.share=part.seconds/sample.seconds;
  part.weight=part.share*(1-boost)+(part===comp?boost:0);
 }
 const average=field=>parts.length===1?parts[0][field]:parts.reduce((sum,p)=>sum+p.seconds*p[field],0)/sample.seconds;
 const value=average('value'),baseline=average('baseline');
 const peer=parts.length===1?parts[0].peer:{median:baseline,n:Math.min(...parts.map(p=>p.peer.n)),source:'blended'};
 const effect=parts.reduce((sum,p)=>sum+p.weight*p.effect,0);
 const confidence=parts.reduce((sum,p)=>sum+p.weight*(p.peer.source==='counterwatch'?.86*p.peer.n/(p.peer.n+100):p.peer.n/(p.peer.n+8)),0);
 const benchmarkMode=parts.every(p=>p.benchmarkMode===parts[0].benchmarkMode)?parts[0].benchmarkMode:'matched';
 const breakdown=parts.map(({mode,value,baseline,weight,benchmarkMode,peer})=>({mode,value,baseline,weight,benchmarkMode,n:peer.n,source:peer.source}));
 return {key,value,peer,effect,confidence,mode:parts.length===1?parts[0].mode:null,benchmarkMode,breakdown,sample,
  usable:established.length>0};
}
function coreComparison(role,group,key,samples,measurements){
 const readings=samples.map(({mode,seconds})=>({mode,seconds,value:measurements.modeMetrics[mode]?.[key]})).filter(r=>Number.isFinite(r.value));
 if(!readings.length)return undefined;
 return matchedMetric(role,group,key,samples,readings);
}
function abilityComparisons(role,group,samples,measurements){
 if(!['same-rank','target-rank'].includes(group?.scope))return [];
 const readings=new Map();
 for(const item of abilityReadings(samples,measurements)){
  if(!item.mode)continue;
  if(!readings.has(item.key))readings.set(item.key,[]);
  readings.get(item.key).push(item);
 }
 const options=[...readings].flatMap(([key,observed])=>{
  const item=matchedMetric(role,group,key,samples,observed);
  if(!item)return [];
  const {sample,peer}=item,limit=role==='tank'?(tankProtectionLimits[key]??1):1;
  const weight=limit*(sample.seconds/(sample.seconds+1800))*(peer.n/(peer.n+20));
  return [{...item,weight}];
 });
 return options.sort((a,b)=>b.weight-a.weight);
}
function performanceAreas(rows,canPraiseSurvival,role){
 const groups=new Map();
 const comparesRescues=role==='support'&&rows.some(row=>supportRescueMetric(row.key));
 for(const row of rows){
  const utility=row.key.startsWith('utility:'),finishing=['finals','elims'].includes(row.key);
  const area=role==='tank'&&(row.key==='mitigation'||row.protection)?'Protection'
   :comparesRescues&&(row.key==='healing'||supportRescueMetric(row.key))?'Ally care'
   :role==='support'&&(utility||row.key==='assists')?'Team utility'
   :role==='support'&&(finishing||row.key==='damage')?'Offensive pressure'
   :utility?'Hero utility':finishing?'Finishing':row.key==='deaths'?'Survival':metricName(row.key);
  const group=groups.get(area)||{weight:0,votes:0};
  group.weight+=row.weight;
  const direction=peerMetricDirection(row,canPraiseSurvival);
  // Serious shortfalls cost more, especially in high-weight role areas.
  const core=!utility&&!row.protection&&row.key!=='assists';
  const penalty=direction<0&&core?1+.8*Math.max(0,-row.effect-.5):1;
  group.votes+=direction*penalty*row.weight;
  groups.set(area,group);
 }
 // Overlapping stats earn one breadth bonus per area. Cap that bonus at
 // the area's weighted credit so a small stat can't nearly match a core stat.
 return [...groups].map(([name,{votes,weight}])=>{
  const credit=2.5*weight;
  return {name,balance:(credit+Math.min(.45,credit))*(votes/weight)};
 });
}
function wellRoundedPerformance(weights,rows,areas,weaknesses){
 // Check the whole role before rewarding an absence of weaknesses. Final
 // blows and eliminations describe one job and either can establish coverage.
 const core=Object.keys(weights).filter(key=>key!=='utility'&&weights[key]>0);
 const covered=new Set(rows.filter(row=>row.n>=10).map(row=>
  ['finals','elims'].includes(row.key)?'finishing':row.key));
 return core.every(key=>covered.has(key))&&areas.length>=Math.max(2,Math.ceil(core.length/2))
  &&!weaknesses.some(meaningfulMetric);
}
function performanceAssessment(hero){
 const empty={state:'unavailable',score:0,confidence:0,effect:0,rows:[],strengths:[],weaknesses:[],scope:null,reason:'Same-hero comparisons have not arrived yet.',risk:false};
 const record=referenceCache[referenceKey(hero.key)],r=referenceResult(hero.key);
 if(!r){const batch=referenceBatch[[account.player.toLowerCase(),account.platform].join('|')];return {...empty,reason:record?.state==='unavailable'?record.message:record?.state==='ready'?'Saved comparisons need refreshing.':batch?.state==='error'?'Reference collection failed: '+batch.message:batch?.state==='loading'?'Collecting same-hero references: '+(batch.checked||0)+' / '+(batch.discovered||'…')+' profiles checked. Advice is provisional while this runs.':empty.reason};}
 const own=combinedHero(hero.key),n=own?.games_played||0,seconds=own?.time_played||0;
 const currentRank=competitiveRankSet(profile,account.platform).roles[hero.role]?.division||null;
 const season=competitiveRankSet(profile,account.platform).season;
 if((currentRank&&(r.own.division==='ultimate'?'champion':r.own.division||null)!==(currentRank==='ultimate'?'champion':currentRank))||(Number.isInteger(season)&&r.own.season!==season))return {...empty,reason:'Role rank or season changed; refreshing the comparison.'};
 const samples=personalSamples(hero.key),missingDetails=samples.filter(sample=>sample.missingDetails);
 const measuredSeconds=samples.reduce((sum,sample)=>sum+sample.seconds,0);
 const missingSeconds=missingDetails.reduce((sum,sample)=>sum+sample.seconds,0);
 const detailCoverage=measuredSeconds?(measuredSeconds-missingSeconds)/measuredSeconds:1;
 const hasCoverage=g=>g&&Object.keys(g.metrics||{}).length>=2;
 const expected=benchmarkRank(profile,account.platform,hero.role);
 if(r.benchmark&&r.benchmark.division!==expected.division)return {...empty,reason:'Comparison target changed; refreshing references.'};
 const exact=r.current&&['same-rank','target-rank'].includes(r.current.scope)?r.current:null;
 const primary=hero.role==='support'?'healing':'damage';
 const match=hasCoverage(exact)&&exact.metrics[primary]?.n>=3&&exact.metrics.deaths?.n>=3;
 const group=match?exact:hasCoverage(r.broader)?r.broader:hasCoverage(exact)?exact:null;
 if(!n||!seconds)return {...empty,group,scope:group?.scope??null,reason:'No personal hero sample is available.'};
 if(!detailCoverage)return {...empty,group,scope:group?.scope??null,reason:'Waiting for matching detailed personal stats.'};
 if(!group)return {...empty,reason:'Too few compatible same-hero measurements; at least three references per metric are needed.'+(r.partial?' Collection in progress: '+r.checked+' / '+r.discovered+' profiles checked.':'')};
 const ownRates=personalRates(hero,samples),weights=performanceWeights(hero),rows=[];
 // Ability counters can appear mid-season. Keep thin comparisons visible until
 // both a minimum sample and half the matched group report the counter.
 const minimum=abilityReferenceMinimum(group);
 const usableBenchmark=b=>b?.n>=3&&Number.isFinite(benchmarkValue(b));
 const measurements=HeroCoachReference.combineRates(samples,{includeContext:true});
 const comparisons=abilityComparisons(hero.role,group,samples,measurements);
 const viable=comparisons.filter(item=>!item.sample.early&&item.usable);
 const isProtection=key=>hero.role==='tank'&&Boolean(tankProtectionLimits[key]);
 const protection=viable.find(item=>isProtection(item.key)&&item.peer.median>0);
 const scopedUtilities=new Map();
 for(const item of viable){
  if(item.key.startsWith('utility:')&&!isProtection(item.key)&&!scopedUtilities.has(item.key))scopedUtilities.set(item.key,item);
 }
 const values={...ownRates},benchmarks={...group.metrics},core=new Map();
 for(const key of Object.keys(ownRates)){
  if(!referenceLabels[key])continue;
  const item=coreComparison(hero.role,group,key,samples,measurements);
  if(item===undefined)continue;
  if(!item){delete values[key];continue;}
  values[key]=item.value;
  benchmarks[key]=item.peer;
  core.set(key,item);
 }
 for(const [key,item] of scopedUtilities){
  values[key]=item.value;
  benchmarks[key]=item.peer;
 }
 if(protection)values[protection.key]=protection.value;
 const utilityKeys=Object.keys(values).filter(k=>{
  const b=benchmarks[k];
  if(!k.startsWith('utility:')||k==='utility:knockback_kills_avg_per_10_min'||isProtection(k)||!usableBenchmark(b))return false;
  if(!scopedUtilities.has(k)&&(b.n<minimum||comparisons.some(item=>item.key===k)))return false;
  return hero.role!=='support'||!supportRescueMetric(k)||benchmarkValue(b)>0;
 });
 const outputWeights=hero.role==='support'?supportOutputWeights(weights,utilityKeys,benchmarks)
  :Object.fromEntries(utilityKeys.map(key=>[key,weights.utility/utilityKeys.length]));
 const finishingKeys=['finals','elims'].filter(k=>Number.isFinite(values[k])&&usableBenchmark(benchmarks[k]));
 for(const [key,value]of Object.entries(values)){
  const defensive=protection?.key===key;
  if(!defensive&&key.startsWith('utility:')&&!utilityKeys.includes(key))continue;
  const scoped=defensive?protection:scopedUtilities.get(key)??core.get(key);
  const b=defensive?protection.peer:benchmarks[key];
  const roleWeight=defensive?protection.weight:key==='mitigation'&&protection?weights.mitigation-protection.weight
   :outputWeights[key]??(key==='finals'||key==='elims'?(weights.finishing||0)/Math.max(1,finishingKeys.length):weights[key]||0);
  const weight=!defensive&&scoped&&scoped.sample.seconds<measuredSeconds
   ?roleWeight*scoped.sample.seconds/(scoped.sample.seconds+1800):roleWeight;
  if(!weight||!usableBenchmark(b))continue;
  const baseline=benchmarkValue(b),community=b.source==='counterwatch';
  const effect=scoped?.effect??metricEffect(key,value,b);
  const confidence=scoped?.confidence??(community?.86*b.n/(b.n+100):b.n/(b.n+8));
  const scope=scoped?{mode:scoped.mode,benchmarkMode:scoped.benchmarkMode,breakdown:scoped.breakdown,...scoped.sample}:null;
  rows.push({key,label:metricName(key,hero),value,baseline,n:b.n,source:b.source,effect,weight,confidence,difference:value-baseline,comparison:scope,abilityScope:core.has(key)?null:scope,protection:defensive?scope:null});
 }
 if(!rows.some(r=>r.key==='deaths')||!rows.some(r=>r.key===primary))return {...empty,rows,group,scope:group.scope,reason:'Survival and '+primary+' need compatible comparisons before personal fit can be scored.'};
 const coverage=rows.reduce((n,r)=>n+r.weight,0),sample=Math.min(n/(n+15),seconds/(seconds+5400));
 const groupConfidence=rows.reduce((n,r)=>n+r.weight*r.confidence,0)/coverage;
 const scopeFactor=group.scope==='same-rank'?1:group.scope==='target-rank'?.8:.65;
 const confidence=sample*groupConfidence*Math.min(1,coverage/.85)*scopeFactor*detailCoverage;
 const contribution=contributionContext(hero,rows);
 const comparedAreas=performanceAreas(rows,contribution.canPraiseSurvival,hero.role);
 const areas=comparedAreas.filter(area=>area.balance>0).map(area=>area.name);
 const shortfalls=comparedAreas.filter(area=>area.balance<0).map(area=>area.name);
 // Temper positive evidence only. Fewer games must never erase a shortfall.
 // Experience increases trust in measured gaps, never awards points by itself.
 const effectiveGames=Math.min(n,seconds/480,measuredSeconds?measuredSeconds/480:Infinity);
 const reliability=.6+.4*effectiveGames/(effectiveGames+20);
 const areaBalance=comparedAreas.reduce((sum,area)=>sum+area.balance*(area.balance>0?reliability:1),0);
 for(const row of rows){
  const adjusted=row.key==='deaths'&&row.effect>0?row.effect*contribution.survivalFactor:row.effect;
  const impact=Math.max(-1,adjusted-.5*Math.max(0,-adjusted-.4));
  row.points=12*confidence*row.weight*row.confidence*impact/(coverage*groupConfidence);
  row.rankingPoints=row.n>=10?12*row.weight*impact*(impact>0?reliability:1):null;
 }
 const score=rows.reduce((sum,row)=>sum+row.points,0),effect=score/(12*confidence);
 const rankingScore=rows.reduce((sum,row)=>sum+(row.rankingPoints??0),0);
 const finishingRows=rows.filter(r=>r.key==='finals'||r.key==='elims'),coreRows=rows.filter(r=>!r.protection&&!r.key.startsWith('utility:')&&r.key!=='finals'&&r.key!=='elims');
 if(finishingRows.length){const finishWeight=finishingRows.reduce((n,r)=>n+r.weight,0),finishEffect=finishingRows.reduce((n,r)=>n+r.effect*r.weight,0)/finishWeight;coreRows.push({key:'finishing',weight:finishWeight,effect:finishEffect});}
 const severeCore=coreRows.filter(r=>r.weight>=.08&&r.effect<=-.75).length;
 const risk=n>=20&&seconds>=7200&&confidence>=.30&&severeCore>=2&&effect<-.35;
 const state=confidence<.25?'limited':effect>.12?'above':effect<-.12?'below':'similar';
 const scope=group.scope;
 const weaknesses=rows.filter(r=>r.effect<-.12).sort((a,b)=>a.effect*a.weight-b.effect*b.weight);
 const wellRounded=state==='above'&&['same-rank','target-rank'].includes(scope)
  &&wellRoundedPerformance(weights,rows,areas,weaknesses);
 const scopeLabel=scope==='same-rank'?'Same role rank':scope==='target-rank'?(ranks[group.division]+' baseline · role rank unknown'):'Mixed ranks; not a rank benchmark';
 const minReferences=Math.min(...rows.map(r=>r.n)),sampleLabel=minReferences>=30?'strong reference sample':minReferences>=10?'directional reference sample':'small reference sample · treat as tentative';
 const rankedSource=rows.some(row=>row.source==='counterwatch'||row.comparison?.breakdown.some(p=>p.source==='counterwatch'));
 const sampleSummary=rankedSource
  ?'Counterwatch · '+fmt(group.matches)+' tracked 5v5 Ranked matches'
  :minReferences+' references per scored metric · '+sampleLabel;
 return {state,score,rankingScore,reliability,rankedSource,confidence,effect,rows,areas,shortfalls,areaBalance,coverage,scope,group,risk,severeCore,wellRounded,survivalCredit:contribution.credit,
 strengths:rows.filter(r=>r.effect>.12).sort((a,b)=>b.effect*b.weight-a.effect*a.weight),
 weaknesses,
  reason:scopeLabel+' · '+sampleSummary+' · '+(state==='limited'?'limited evidence':state==='above'?'stronger measured contribution':state==='below'?'weaker measured contribution':'mixed or similar contribution')+(r.partial&&!group.source?' · collection still in progress':'')+(missingDetails.length?' · '+Math.floor(100*detailCoverage)+'% of playtime has matching profile details':'')};
}
function earlySample(stats){
 const {games_played:games,time_played:seconds}=stats||{};
 if(!(games>0||seconds>0))return null;
 const gamesLeft=Number.isFinite(games)?Math.max(0,Math.ceil(5-games)):null;
 const minutesLeft=Number.isFinite(seconds)?Math.max(0,Math.ceil((1800-seconds)/60)):null;
 const targets=[gamesLeft?gamesLeft+' more '+(gamesLeft===1?'game':'games'):null,minutesLeft?minutesLeft+' more '+(minutesLeft===1?'minute':'minutes')+' on this hero':null].filter(Boolean);
 if(!targets.length&&gamesLeft!==null&&minutesLeft!==null)return null;
 return {
  reason:'Early results. A few games or brief hero swaps can move these numbers a lot.',
  action:targets.length?'For a steadier early baseline, aim for '+targets.join(' and ')+'.'+(targets.length>1?' The same games count toward both.':'')+' Quick Play and Competitive both count.'
   :'More games or playtime will help. The public profile is still missing part of the sample.'
 };
}
function heroPlaytime(seconds){
 if(!Number.isFinite(seconds))return '—';
 if(seconds<60)return fmt(seconds)+' sec';
 return seconds<3600?fmt(Math.floor(seconds/60))+' min':duration(seconds);
}
function adviceEvidence(hero){
 const a=performanceAssessment(hero),stats=combinedHero(hero.key),values=personalRates(hero);
 const n=stats?.games_played,seconds=stats?.time_played,primary=hero.role==='support'?'healing':'damage';
 const make=(level,reason,action)=>({level,label:level==='supported'?'Supported assessment':level==='limited'?'Limited evidence':'Unassessed',reason,action,games:Number.isFinite(n)?n:null,minutes:Number.isFinite(seconds)?Math.floor(seconds/60):null});
 if(!Object.keys(data).length)return make('unassessed','Your profile data is not available.','Load or refresh your public profile. Playing more is not the remedy for a connection failure.');
 const early=earlySample(stats);
 if(early)return {...make('limited',early.reason,early.action),label:'Early sample',early:true};
 if(!(n>0||seconds>0))return make('unassessed','No play on this hero is visible yet.','Quick Play and Competitive both count when your public profile reports them.');
 const missing=['deaths',primary].filter(k=>!Number.isFinite(values[k]));
 if(missing.length)return make('unassessed','Missing your '+missing.map(metricName).join(' and ')+' statistics.','Refresh later; playing more games alone will not fix missing API measurements.');
 const modesWithHero=Object.entries(data).filter(([,e])=>e.stats?.heroes?.[hero.key]?.time_played>0);
 const stale=modesWithHero.some(([mode,e])=>Boolean(errors[mode])||(Number.isFinite(e.at)&&(Date.now()-e.at>48*3600000||e.at>Date.now())));
 if(a.state==='unavailable'){
  if(/personal stats|personal hero sample/i.test(a.reason))return make('unassessed',a.reason,'Refresh your profile when the source is available. More games cannot resolve missing or mismatched detailed stats.');
  if(personalOutcomeStrength(hero)){const personal=make('unassessed','Your win rate is positive, but the same-hero comparison is not available.','Treat this as your personal record, not proof of skill or next-rank performance.');personal.label='Personal signal only';return personal;}
  const batch=referenceBatch[[account.player.toLowerCase(),account.platform].join('|')];
  const action=batch?.state==='loading'?'Reference collection is running. Leave this page open; status updates as results arrive.':batch?.state==='error'?'Reference collection stopped. Refresh later to retry the public source.':'Refresh later to check for compatible reference measurements.';
  return make('unassessed',a.reason,action+' More personal games alone will not supply missing comparison players.');
 }
 const references=Math.min(...a.rows.map(r=>r.n));
 if(stale)return make('limited','Using saved personal stats; the latest data is missing or stale.','Refresh when the source is available. More games will not resolve an API delay.');
 if(modesWithHero.some(([,e])=>!Number.isFinite(e.at)))return make('limited','The age of your personal stats cannot be confirmed.','Refresh online to check the source. Imported or undated stats remain useful, but cannot confirm current form.');
 if(a.scope==='mixed-rank')return make('limited','Same-rank coverage is still thin. '+references+' compatible references per metric are available across ranks.','Mixed-rank figures are context. They do not decide your role ranking.');
 const sampleLabel=a.rankedSource?fmt(a.group.matches)+' Counterwatch ranked matches':references+'+ compatible reference players per metric';
 if(references<10||a.confidence<.25)return {...make('limited',sampleLabel+'. Your playtime and metric coverage set the strength of the comparison.','The peer stats are visible while your sample builds.'),usableComparison:true};
 return make('supported','Core metrics available · '+sampleLabel+'.',a.scope==='same-rank'?'Compared with the same hero at your role rank.':a.scope==='target-rank'?'Compared against the Platinum baseline for an unranked role.':'Mixed-rank comparison with reduced weight.');
}
function evidencePanel(hero){
 const e=adviceEvidence(hero),panel=node('div','','evidence-panel evidence-'+e.level);
 panel.append(node('strong','Advice confidence · '+e.label),node('p',e.reason),node('small',e.action));
 const stats=combinedHero(hero.key),sample=[e.games!==null?fmt(e.games)+' '+(e.games===1?'game':'games'):null,Number.isFinite(stats?.time_played)?heroPlaytime(stats.time_played):null].filter(Boolean);
 if(sample.length)panel.append(node('small','Your sample: '+sample.join(' · ')+'. Quick Play + Competitive.'));
 return panel;
}

function expandReferencePool(p){
 if(p?.version!==2)return p;
 if(!Array.isArray(p.fields)||!Array.isArray(p.profiles)||!Array.isArray(p.rows)||p.fields.length>100||p.profiles.length>50000||p.rows.length>500000)return null;
 const rates=a=>Object.fromEntries(p.fields.flatMap((k,i)=>typeof k==='string'&&Number.isFinite(a?.[i])?[[k,a[i]]]:[]));
 return {...p,version:1,tags:p.profiles.map(t=>String(t[0]).toLowerCase()),rows:p.rows.flatMap(x=>{const t=p.profiles[x?.[0]];if(!t||typeof t[0]!=='string'||!Array.isArray(x))return [];return [{tag:t[0],playerId:t[0],displayName:t[1],url:t[2],discoverySource:t[3],sourceUpdatedAt:t[4],platform:p.platform,hero:x[1],role:x[2],division:x[3],tier:x[4],season:x[5],n:x[6],time:x[7],at:x[8],qpShare:x[9],metrics:rates(x[10]),modeMetrics:{quickplay:rates(x[11]),competitive:rates(x[12])},modeTimes:{quickplay:x[13],competitive:x[14]}}];})};
}

// All reference requests go directly to the public API. No localhost or proxy.
const browserReferences=(()=>{
const {extract, friends, excludedReference, peerMaxAge, peerGroup} = HeroCoachReference;
const TTL=24*3600000, MAX_AGE=48*3600000;
const median=a=>quantile(a,.5);
function quantile(a,p){a=[...a].sort((x,y)=>x-y);if(!a.length)return null;const x=(a.length-1)*p,i=Math.floor(x);return a[i]+(a[Math.ceil(x)]-a[i])*(x-i);}
function decode(s){return s.replace(/&amp;/g,'&').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)));}
function discover(html){
 const out=[];
 for(const row of html.matchAll(/<a\b[^>]*class="player-leaderboard__row"[^>]*>[\s\S]*?<\/a>/g)){
  const tag=row[0].match(/class="player-leaderboard__id">([^<]+)</)?.[1];
  // Hash-based Atlas identifiers are not BattleTags. Never guess a player's identity.
  if(tag&&/^.{1,40}-\d{3,12}$/.test(decode(tag)))out.push(decode(tag));
 }
 return [...new Set(out)];
}
function discoverRankHints(html,divisions){
 const out=[];
 for(const row of html.matchAll(/<a\b[^>]*class="player-leaderboard__row"[^>]*>[\s\S]*?<\/a>/g)){
  const rank=row[0].match(/class="player-leaderboard__rank-label">([^<]+)</)?.[1]?.toLowerCase()||'';
  if(divisions.some(d=>rank.startsWith(d)))out.push(...discover(row[0]));
 }
 return out;
}
function summarize(rows,own,division){
 const all=[...new Map(rows.filter(r=>!r.reject&&r.hero===own.hero&&r.platform===own.platform&&r.role===own.role&&r.tag.toLowerCase()!==own.tag.toLowerCase()&&(!r.displayName||r.displayName.toLowerCase()!==own.tag.replace(/-\d+$/,'').toLowerCase())&&r.n>=5&&r.time>=1800&&r.at<=Date.now()&&Date.now()-r.at<=peerMaxAge).map(r=>[r.tag.toLowerCase(),r])).values()];
 const latestSeason=Math.max(0,...all.map(r=>r.season||0));
 const accepted=all.filter(r=>r.season===(own.season??latestSeason)&&(division===null||r.division===division));
 const metrics={};
 // Aggregate career and mode-specific keys separately.
 for(const key of new Set(accepted.flatMap(r=>Object.keys(r.metrics||{})))){
  const values=accepted.map(r=>r.metrics?.[key]).filter(Number.isFinite);
  if(values.length>=3)metrics[key]={n:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,median:median(values),q25:quantile(values,.25),q75:quantile(values,.75)};
 }
 const qpMedian=median(accepted.map(r=>r.qpShare));
 return {division,scope:division===null?'mixed-rank':'same-rank',n:accepted.length,metrics,qpMedian,players:accepted.map(r=>({tag:r.tag,name:r.displayName,url:r.url,n:r.n,hours:r.time/3600,qpShare:r.qpShare,division:r.division,tier:r.tier,at:r.at}))};
}

const encountered=new Set(friends);
try{const saved=JSON.parse(localStorage.getItem('hero-coach-reference-players')||'[]');if(Array.isArray(saved))for(const tag of saved.slice(-100))if(typeof tag==='string'&&/^.{1,40}-\d{3,12}$/.test(tag))encountered.add(tag);}catch{}
function remember(tag){const normalized=tag.replace(/#(\d+)$/,'-$1');if(/^.{1,40}-\d{3,12}$/.test(normalized))encountered.add(normalized);try{localStorage.setItem('hero-coach-reference-players',JSON.stringify([...encountered].slice(-100)));}catch{}}
const pools=new Map(),pending=new Map();let lastStart=0,throttle=Promise.resolve();
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function read(platform){try{const p=JSON.parse(localStorage.getItem('hero-coach-direct-pool-v3-'+platform));return p?.version===1&&p.platform===platform&&Array.isArray(p.rows)?p:null;}catch{return null;}}
async function getProfile(tag,platform){
 throttle=throttle.then(async()=>{await pause(Math.max(0,1100-(Date.now()-lastStart)));lastStart=Date.now();});await throttle;
 const response=await fetch('https://overfast-api.tekrop.fr/players/'+encodeURIComponent(tag.replace(/#(\d+)$/,'-$1'))+'?platform='+encodeURIComponent(platform),{signal:AbortSignal.timeout(20000)});
 if(!response.ok){const e=Error("Profile source returned HTTP "+response.status);e.status=response.status;throw e;}
 const body=await response.json();if(!body||!body.summary||!body.stats)throw Error("Incomplete or private profile");return {body,at:Date.now()};
}
const sharedLoads=new Map();
async function sharedPool(platform,heroes,tag){
 if(typeof location==='undefined')return null;
 const partition=peerGroup(tag),loadKey=platform+'|'+partition;
 const cached=sharedLoads.get(loadKey);if(cached&&Date.now()-cached.at<15*60000)return cached.task;
 const task=(async()=>{try{
  const base=referenceBase;
  try{
   const summary=await fetch(base+'groups/'+partition+'/'+platform+'.json',{credentials:'omit',signal:AbortSignal.timeout(10000)});
   if(summary.ok){
    const p=await summary.json(),age=Date.now()-p.at;
    if(p.version===3&&p.platform===platform&&p.partition===partition&&Number.isFinite(age)&&age>=0&&age<MAX_AGE&&p.groups&&Object.keys(p.groups).length)return {...p,shared:true};
   }
  }catch{}
  const response=await fetch(base+platform+'.json',{credentials:'omit',signal:AbortSignal.timeout(20000)});
  if(!response.ok)return null;const p=expandReferencePool(await response.json()),now=Date.now();
  if(p?.version!==1||p.platform!==platform||!Array.isArray(p.rows)||!Number.isFinite(p.at)||p.at>now||now-p.at>MAX_AGE)return null;
  const roles=new Map(heroes.map(h=>[h.key,h.role]));
  p.rows=p.rows.filter(r=>r&&typeof r.tag==='string'&&r.platform===platform&&roles.get(r.hero)===r.role&&Number.isFinite(r.at)&&r.at<=now&&now-r.at<=peerMaxAge&&r.n>=5&&r.time>=1800&&Number.isFinite(r.qpShare)&&r.qpShare>=0&&r.qpShare<=1&&r.metrics&&typeof r.metrics==='object');
  if(!p.rows.length)return null;p.shared=true;return p;
 }catch{return null;}})();sharedLoads.set(loadKey,{at:Date.now(),task});return task;
}
async function pool(platform,heroes,progress,tag,communityTask){
 let old=pools.get(platform)||read(platform);
 const shared=await sharedPool(platform,heroes,tag);
 if(shared?.version===3)return shared;
 if(shared&&(!old||Date.now()-shared.at<MAX_AGE||shared.at>old.at)){old=shared;pools.set(platform,old);try{localStorage.setItem('hero-coach-direct-pool-v3-'+platform,JSON.stringify(old));}catch{}}
 if(old?.shared&&Date.now()-old.at<MAX_AGE)return old;
 // A valid shared benchmark lets the page avoid live lookups of third-party
 // accounts when the optional public career fallback is unavailable.
 if(await communityTask)return old&&Date.now()-old.at<MAX_AGE?old:null;
 const tags=[...new Map([...encountered].filter(tag=>!excludedReference(tag)).map(tag=>[tag.toLowerCase(),tag])).values()];
 if(old&&Date.now()-old.at<6*3600000&&tags.every(t=>old.tags?.includes(t.toLowerCase())))return old;
 if(pending.has(platform)){await pending.get(platform);return pool(platform,heroes,progress,tag,communityTask);}
 const task=(async()=>{
  const reuse=old&&Date.now()-old.at<6*3600000&&Array.isArray(old.tags);
  const todo=reuse?tags.filter(t=>!old.tags.includes(t.toLowerCase())):tags;
  const rows=reuse?[...old.rows]:[],completedTags=reuse?[...old.tags]:[],collectionAt=reuse?old.at:Date.now();let next=0,checked=reuse?old.checked:0,errors=reuse?old.errors:0,stop=null;
  progress({state:'loading',checked,discovered:tags.length,message:"Fetching public profiles directly"});
  async function worker(){while(next<todo.length&&!stop){const tag=todo[next++];try{
   const src=await getProfile(tag,platform);
   for(const hero of heroes){const row=extract(src.body,tag,platform,hero.key,hero.role,src.at);if(!row.reject)rows.push(row);}
  }catch(e){errors++;if(e.status===429||e.status===403)stop=Error("The profile source is limiting requests. Try again later.");}
  checked++;if(!stop)completedTags.push(tag.toLowerCase());if((checked<=12?checked%4===0:checked%12===0)&&rows.length){const checkpoint={version:1,platform,rows:[...rows],tags:[...completedTags],at:collectionAt,checked,discovered:tags.length,errors};pools.set(platform,checkpoint);try{localStorage.setItem('hero-coach-direct-pool-v3-'+platform,JSON.stringify(checkpoint));}catch{}progress(checkpoint);}else progress({state:'loading',checked,discovered:tags.length,errors,message:'Fetching public profiles directly'});
  }}
  await Promise.all([worker(),worker()]);
  if(stop)throw stop;if(!rows.length)throw Error("No usable public reference profiles received. Check your connection or try again later.");
  const value={version:1,platform,rows,tags:tags.map(t=>t.toLowerCase()),at:reuse?old.at:Date.now(),checked,discovered:tags.length,errors};pools.set(platform,value);
  try{localStorage.setItem('hero-coach-direct-pool-v3-'+platform,JSON.stringify(value));}catch{}
  return value;
 })();pending.set(platform,task);
 try{return await task;}finally{pending.delete(platform);}
}
async function collect(tag,platform,heroes,progress,subject=null){
 remember(tag);
 const communityTask=loadCounterwatch(platform);
 const src=subject?{body:{summary:subject.summary},at:Date.now()}:await getProfile(tag,platform);

 const goals=Object.fromEntries(['support','damage','tank'].map(role=>[role,developmentDivision(role,src.body.summary,platform)]));
 const ownRows=heroes.map(hero=>({hero,own:subject?(subject.rows[hero.key]||{reject:'No personal hero sample'}):extract(src.body,tag.replace(/#(\d+)$/,'-$1'),platform,hero.key,hero.role,src.at)}));
 let community=null;
 function batch(p,partial=false){
  const result={state:'ready',partial,at:Date.now(),heroes:{}};
  const byHero=new Map();for(const row of p?.rows||[]){if(!byHero.has(row.hero))byHero.set(row.hero,[]);byHero.get(row.hero).push(row);}
  const poolPlayers=p?.version===3?p.poolPlayers:new Set((p?.rows||[]).map(r=>r.playerId||r.tag.toLowerCase())).size;
  for(const {hero,own}of ownRows){
   if(own.reject){result.heroes[hero.key]={state:'unavailable',message:own.reject};continue;}
   const benchmark=benchmarkRank(src.body.summary,platform,hero.role);
   const target=goals[hero.role];
   const candidates=byHero.get(hero.key)||[];
   const group=division=>{
    if(p?.version!==3)return summarize(candidates,own,division);
    const season=own.season??p.latestSeason[hero.key];
    const g=p.groups[[hero.key,division||'all',season].join('|')];
    return {division,scope:division?'same-rank':'mixed-rank',n:g?.n||0,coreN:g?.coreN,metrics:g?.metrics||{},players:[]};
   };
   const current=mergeCounterwatch(group(benchmark.division),community,hero,benchmark.division);
   current.scope=benchmark.source==='role'?'same-rank':'target-rank';
   const targetGroup=mergeCounterwatch(group(target),community,hero,target);
   const at=current.source==='counterwatch'||targetGroup.source==='counterwatch'?Math.max(p?.at||0,community.at):p?.at||result.at;
   result.heroes[hero.key]={version:2,state:'ready',partial,own,benchmark,current,broader:group(null),target:targetGroup,at,poolAt:p?.at,checked:p?.checked,discovered:p?.discovered,errors:p?.errors,shared:Boolean(p?.shared),anonymous:p?.version===3,poolPlayers,cohortCap:p?.cohortCap||null};
  }return result;
 }
 const cached=pools.get(platform)||read(platform);
 let fallback=cached&&Date.now()-cached.at<MAX_AGE?cached:null;
 if(fallback)progress(batch(fallback,true));
 const fallbackTask=pool(platform,heroes,status=>{
   if(status.rows){fallback=status;progress(batch(fallback,true));}
   else progress(status);
 },tag,communityTask).then(value=>{fallback=value;},error=>error);
 const loadingCommunity=communityTask.then(value=>{
   community=value;
   if(value&&!fallback)progress(batch(null,true));
 });
 const [fallbackError]=await Promise.all([fallbackTask,loadingCommunity]);
 if(fallbackError&&!community)throw fallbackError;
 return batch(fallback);
}

return {collect};
})();
function referenceSubject(){
 if(!Object.keys(data).length)return null;
 const rows={};for(const hero of catalog){const s=combinedHero(hero.key);if(!(s?.time_played>0))continue;const modeTimes=Object.fromEntries(Object.entries(data).map(([m,e])=>[m,e.stats?.heroes?.[hero.key]?.time_played||0])),comp=profile?.competitive?.[account.platform];
 const rankSet=competitiveRankSet(profile,account.platform);
 rows[hero.key]={tag:account.player,hero:hero.key,role:hero.role,platform:account.platform,division:rankSet.roles[hero.role]?.division||null,season:rankSet.season,n:s.games_played,time:s.time_played,qpShare:(modeTimes.quickplay||0)/s.time_played,modeTimes,metrics:personalRates(hero),at:Date.now()};}
 return {summary:profile||{},rows};
}
async function loadReference(){
 if(typeof location==='undefined')return;
 const tag=account.player,platform=account.platform,key=[tag.toLowerCase(),platform].join('|'),old=referenceBatch[key];
 const signature=JSON.stringify([competitiveRankSet(profile,platform),['support','damage','tank'].map(role=>developmentDivision(role)),catalog.map(h=>h.key).filter(k=>Object.values(data).some(d=>d.stats?.heroes?.[k]?.time_played>0))]);
 if(referencePending.has(key)){referencePendingInputs.set(key,signature);return;}
 if(old?.signature===signature&&old.at&&Date.now()-old.at<(old.state==='error'?5:15)*60000)return;
 referencePending.add(key);
 const update=batch=>{const previous=referenceBatch[key];referenceBatch[key]={...batch,signature};
  if(batch.state==='ready')for(const [hero,r]of Object.entries(batch.heroes||{}))referenceCache[key+'|'+hero]=r;
  if([account.player.toLowerCase(),account.platform].join('|')!==key)return;
  if(batch.partial||batch.state==='loading'&&previous?.state!=='loading')render();
  else if(batch.state==='loading'&&selectedHero){const hero=catalog.find(h=>h.key===selectedHero),panel=byId('referencePanel');if(hero&&panel)panel.replaceWith(renderReferences(hero));}
 };
 update({state:'loading',checked:0,discovered:0,message:"Checking your role ranks"});
 try{update(await browserReferences.collect(tag,platform,catalog,update,referenceSubject()));}
 catch(e){update({state:'error',message:e.message,at:Date.now()});}
 finally{
  referencePending.delete(key);
  const next=referencePendingInputs.get(key);referencePendingInputs.delete(key);
  if(key===[account.player.toLowerCase(),account.platform].join('|')){
    if(next&&next!==signature)queueReferences();
    else render();
  }
 }
}

function queueReferences(){void loadReference();}
function renderReferences(hero){
 const panel=node('section','','reference-panel');panel.id='referencePanel';panel.append(node('h4','Same-hero performance comparison'));
 const a=performanceAssessment(hero);panel.append(node('p',a.reason));
 panel.append(comparisonTable(hero,a));
 
 const details=node('details');details.append(node('summary','Sources and assessment limits'));
 const source=node('a','Counterwatch ranked benchmarks');
 source.href='https://www.counterwatch.gg/stats/overwatch/tier-list?type=Ranked&view=stats';
 source.target='_blank';source.rel='noopener noreferrer';
 const sourceLine=node('p','Primary PC reference: ');sourceLine.append(source,document.createTextNode('. Competitive stats can use 5v5 Ranked match averages. Public profiles supply mode-specific and career medians. Match counts can include repeat players. Console and unavailable comparisons use the public-profile pool.'));
 details.append(sourceLine,node('p','Quick Play and Competitive are compared separately before the results are combined. Each role uses its own Competitive rank for comparison. An unranked role uses a Platinum baseline until its own rank is available. Mixed-rank career comparisons provide context.'),node('p','Personal metric contribution: '+(a.state==='unavailable'?'Unavailable — '+a.reason:fmt(a.score)+' points. '+a.reason)+'. Larger gaps in role-critical stats count more.'));
 const r=referenceResult(hero.key);if(r?.poolPlayers)details.append(node('p','Shared pool: '+r.poolPlayers+' unique public profiles. Your comparison uses only compatible same-hero measurements; the total pool is not your sample size.'+(r.cohortCap?' A maximum of '+r.cohortCap+' players per hero/rank/season is retained.':'')));if(r)details.append(node('p',(r.shared?'Shared GitHub reference cache. ':'Direct browser reference collection. ')+'Reference check: '+date(r.poolAt||r.at)+'. Known current role rank does not establish historical rank or Quick Play MMR. Reference players are a collected sample, not the whole player population.'));
 if(r?.anonymous)details.append(node('p','Published benchmarks contain group statistics. Your comparison excludes your entire name group so your own results cannot enter the median.'));
 for(const p of a.group?.players||[]){const link=node('a',(p.name||p.tag.replace(/-(\d+)$/,'#$1'))+' · '+fmt(p.hours)+' h');link.href=p.url;link.target='_blank';link.rel='noopener noreferrer';const line=node('p');line.append(link);details.append(line);}panel.append(details);return panel;
}

let catalog = HeroCoachReference.heroes;
const metaCache = {}; // Populated only by fetched or explicitly saved source data.
"use strict";
const byId = id => document.getElementById(id);
const modes = {competitive:"Competitive",quickplay:"Quick Play"};
const regions = {europe:"Europe",americas:"Americas",asia:"Asia"};
const ranks = {all:"All ranks",bronze:"Bronze",silver:"Silver",gold:"Gold",platinum:"Platinum",emerald:"Emerald",diamond:"Diamond",master:"Masters",grandmaster:"Grandmaster / Champion"};
let account = {player:"Necoy-2548",platform:"pc",region:"europe"};
let personal = false;
const active = "competitive";
let goalRanks = {support:"auto",damage:"auto",tank:"auto"};
let rankOverrides = {support:"auto",damage:"auto",tank:"auto"};
let career = {};
const careerErrors = {};
let selectedRole = "support";
let selectedHero = null;
let data = {};
let profile = null;
let profileError = false;
let errors = {};
let busy = false;
let generation = 0;
const metaErrors = {};
const pendingMeta = new Map();
const storageKey = "ow2-hero-coach-v4";
const number = new Intl.NumberFormat("en-GB",{maximumFractionDigits:1});
const fmt = value => Number.isFinite(value) ? number.format(value) : "—";
const percent = value => Number.isFinite(value) ? fmt(value) + "%" : "—";
const date = value => value ? new Date(value).toLocaleString("en-GB") : "unknown";
const duration = seconds => Number.isFinite(seconds) ? Math.floor(seconds / 3600) + " h " + Math.floor(seconds % 3600 / 60) + " min" : "—";
const accountKey = () => account.player + ":" + account.platform;
const isNecoy = () => account.player.toLowerCase() === "necoy-2548";
const displayTag = () => account.player.replace(/-(\d+)$/,"#$1");
const metaKey = (mode = active,division = "all") => [account.platform,account.region,mode,mode === "competitive" ? division : "all"].join(":");
