// Hero Coach application section: 01-reference-comparisons.js

// Reference data are account/platform/hero scoped; missing data never becomes a zero statistic.
const referenceCache={},referenceBatch={},referencePending=new Set();
const referenceLabels={damage:'Hero damage',healing:'Healing',deaths:'Deaths',finals:'Final blows',elims:'Eliminations',assists:'Assists',mitigation:'Mitigation'};
const rankOrder=['bronze','silver','gold','platinum','emerald','diamond','master','grandmaster','champion'];
function rankRoleKey(value){const key=String(value||'').trim().toLowerCase().replace(/[\s-]+/g,'_');return ({dps:'damage',offense:'damage',offence:'damage',open_queue:'open',openqueue:'open'})[key]||(['tank','damage','support','open'].includes(key)?key:null);}
function normalizeRankRecord(value){
 if(typeof value==='string')value={division:value};if(!value||typeof value!=='object')return null;
 const raw=String(value.division??value.group??value.rank??value.rank_name??'').trim().toLowerCase();
 const match=raw.match(/^(bronze|silver|gold|platinum|emerald|diamond|masters?|grandmasters?|champion|ultimate)(?:\s*[- ]?\s*([1-5]))?$/i);
 if(!match)return null;const aliases={masters:'master',grandmasters:'grandmaster',ultimate:'champion'};
 const division=aliases[match[1].toLowerCase()]||match[1].toLowerCase();if(!rankOrder.includes(division))return null;
 const tier=Number.isInteger(value.tier)&&value.tier>=1&&value.tier<=5?value.tier:match[2]?Number(match[2]):null;
 return {...value,division,tier};
}
function competitiveRankSet(profile,platform){
 const comp=profile?.competitive||{},bucket=comp?.[platform]||{},roles={};
 for(const source of [bucket,bucket?.roles,bucket?.ranks])if(source&&typeof source==='object')for(const [key,value]of Object.entries(source)){const role=rankRoleKey(key),rank=normalizeRankRecord(value);if(role&&rank)roles[role]=rank;}
 for(const rating of Array.isArray(profile?.ratings)?profile.ratings:[]){const role=rankRoleKey(rating?.role),rank=normalizeRankRecord({division:rating?.group,tier:rating?.tier,rank_icon:rating?.rankIcon});if(role&&rank)roles[role]=rank;}
 return {roles,season:Number.isInteger(bucket?.season)?bucket.season:Number.isInteger(comp?.season)?comp.season:Number.isInteger(profile?.season)?profile.season:null};
}
function mergeRankSummary(previous,incoming,platform){
 const merged={...(previous||{}),...(incoming||{}),_fetchedAt:Date.now()},oldComp=previous?.competitive||{},newComp=incoming?.competitive||{},oldBucket=oldComp?.[platform]||{},newBucket=newComp?.[platform]||{},oldRanks=competitiveRankSet(previous,platform),newRanks=competitiveRankSet(incoming,platform),bucket={...oldBucket,...newBucket};
 for(const role of ['tank','damage','support','open']){const rank=newRanks.roles[role]||oldRanks.roles[role];if(rank)bucket[role]=rank;}
 if(!Number.isInteger(bucket.season))bucket.season=newRanks.season??oldRanks.season;
 merged.competitive={...oldComp,...newComp,[platform]:bucket};return merged;
}
function benchmarkRank(summary,platform,role){
 const {roles}=competitiveRankSet(summary,platform),known=roles[role];
 if(known)return {division:known.division,tier:known.tier??null,source:'role',label:'Known role rank'};
 const available=Object.entries(roles).filter(([key])=>['tank','damage','support','open'].includes(key)).sort((a,b)=>rankOrder.indexOf(b[1].division)-rankOrder.indexOf(a[1].division)||(a[1].tier??5)-(b[1].tier??5));
 if(available.length){const [from,r]=available[0];return {division:r.division,tier:r.tier??null,source:'highest',label:'Estimated target from highest available '+from.replaceAll('_',' ')+' rank'};}
 return {division:'platinum',tier:5,source:'default',label:'Default comparison target; role rank unknown'};
}
function referenceKey(hero){return [account.player.toLowerCase(),account.platform,hero].join('|');}
function referenceResult(hero){const r=referenceCache[referenceKey(hero)];return r?.state==='ready'&&r.version===2&&r.at<=Date.now()&&Date.now()-r.at<48*3600000?r:null;}
function usefulUtility(key){return /^(players_saved|damage_amplified|healing_amplified|enemies_slept|negative_effects_cleansed|successful_resurrections|resurrects|knockback_kills|damage_absorbed)_avg_per_10_min$/.test(key);}
function performanceWeights(hero){
 // Every role is judged on the output and survival its job needs. Utility shares
 // its allocation across the useful per-10 metrics the source exposes. Final
 // blows and eliminations share one finishing allocation so correlated counters
 // cannot count twice as two independent strengths.
 const roles={tank:{deaths:.30,damage:.24,mitigation:.20,finishing:.18,utility:.08},damage:{deaths:.32,damage:.28,finishing:.32,utility:.08},support:{deaths:.30,healing:.30,assists:.12,damage:.10,finishing:.08,utility:.10}};
 // Kit-specific exceptions keep metrics that are not normal contribution for
 // that hero out of the score; the rest still adapts to their available data.
 const exceptions={mercy:{deaths:.32,healing:.30,assists:.16,finishing:0,damage:0,utility:.22},lifeweaver:{deaths:.30,healing:.32,damage:.10,assists:.12,finishing:0,utility:.16}};
 return exceptions[hero.key]||roles[hero.role];
}
function personalRates(hero){
 const keys={hero_damage_done_avg_per_10_min:'damage',healing_done_avg_per_10_min:'healing',deaths_avg_per_10_min:'deaths',eliminations_avg_per_10_min:'elims',final_blows_avg_per_10_min:'finals',assists_avg_per_10_min:'assists',damage_mitigated_avg_per_10_min:'mitigation'};
 const result={};for(const m of heroMetrics(hero)){const k=keys[m.key]||(usefulUtility(m.key)?'utility:'+m.key:null);if(k&&Number.isFinite(m.value)&&m.value>=0)result[k]=m.value;}
 return result;
}
function metricName(key){const safeKey=typeof key==='string'?key:'';return referenceLabels[safeKey]||(safeKey?safeKey.replace('utility:','').replace(/_avg_per_10_min$/,'').replaceAll('_',' '):'Other stat');}
function performanceAssessment(hero){
 const empty={state:'unavailable',score:0,confidence:0,effect:0,rows:[],strengths:[],weaknesses:[],scope:null,reason:'Same-hero comparisons have not arrived yet.',risk:false};
 const record=referenceCache[referenceKey(hero.key)],r=referenceResult(hero.key);
 if(!r){const batch=referenceBatch[[account.player.toLowerCase(),account.platform].join('|')];return {...empty,reason:record?.state==='unavailable'?record.message:record?.state==='ready'?'Saved comparisons need refreshing.':batch?.state==='error'?'Reference collection failed: '+batch.message:batch?.state==='loading'?'Collecting same-hero references: '+(batch.checked||0)+' / '+(batch.discovered||'…')+' profiles checked. Advice is provisional while this runs.':empty.reason};}
 const own=combinedHero(hero.key),n=own?.games_played||0,seconds=own?.time_played||0;
 if(!n||!seconds)return {...empty,reason:'No personal hero sample is available.'};
 const currentRank=competitiveRankSet(profile,account.platform).roles[hero.role]?.division||null;
 const season=competitiveRankSet(profile,account.platform).season;
 if((currentRank&&(r.own.division==='ultimate'?'champion':r.own.division||null)!==(currentRank==='ultimate'?'champion':currentRank))||(Number.isInteger(season)&&r.own.season!==season))return {...empty,reason:'Role rank or season changed; refreshing the comparison.'};
 for(const [mode,entry]of Object.entries(data)){if(entry.stats?.heroes?.[hero.key]?.time_played>0&&entry.source==='OverFast'&&(!career[mode]||careerErrors[mode]||(Number.isFinite(entry.at)&&career[mode].at<entry.at)))return {...empty,reason:'Waiting for matching detailed personal stats.'};}
 const hasCoverage=g=>g&&Object.keys(g.metrics||{}).length>=2;
 const expected=benchmarkRank(profile,account.platform,hero.role);
 if(r.benchmark&&r.benchmark.division!==expected.division)return {...empty,reason:'Comparison target changed; refreshing references.'};
 const exact=r.current&&['same-rank','target-rank'].includes(r.current.scope)?r.current:null;
 const group=hasCoverage(exact)&&exact.n>=5?exact:hasCoverage(r.broader)?r.broader:hasCoverage(exact)?exact:null;
 if(!group)return {...empty,reason:'Too few compatible same-hero measurements; at least three references per metric are needed.'+(r.partial?' Collection in progress: '+r.checked+' / '+r.discovered+' profiles checked.':'')};
 const values=personalRates(hero),weights=performanceWeights(hero),rows=[];
 const utilityKeys=Object.keys(values).filter(k=>k.startsWith('utility:')&&group.metrics[k]?.n>=3&&Number.isFinite(group.metrics[k]?.median));
 const finishingKeys=['finals','elims'].filter(k=>Number.isFinite(values[k])&&group.metrics[k]?.n>=3&&Number.isFinite(group.metrics[k]?.median));
 for(const [key,value]of Object.entries(values)){
  const b=group.metrics[key],weight=key.startsWith('utility:')?(weights.utility||0)/Math.max(1,utilityKeys.length):(key==='finals'||key==='elims'?(weights.finishing||0)/Math.max(1,finishingKeys.length):weights[key]||0);
  if(!weight||!b||b.n<3||!Number.isFinite(b.median))continue;
  const scale=Math.max(b.q75-b.q25,Math.abs(b.median)*.25,key==='deaths'?.5:key.startsWith('utility:')?.1:.5),direction=key==='deaths'?-1:1;
  const effect=Math.max(-1,Math.min(1,direction*(value-b.median)/scale));
  rows.push({key,label:metricName(key),value,baseline:b.median,n:b.n,effect,weight,confidence:b.n/(b.n+8),difference:value-b.median});
 }
 const primary=hero.role==='support'?'healing':'damage';
 if(!rows.some(r=>r.key==='deaths')||!rows.some(r=>r.key===primary))return {...empty,rows,group,scope:group.scope,reason:'Survival and '+primary+' need compatible comparisons before personal fit can be scored.'};
 const coverage=rows.reduce((n,r)=>n+r.weight,0),sample=Math.min(n/(n+15),seconds/(seconds+5400));
 const groupConfidence=rows.reduce((n,r)=>n+r.weight*r.confidence,0)/coverage;
 const scopeFactor=group.scope==='same-rank'?1:group.scope==='target-rank'?.8:.65;
 const confidence=sample*groupConfidence*Math.min(1,coverage/.85)*scopeFactor;
 const contribution=contributionContext(hero,rows);
 let effect=rows.reduce((n,r)=>n+(r.key==='deaths'&&r.effect>0&&!contribution.credit?0:r.effect)*r.weight,0)/coverage;
 // A major deficit in any core job metric cannot disappear inside a high average.
 // One deficit lowers the score and becomes a coaching focus; repeated deficits
 // in a substantial sample can move the hero to practice rather than main picks.
 const finishingRows=rows.filter(r=>r.key==='finals'||r.key==='elims'),coreRows=rows.filter(r=>!r.key.startsWith('utility:')&&r.key!=='finals'&&r.key!=='elims');
 if(finishingRows.length){const finishWeight=finishingRows.reduce((n,r)=>n+r.weight,0),finishEffect=finishingRows.reduce((n,r)=>n+r.effect*r.weight,0)/finishWeight;coreRows.push({key:'finishing',weight:finishWeight,effect:finishEffect});}
 const worst=coreRows.filter(r=>r.weight>=.08&&r.effect<-.75).sort((a,b)=>a.effect-b.effect)[0];
 if(worst)effect=Math.min(effect,worst.effect*.55);
 const severeCore=coreRows.filter(r=>r.weight>=.08&&r.effect<=-.75).length;
 const risk=n>=20&&seconds>=7200&&confidence>=.30&&severeCore>=2&&effect<-.35;
 const state=confidence<.25?'limited':effect>.12?'above':effect<-.12?'below':'similar';
 const scope=group.scope;
 const scopeLabel=scope==='same-rank'?'Same role rank':scope==='target-rank'?((r.benchmark.division==='champion'?'Champion':ranks[r.benchmark.division])+' comparison target · '+r.benchmark.label):'Mixed ranks; not a rank benchmark';
 const minReferences=Math.min(...rows.map(r=>r.n)),sampleLabel=minReferences>=30?'strong reference sample':minReferences>=10?'directional reference sample':'small reference sample · treat as tentative';
 return {state,score:12*confidence*effect,confidence,effect,rows,coverage,scope,group,risk,survivalCredit:contribution.credit,
 strengths:rows.filter(r=>r.effect>.12).sort((a,b)=>b.effect*b.weight-a.effect*a.weight),
 weaknesses:rows.filter(r=>r.effect<-.12).sort((a,b)=>a.effect*a.weight-b.effect*b.weight),
  reason:scopeLabel+' · '+minReferences+' references per scored metric · '+sampleLabel+' · '+(state==='limited'?'limited evidence':state==='above'?'stronger measured contribution':state==='below'?'weaker measured contribution':'mixed or similar contribution')+(r.partial?' · collection still in progress':'')};
}
function adviceEvidence(hero){
 const a=performanceAssessment(hero),stats=combinedHero(hero.key),values=personalRates(hero);
 const n=stats?.games_played,seconds=stats?.time_played,primary=hero.role==='support'?'healing':'damage';
 const make=(level,reason,action)=>({level,label:level==='supported'?'Supported assessment':level==='limited'?'Limited evidence':'Unassessed',reason,action,games:Number.isFinite(n)?n:null,minutes:Number.isFinite(seconds)?Math.floor(seconds/60):null});
 if(!Object.keys(data).length)return make('unassessed','Your profile data is not available.','Load or refresh your public profile. Playing more is not the remedy for a connection failure.');
 if(!Number.isFinite(n)||!Number.isFinite(seconds))return make('unassessed','The source has not supplied your hero sample.','Refresh the profile. If this hero is unplayed, Quick Play or Competitive can build an initial sample.');
 if(n<5||seconds<1800){const games=Math.max(0,Math.ceil(5-n)),minutes=Math.max(0,Math.ceil((1800-seconds)/60));const needs=[games?games+' more '+(games===1?'game':'games'):null,minutes?minutes+' more minutes on this hero':null].filter(Boolean).join(' and ');return make('unassessed',needs+' for an initial sample.','Quick Play and Competitive both count. Meeting this minimum does not guarantee usable comparison data.');}
 const missing=['deaths',primary].filter(k=>!Number.isFinite(values[k]));
 if(missing.length)return make('unassessed','Missing your '+missing.map(metricName).join(' and ')+' statistics.','Refresh later; playing more games alone will not fix missing API measurements.');
 const modesWithHero=Object.entries(data).filter(([,e])=>e.stats?.heroes?.[hero.key]?.time_played>0);
 const stale=modesWithHero.some(([mode,e])=>Boolean(errors[mode])||Boolean(careerErrors[mode])||(Number.isFinite(e.at)&&(Date.now()-e.at>48*3600000||e.at>Date.now())));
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
 if(references<10||a.confidence<.25){const sample=Math.min(n/(n+15),seconds/(seconds+5400)),ownLimited=sample<=a.confidence/sample;return make('limited',references+' compatible references per metric; '+(references<10?'the comparison sample is too small for a supported assessment.':ownLimited?'your personal sample is the main limitation.':'comparison coverage or sample size is the main limitation.'),references<10?'The estimate stays provisional until more compatible public profiles are collected.':ownLimited?'More time on this hero can strengthen the sample. Quick Play and Competitive count; no fixed game count guarantees a supported assessment.':'More compatible references or complete metrics are needed. Playing more yourself may not resolve this.');}
 return make('supported','Core metrics available · '+references+'+ compatible references per metric.',a.scope==='same-rank'?'Compared with the same hero at your role rank. Supported means assessable, not necessarily a good pick.':a.scope==='target-rank'?'Compared against an estimated rank target. Your actual role rank is still unknown.':'Mixed-rank comparison with reduced weight. Supported means assessable, not proven rank readiness.');
}
function evidencePanel(hero){
 const e=adviceEvidence(hero),panel=node('div','','evidence-panel evidence-'+e.level);
 panel.append(node('strong','Advice confidence · '+e.label),node('p',e.reason),node('small',e.action));
 if(e.games!==null)panel.append(node('small','Your sample: '+fmt(e.games)+' games'+(e.minutes!==null?' · '+fmt(e.minutes)+' minutes on this hero':'')+'. Quick Play + Competitive.'));
 return panel;
}

function referenceAdjustment(hero){return performanceAssessment(hero).score;}

function expandReferencePool(p){
 if(p?.version!==2)return p;
 if(!Array.isArray(p.fields)||!Array.isArray(p.profiles)||!Array.isArray(p.rows)||p.fields.length>100||p.profiles.length>50000||p.rows.length>500000)return null;
 const rates=a=>Object.fromEntries(p.fields.flatMap((k,i)=>typeof k==='string'&&Number.isFinite(a?.[i])?[[k,a[i]]]:[]));
 return {...p,version:1,tags:p.profiles.map(t=>String(t[0]).toLowerCase()),rows:p.rows.flatMap(x=>{const t=p.profiles[x?.[0]];if(!t||typeof t[0]!=='string'||!Array.isArray(x))return [];return [{tag:t[0],playerId:t[0],displayName:t[1],url:t[2],discoverySource:t[3],sourceUpdatedAt:t[4],platform:p.platform,hero:x[1],role:x[2],division:x[3],tier:x[4],season:x[5],n:x[6],time:x[7],at:x[8],qpShare:x[9],metrics:rates(x[10]),modeMetrics:{quickplay:rates(x[11]),competitive:rates(x[12])},modeTimes:{quickplay:x[13],competitive:x[14]}}];})};
}

// All reference requests go directly to the public API. No localhost or proxy.
const browserReferences=(()=>{
const TTL=24*3600000, MAX_AGE=48*3600000;
const fields={damage:'hero_damage_done',healing:'healing_done',deaths:'deaths',finals:'final_blows',elims:'eliminations',assists:'assists',mitigation:'damage_mitigated'};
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
function flatten(raw){const out={};for(const cat of raw||[])if(Array.isArray(cat.stats))out[cat.category]=Object.fromEntries(cat.stats.filter(x=>Number.isFinite(x.value)).map(x=>[x.key,x.value]));return out;}
function extract(payload,tag,platform,hero,role,at=Date.now()){
 const comp=payload.summary?.competitive?.[platform]||{},ranks=competitiveRankSet(payload.summary,platform),rank=ranks.roles[role];
 const division=rank?.division||null;
 const samples=['quickplay','competitive'].map(mode=>({mode,raw:flatten(payload.stats?.[platform]?.[mode]?.career_stats?.[hero])})).filter(s=>s.raw.game?.time_played>0);
 const time=samples.reduce((n,s)=>n+s.raw.game.time_played,0),n=samples.reduce((n,s)=>n+(s.raw.game.games_played||0),0);
 if(!(time>0)||!Number.isFinite(n)||n<0)return {reject:"No hero experience in Competitive or Quick Play"};
 const metrics={},modeMetrics={},modeTimes=Object.fromEntries(samples.map(s=>[s.mode,s.raw.game.time_played]));
 for(const [key,field] of Object.entries(fields)){
  const values=samples.map(({raw})=>{let v=raw.average?.[field+'_avg_per_10_min']??raw.hero_specific?.[field+'_avg_per_10_min'];
   if(!Number.isFinite(v)){const total=raw.combat?.[field]??raw.assists?.[field]??raw.hero_specific?.[field];if(Number.isFinite(total))v=total*600/raw.game.time_played;}
   return Number.isFinite(v)&&v>=0?v*raw.game.time_played:null;});
  const observed=samples.reduce((acc,s,i)=>Number.isFinite(values[i])?{total:acc.total+values[i],time:acc.time+s.raw.game.time_played}:acc,{total:0,time:0});
  if(observed.time>=time*.5)metrics[key]=observed.total/observed.time;
  samples.forEach((sample,i)=>{(modeMetrics[sample.mode]??={})[key]=values[i]===null?null:values[i]/sample.raw.game.time_played;});
 }
 for(const sample of samples){for(const [key,value]of Object.entries(sample.raw.hero_specific||{})){if(!key.endsWith('_avg_per_10_min')||!Number.isFinite(value)||value<0||!usefulUtility(key))continue;(modeMetrics[sample.mode]??={})['utility:'+key]=value;}}
 for(const key of new Set(Object.values(modeMetrics).flatMap(x=>Object.keys(x))))if(key.startsWith('utility:')){const available=samples.filter(x=>Number.isFinite(modeMetrics[x.mode]?.[key])),used=available.reduce((n,x)=>n+x.raw.game.time_played,0);if(used>=time*.5)metrics[key]=available.reduce((n,x)=>n+modeMetrics[x.mode][key]*x.raw.game.time_played,0)/used;}
 return {tag,hero,role,platform,division,tier:rank?.tier??null,season:ranks.season,n,time,metrics,modeMetrics,modeTimes,qpShare:(modeTimes.quickplay||0)/time,at,url:'https://overwatch.blizzard.com/en-us/career/'+encodeURIComponent(tag)+'/'};
}
function summarize(rows,own,division){
 const all=[...new Map(rows.filter(r=>!r.reject&&r.hero===own.hero&&r.platform===own.platform&&r.role===own.role&&r.tag.toLowerCase()!==own.tag.toLowerCase()&&(!r.displayName||r.displayName.toLowerCase()!==own.tag.replace(/-\d+$/,'').toLowerCase())&&r.n>=5&&r.time>=1800&&r.at<=Date.now()&&Date.now()-r.at<=MAX_AGE).map(r=>[r.tag.toLowerCase(),r])).values()];
 const latestSeason=Math.max(0,...all.map(r=>r.season||0));
 const accepted=all.filter(r=>r.season===(own.season??latestSeason)&&(division===null||r.division===division));
 const metrics={};
 // The dashboard recommends one hero pool across modes. Compare each profile's
 // combined per-10 rate instead of filtering players by a similar QP/Comp split.
 for(const key of new Set(accepted.flatMap(r=>Object.keys(r.metrics||{})))){
  const values=accepted.map(r=>r.metrics?.[key]).filter(Number.isFinite);
  if(values.length>=3)metrics[key]={n:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,median:median(values),q25:quantile(values,.25),q75:quantile(values,.75)};
 }
 const qpMedian=median(accepted.map(r=>r.qpShare));
 return {division,scope:division===null?'mixed-rank':'same-rank',n:accepted.length,metrics,qpMedian,players:accepted.map(r=>({tag:r.tag,name:r.displayName,url:r.url,n:r.n,hours:r.time/3600,qpShare:r.qpShare,division:r.division,tier:r.tier,at:r.at}))};
}

const seeds=["AboGhazi-2346","Aherion-21580","AlexPain-21138","Apaath-21713","ArgoDerg-1910","AskingHippos-1799","Atlantic-11216","Auriferous-11898","Axe-22261","Ballenslicke-2735","Balzweet-2529","Berg-12534","BootyBlunder-2413","BreadSticks-21938","Capresis-1913","CatMomTM-1707","Chirix-11271","Cloudy-22747","Cnewton69-2711","CoochMooch-1201","Crayonie-3476","Cucumber-11794","Cypress-21239","D1HATER-1917","Dabrofin-1742","Derek-13115","DestinyHawk-11178","Dimpy-11558","Dionysus-12334","DjAshTray-1471","Dolphino-21393","Ender-16542","Espeon-21146","FOCUSKKMERCY-2148","FistofYang-11733","Foirr-1356","Full-21296","GameMoment22-1723","Gothic-2280","Granemann-1236","HangPik-2634","Hoen-21973","Hypnoti-2783","Impo077-2603","Jhin-41137","Jimbob-11966","JinjiKitty-1114","Juggler-21820","JunKz-21197","JustManny-1502","KLEZZ-21843","Kami-12215","Kevin-113984","KfcBucket-21842","LEOG-11317","LOLǃ-1232","LexaStepOnMe-2467","LindyBoy-1355","Linguine-11141","MaZwen-2490","Magnus-24769","Mari-23195","Markoos-11444","Masa-31827","MaxCallesen-2947","Monky-11559","MrOctomelon-1118","Mumin-21273","N1sizumiTTV-1723","NH3-31846","Nanox-21305","Nel-22221","NoodleKitty-11324","Novelle-21664","ObamaCubed-1348","Overlord-21532","Oxydz-2269","ParkinsonAim-3113","Pierric-2216","Pocket-21650","QasimC4-2146","Raiqu-21161","RemD5653-2971","Residentslep-2687","ReticleBlind-1694","Ricebowl-11423","RichHomie-11409","Risaiah-11794","S8mm-1250","SHIROKIbtw-2291","SadboyKyiiju-2169","Sayner-21749","Scubasteven-1511","Scubillas26-1471","Simon-212915","SmaugTheFrog-1937","SoloWing-11646","Soren1446-11924","Speedie-21333","StrawHatTosh-1933","Syloph-2662","Sympathy-1317","Talieson-1393","Tarrelkam-2273","Tentalex-2839","TheDudeMan-11185","Thebiznesman-1341","Thelegend27-23417","ThemmeFaetal-1918","Tilin-11847","Vanish-21559","Vizmar-2331","Vleesch-2872","WILLYLORD3-2673","Wild-12770","Wonderlightz-2325","Wormgirl-11701","YASLEY-1208","Yaya-22319","asuna-15311","avi-12585","blink-22514","brandeen-1358","bruhsauce-1637","chaewon-11245","cheze-11184","cipEfOetsaT-2573","door-21919","drochila345-2508","eggs-11411","goyim-11661","göran-21623","josef-22206","kutXryu-1905","lavanknee-1120","mrlolas-1683","poidah-1984","pooken-11209","quAKr-11418","rest-11902","rock3003-21705","santaclau321-2754","sealion-21280","shellcia-2241","shinknown-3184","shugaze-2335","sightsync-2904","sprEEEzy-2240","springi-21890","strata-11224","tamapul-3536","trey-13385","trollty-2798","winton-21544","ŦKorkenŦ-2908","しんばくん-3343","뿌붕웅-3119"];
const friends=['Necoy-2548','Johnnei-2958','Maeryll-2831','Myaaw-2156','Rheonry-2804','Teilya-2311'];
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
async function sharedPool(platform,heroes){
 if(typeof location==='undefined')return null;
 const cached=sharedLoads.get(platform);if(cached&&Date.now()-cached.at<15*60000)return cached.task;
 const task=(async()=>{try{
  const response=await fetch('https://raw.githubusercontent.com/Necoyo/hero-coach/main/references/'+platform+'.json',{credentials:'omit',signal:AbortSignal.timeout(20000)});
  if(!response.ok)return null;const p=expandReferencePool(await response.json()),now=Date.now();
  if(p?.version!==1||p.platform!==platform||!Array.isArray(p.rows)||!Number.isFinite(p.at)||p.at>now||now-p.at>MAX_AGE)return null;
  const roles=new Map(heroes.map(h=>[h.key,h.role]));
  p.rows=p.rows.filter(r=>r&&typeof r.tag==='string'&&r.platform===platform&&roles.get(r.hero)===r.role&&Number.isFinite(r.at)&&r.at<=now&&now-r.at<=MAX_AGE&&r.n>=5&&r.time>=1800&&Number.isFinite(r.qpShare)&&r.qpShare>=0&&r.qpShare<=1&&r.metrics&&typeof r.metrics==='object');
  if(!p.rows.length)return null;p.shared=true;return p;
 }catch{return null;}})();sharedLoads.set(platform,{at:Date.now(),task});return task;
}
async function pool(platform,heroes,progress){
 let old=pools.get(platform)||read(platform);
 const shared=await sharedPool(platform,heroes);
 if(shared&&(!old||Date.now()-shared.at<MAX_AGE||shared.at>old.at)){old=shared;pools.set(platform,old);try{localStorage.setItem('hero-coach-direct-pool-v3-'+platform,JSON.stringify(old));}catch{}}
 if(old?.shared&&Date.now()-old.at<MAX_AGE)return old;
 const tags=[...new Map([...encountered,...seeds].map(tag=>[tag.toLowerCase(),tag])).values()];
 if(old&&Date.now()-old.at<6*3600000&&tags.every(t=>old.tags?.includes(t.toLowerCase())))return old;
 if(pending.has(platform)){await pending.get(platform);return pool(platform,heroes,progress);}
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
 const src=subject?{body:{summary:subject.summary},at:Date.now()}:await getProfile(tag,platform);

 const order=['bronze','silver','gold','platinum','emerald','diamond','master','grandmaster','champion'];
 const ownRows=heroes.map(hero=>({hero,own:subject?(subject.rows[hero.key]||{reject:'No personal hero sample'}):extract(src.body,tag.replace(/#(\d+)$/,'-$1'),platform,hero.key,hero.role,src.at)}));
 function batch(p,partial=false){
  const result={state:'ready',partial,at:Date.now(),heroes:{}};
  const byHero=new Map();for(const row of p.rows){if(!byHero.has(row.hero))byHero.set(row.hero,[]);byHero.get(row.hero).push(row);}const poolPlayers=new Set(p.rows.map(r=>r.playerId||r.tag.toLowerCase())).size;
  for(const {hero,own}of ownRows){
   if(own.reject){result.heroes[hero.key]={state:'unavailable',message:own.reject};continue;}
   const benchmark=benchmarkRank(src.body.summary,platform,hero.role);
   const target=order[Math.min(order.indexOf(benchmark.division)+1,order.length-1)];
   const candidates=byHero.get(hero.key)||[];const current=summarize(candidates,own,benchmark.division);current.scope=benchmark.source==='role'?'same-rank':'target-rank';
   result.heroes[hero.key]={version:2,state:'ready',partial,own,benchmark,current,broader:summarize(candidates,own,null),target:summarize(candidates,own,target),at:p.at,poolAt:p.at,checked:p.checked,discovered:p.discovered,errors:p.errors,shared:Boolean(p.shared),poolPlayers,cohortCap:p.cohortCap||null};
  }return result;
 }
 const cached=pools.get(platform)||read(platform);if(cached&&Date.now()-cached.at<MAX_AGE)progress(batch(cached,true));
 const p=await pool(platform,heroes,status=>{if(status.rows)progress(batch(status,true));else progress(status);});return batch(p);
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
 if(referencePending.has(key)||(old?.at&&Date.now()-old.at<(old.state==='error'?5:15)*60000))return;
 referencePending.add(key);
 const update=batch=>{referenceBatch[key]=batch;
  if(batch.state==='ready')for(const [hero,r]of Object.entries(batch.heroes||{}))referenceCache[key+'|'+hero]=r;
  if([account.player.toLowerCase(),account.platform].join('|')!==key)return;
  if(batch.state==='ready'||batch.state==='error')render();else if(selectedHero){const hero=catalog.find(h=>h.key===selectedHero),panel=byId('referencePanel');if(hero&&panel)panel.replaceWith(renderReferences(hero));}
 };
 update({state:'loading',checked:0,discovered:0,message:"Checking your role ranks"});
 try{update(await browserReferences.collect(tag,platform,catalog,update,referenceSubject()));}
 catch(e){update({state:'error',message:e.message,at:Date.now()});}
 finally{referencePending.delete(key);}
}

function queueReferences(){void loadReference();}
function renderReferences(hero){
 const panel=node('section','','reference-panel');panel.id='referencePanel';panel.append(node('h4','Same-hero performance comparison'));
 const a=performanceAssessment(hero);panel.append(node('p',a.reason));
 panel.append(comparisonTable(hero,a));
 
 const details=node('details');details.append(node('summary','Sources and assessment limits'));details.append(node('p','Each public reference player counts once. The public hero meta endpoint supplies win, pick and ban rates, not role-rank healing, damage or deaths percentiles, so per-10 peer comparisons use collected public career profiles. Quick Play and Competitive are combined into one per-10 profile; mode mix does not filter out otherwise comparable players. Unknown role ranks use the highest available competitive rank, then Platinum 5 as a default target. Reference players keep their actual role ranks. Averages cover a division, not an exact tier. Broader mixed-rank comparisons receive less weight. No official promotion targets.'));details.append(node('p','Personal metric contribution: '+(a.state==='unavailable'?'Unavailable — '+a.reason:fmt(a.score)+' points. '+a.reason)+'. Population context is capped at ±2 points; personal metrics at ±12 before confidence adjustment. Every metric uses its same-hero peer median and spread; a severe core-stat deficit cannot be fully hidden by stronger outputs. These are coaching heuristics, not a validated prediction model.'));
 const r=referenceResult(hero.key);if(r?.poolPlayers)details.append(node('p','Shared pool: '+r.poolPlayers+' unique public profiles. Your comparison uses only compatible same-hero measurements; the total pool is not your sample size.'+(r.cohortCap?' A maximum of '+r.cohortCap+' players per hero/rank/season is retained.':'')));if(r)details.append(node('p',(r.shared?'Shared GitHub reference cache. ':'Direct browser reference collection. ')+'Reference check: '+date(r.poolAt||r.at)+'. Known current role rank does not establish historical rank or Quick Play MMR. Reference players are a collected sample, not the whole player population.'));
 for(const p of a.group?.players||[]){const link=node('a',(p.name||p.tag.replace(/-(\d+)$/,'#$1'))+' · '+fmt(p.hours)+' h');link.href=p.url;link.target='_blank';link.rel='noopener noreferrer';const line=node('p');line.append(link);details.append(line);}panel.append(details);return panel;
}

let catalog = [{"key":"ana","name":"Ana","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/985b06beae46b7ba3ca87d1512d0fc62ca7f206ceca58ef16fc44d43a1cc84ed.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]},{"key":"anran","name":"Anran","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/2c38b41d79a1ce9a08b9ad8eb7edf3ff819bd448af16a5815be8c7fdb7203aa0.png","role":"damage","subrole":"flanker","gamemodes":["quickplay"]},{"key":"ashe","name":"Ashe","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4076bbaa2eb52a0bfe612434071e56e7702d5454473dbbea2f9e392a9d997a94.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay","stadium"]},{"key":"baptiste","name":"Baptiste","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/d4e6f1ca45d9f88fa89260787397f141a6f007b14e5b26698883b6a17bab9680.png","role":"support","subrole":"tactician","gamemodes":["quickplay"]},{"key":"bastion","name":"Bastion","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4ede795c2a681aaccfa72d0c901cba0cb8a2c292fd6a97b2ba9faed161c2d184.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"brigitte","name":"Brigitte","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/795fba91376d87d441a7f359ae12a3175dfa95825ccc4414cc6b95b129fc4cb0.png","role":"support","subrole":"survivor","gamemodes":["quickplay","stadium"]},{"key":"cassidy","name":"Cassidy","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/9240cd64cc8ef58df9acbf55204ab1b5d8578f743fda5931f0dbccbd75ab841b.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay","stadium"]},{"key":"dmon","name":"D.Mon","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a46c60b8562fdbd0b8308396d0808f7606fba208bc67cccf3f82fe56d2c73b9d.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay"]},{"key":"doctrine","name":"Doctrine","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/2492a15c575c12314907d0d77501ec337b4d56796bc7f03e5dfb50d415612bae.png","role":"support","subrole":"survivor","gamemodes":["quickplay"]},{"key":"domina","name":"Domina","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/1161c112292c56c052c0ae711792fcde06e3251b98bc9709e582dd7585b5dcd6.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay"]},{"key":"doomfist","name":"Doomfist","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ff5c54f43ad253c7faeda9c4ed31d42582ea6b19205d197866f3dd0c0aa14c16.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"dva","name":"D.Va","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/df5a5532862d9292634fb3dc0e51a4705aa601de65e5e815513ccc663d84de56.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"echo","name":"Echo","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/d4f2d5b0c2b7e82d61353186c5f23152ccba9d3569b50839aa580dca3e9114ba.png","role":"damage","subrole":"recon","gamemodes":["quickplay"]},{"key":"emre","name":"Emre","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/c51e2f698138861c0e3b6cfab3c3ca9d67fd709be175e7c397aa6f2649712a30.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"freja","name":"Freja","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/811963897c352d9f178bec882d94bd0281074feee7c429c5145b6b8ea8ebe862.png","role":"damage","subrole":"recon","gamemodes":["quickplay","stadium"]},{"key":"genji","name":"Genji","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/156b12c20b1aea872c1eeb5bb37a7de1047b2ab30ecefd0663a8925badde1ea8.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"hanzo","name":"Hanzo","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/78b61c3e806fb26b02b8980fba62189155074fc15bd865b0883268e546030be5.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay"]},{"key":"hazard","name":"Hazard","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ca48b96dbae6ea7f58ce8a5e73513c8c62b1685bdbf258020fb78bb21a008b5f.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"illari","name":"Illari","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ce42d1455e03e79f321345fea84b27a8918b5db8bd7ab9b2ca9e569606ede9e4.png","role":"support","subrole":"survivor","gamemodes":["quickplay"]},{"key":"jetpack-cat","name":"Jetpack Cat","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/03a184cd0de27091e0099ac22635ad9615a8f6997881a5c25cc5f2444764f729.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]},{"key":"junker-queen","name":"Junker Queen","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/06eeecb359f311f43a8f5121d4f9f3a93c565d70b30e94ef543c05596c9a39dc.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"junkrat","name":"Junkrat","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/7660b9fc6f25f30858fdd8797fe0d52b2306f1e78fef99843f58a274e69af046.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"juno","name":"Juno","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/c0167d251e57b0aa2b1e16c37d87f0e7c77263db9dd0503d77b5f2589bf3e4a0.png","role":"support","subrole":"survivor","gamemodes":["quickplay","stadium"]},{"key":"kiriko","name":"Kiriko","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/408603fe037e8576078eaac5eab2fb251489ced4003b11f5f522776d43d0b83d.png","role":"support","subrole":"medic","gamemodes":["quickplay","stadium"]},{"key":"lifeweaver","name":"Lifeweaver","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/3376515cebed0904012e67e956f6d1b9c12e03da642845eeaf787b7e4c7b339d.png","role":"support","subrole":"medic","gamemodes":["quickplay"]},{"key":"lucio","name":"Lúcio","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/040bb13f5123ab93faad2f95627ba184608aef4b2469a4d3003859c7087df044.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]},{"key":"mauga","name":"Mauga","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/33d39bb439c08975197fc52eff4874716839711b5356c4fdc174f9c24bac1d0e.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay"]},{"key":"mei","name":"Mei","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4a55ced3bd597fb08e0fde9dc007f8543ac616ba98ca3db9b0e4d871a8ae17f8.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"mercy","name":"Mercy","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/3bfb8bd8ec827e53d870f1238ab73d8aa1f5dbfbcfaaf7f96ffcd35b5c6102ab.png","role":"support","subrole":"medic","gamemodes":["quickplay","stadium"]},{"key":"mizuki","name":"Mizuki","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a9733c2367e0cbd70b9316fd2e1e17028653ec56d0051ea6ff098531dc4f99fc.png","role":"support","subrole":"survivor","gamemodes":["quickplay"]},{"key":"moira","name":"Moira","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/f48f8485056d5d00dad195859188d23e50f7126b8b08b5646f46ef1b42f5e1de.png","role":"support","subrole":"medic","gamemodes":["quickplay","stadium"]},{"key":"orisa","name":"Orisa","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a73958a28551f5254f3ab3f97c5f5f8d698a95c0b6a515d1a2b1caac169205a6.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay","stadium"]},{"key":"pharah","name":"Pharah","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/60ac2d5de4a6d34644d8872233da402f1436c87f804bb11a21661bb30bf4a51f.png","role":"damage","subrole":"recon","gamemodes":["quickplay","stadium"]},{"key":"ramattra","name":"Ramattra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ddef7c9fb8ce4256e8508196b486f81950efe7aaa6cf27fec4668beb4cd15774.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"reaper","name":"Reaper","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/dc6ff07ac790c00dc95a40882449617bb6e0e38906b353a630cffe0c815270a9.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"reinhardt","name":"Reinhardt","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/551fbe070c16fdfcc17f7f1de63af22c53e7d2f1340fc2f3172441504527bc4e.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"roadhog","name":"Roadhog","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/89ddf07e4b619ed96169042e296a1b8856d102746f35add88284b44a9a5a6a03.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay"]},{"key":"shion","name":"Shion","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/070481cf871590a2b45a51d1335f9fe3d65eb4e4d361ecdd998b34fae2ed65d5.png","role":"damage","subrole":"flanker","gamemodes":["quickplay"]},{"key":"sierra","name":"Sierra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4bfd3d8b95844231115cb5bf4db03344c71bc3e865189c52403b2dc51438e63a.png","role":"damage","subrole":"recon","gamemodes":["quickplay"]},{"key":"sigma","name":"Sigma","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a4c032fa466c9a6d9c6974747635d7ef910027f91cd58892af0c899db565f92d.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"sojourn","name":"Sojourn","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/82b8c1b8765dcb9a0ba16e343c3516bf324c771ac81e9878473280216e70a889.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay","stadium"]},{"key":"soldier-76","name":"Soldier: 76","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/c93b5f0a528c40473188f77cc2a267aee7d5b6cf5c9e104105d634b4388674e2.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"sombra","name":"Sombra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/47727b02a16e3bd7b2447d86ae1edf11587bc320b2aecb4f2f16a7ca4ad4e8a0.png","role":"support","subrole":"tactician","gamemodes":["quickplay"]},{"key":"symmetra","name":"Symmetra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ebec57e8bd68b3d4383edfeb34f8f52dd0b94a6467d594c2fee722e8a97c32aa.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"torbjorn","name":"Torbjörn","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ce17118cedc29b0d2ac1e059666bed36b9531c85079b0b894bb402d12c917ba9.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"tracer","name":"Tracer","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4504f6f15cb3feaa92ecd38e01dcf751cb5abdac2e0bb52d0555727e53277502.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"vendetta","name":"Vendetta","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/cf8ffb52b6f315546d5e94e9d6defad5a2c570798776956de23f47536f9529da.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"venture","name":"Venture","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/dcab9123f5f55df22e54d4e797de43c71b917e0149dd059a7fd6136f48464cd0.png","role":"damage","subrole":"flanker","gamemodes":["quickplay"]},{"key":"widowmaker","name":"Widowmaker","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/6e4702b45f196aaf51555cf57327322721f45458b17f5f0643ed008a88378259.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay"]},{"key":"winston","name":"Winston","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/46a10db3aa908c590ddc4e7606376a88143d1f1306ecfbea043263040f9529a5.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"wrecking-ball","name":"Wrecking Ball","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/9ef1d58867136e0b26f928d896000b9dab216118f6e2f59e53f2e975e1e27afa.png","role":"tank","subrole":"initiator","gamemodes":["quickplay"]},{"key":"wuyang","name":"Wuyang","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4959500b495b35c0908be2abda56b53f2601b2c5cc39a1cfde8df1bffd38d66d.png","role":"support","subrole":"survivor","gamemodes":["quickplay","stadium"]},{"key":"zarya","name":"Zarya","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/9b6f63cc66ddf9d5e0862173c733cc0d2e574c5c89357798d91b93b2f95a7080.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay","stadium"]},{"key":"zenyatta","name":"Zenyatta","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/7d1546b1541a8afc39353f9337a408d6275a141b0432b7e560ef61579996b0fc.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]}];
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
