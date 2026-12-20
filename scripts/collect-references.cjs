'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const {extract, competitiveRankSet, normalizeRankRecord, heroes, friends, excludedReference, peerMaxAge, peerGroup, tankProtectionLimits} = require('../assets/js/00-peer-profiles.js');
const HOUR=3600000;
const validDivisions=new Set(['bronze','silver','gold','platinum','emerald','diamond','master','grandmaster','champion']);
const commonNames=['Player','Adventurer','Hero','Shadow','Luna','Alex','Nova','Ghost','Phoenix','Loki','Zero','Ace','Wolf','Dragon','Ninja','Angel','Raven','Sam','Max','John','Jack','Mike','David','Chris','Sky','Star','Echo','Kai','Yuki','Sakura','Kira','Ryu','Neko','Mochi','Cookie','Potato','Blue','Red','Green','Orange','Purple','Pink','Happy','Lucky','Mercy','Moira','Ana','Genji','Hanzo','Reinhardt','Tracer','Dva','Sigma','Lucio','Kiriko','Juno','Brigitte','Widowmaker','Soldier','Reaper','Maya','Nyx','Rain','Snow','Frost','Blaze','Storm','Moon','Sun','Chill','Sleepy','Dream','Night','Demon','Doom','Angel','Falcon','Tiger','Bear','Panda','Kitty','Cat','Fox','Bee','Dog','Hunter','Silent','Unknown','Anonymous','Mystic','Cosmic','Galaxy','Eclipse','Light','Dark','Void','Silver','Gold','Platinum'];
const normalizeId=id=>{try{return decodeURIComponent(String(id)).trim();}catch{return '';}};
const isBlizzardId=id=>/^[a-f0-9]{16,64}\|[a-f0-9]{16,64}$/i.test(normalizeId(id));
const validTag=id=>/^.{1,40}-\d{3,12}$/u.test(id);
const identity=id=>isBlizzardId(id)?normalizeId(id).toLowerCase():String(id).toLowerCase();
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const hashes=new WeakMap();
function rowIdentity(row){
 if(row.playerHash)return row.playerHash;
 if(!hashes.has(row))hashes.set(row,hash(identity(row.playerId||row.tag)));
 return hashes.get(row);
}
const platforms=['pc','console'];
const tankHeroes=new Set(heroes.filter(h=>h.role==='tank').map(h=>h.key));
function cacheRows(rows){
 return rows.flatMap(r=>{
  const name=r.displayName||(validTag(r.tag)?r.tag:null);
  const partition=r.partition??(name?peerGroup(name):null);
  if(partition===null||!Number.isInteger(r.season))return [];
  const {platform,hero,role,division,season,n,time,at,metrics}=r;
  return [{playerHash:rowIdentity(r),partition,platform,hero,role,division,season,n,time,at,metrics}];
 });
}
function unpack(p){
 if(!p)return [];
 if(p.version===1)return Array.isArray(p.rows)?p.rows:[];
 if(p.version!==2||!Array.isArray(p.fields)||!Array.isArray(p.profiles)||!Array.isArray(p.rows))return [];
 const rates=a=>Object.fromEntries(p.fields.flatMap((k,i)=>Number.isFinite(a?.[i])?[[k,a[i]]]:[]));
 return p.rows.flatMap(x=>{const t=p.profiles[x[0]];return t?[{tag:t[0],playerId:t[0],displayName:t[1],url:t[2],discoverySource:t[3],sourceUpdatedAt:t[4],platform:p.platform,hero:x[1],role:x[2],division:x[3],tier:x[4],season:x[5],n:x[6],time:x[7],at:x[8],qpShare:x[9],metrics:rates(x[10]),modeMetrics:{quickplay:rates(x[11]),competitive:rates(x[12])},modeTimes:{quickplay:x[13],competitive:x[14]}}]:[];});
}
function capRows(rows,now=Date.now()){
 const latest=new Map();for(const r of rows){if(!r||!Number.isFinite(r.at)||r.at>now||now-r.at>peerMaxAge||r.n<5||r.time<1800)continue;const k=[rowIdentity(r),r.platform,r.hero,r.season??'unknown'].join('|');if(!latest.has(k)||latest.get(k).at<r.at)latest.set(k,r);}
 // A named legacy row and a discovered opaque ID can identify the same player.
 // Drop the legacy name whenever canonical rows of that name exist; never count both.
 const canonicalNames=new Set([...latest.values()].filter(r=>isBlizzardId(r.tag)).map(r=>(r.displayName||'').toLowerCase()).filter(Boolean));
 return [...latest.values()].filter(r=>!validTag(r.tag)||!canonicalNames.has(r.tag.replace(/-\d+$/,'').toLowerCase()));
}
function replaceMeasurements(rows,replacement,playerHash){
 const seasons=new Set(replacement.map(row=>row.season));
 return rows.filter(row=>rowIdentity(row)!==playerHash||(seasons.size&&!seasons.has(row.season))).concat(replacement);
}
// Publish counts and quartiles only. No account names, identifiers or individual
// stat lines are written to the public benchmark. A visitor downloads one group.
function groupSummary(rows,platform,partition,meta={}){
 const byGroup=new Map(), latestSeason={}, uniquePlayers=new Set();
 for(const r of rows){
  const name=r.displayName||(validTag(r.tag)?r.tag:null);
  const rowPartition=r.partition??(name?peerGroup(name):null);
  if(rowPartition===null||rowPartition===partition||!Number.isInteger(r.season))continue;
  if(r.platform!==platform)continue;
  uniquePlayers.add(rowIdentity(r));
  latestSeason[r.hero]=Math.max(latestSeason[r.hero]||0,r.season);
  for(const division of r.division?[r.division,'all']:['all']){
   const key=[r.hero,division,r.season].join('|');
   if(!byGroup.has(key))byGroup.set(key,{n:0,coreN:0,values:{}});
   const group=byGroup.get(key);group.n++;
   if(Number.isFinite(r.metrics.deaths)&&Number.isFinite(r.metrics[r.role==='support'?'healing':'damage']))group.coreN++;
   for(const [metric,v] of Object.entries(r.metrics)){
    if(Number.isFinite(v))(group.values[metric]??=[]).push(v);
   }
  }
 }
 const groups={};
 for(const [key,group] of byGroup){
  if(group.n<3)continue;
  const metrics={};
  for(const [metric,values] of Object.entries(group.values)){
   if(values.length<3)continue;
   values.sort((a,b)=>a-b);
   const quantile=q=>{const x=(values.length-1)*q,i=Math.floor(x);return +(values[i]+(values[Math.ceil(x)]-values[i])*(x-i)).toFixed(4)};
   metrics[metric]={n:values.length,median:quantile(.5),q25:quantile(.25),q75:quantile(.75)};
  }
  if(Object.keys(metrics).length)groups[key]={n:group.n,coreN:group.coreN,metrics};
 }
 return {version:3,platform,partition,at:Date.now(),latestSeason,groups,poolPlayers:uniquePlayers.size,...meta};
}
function coverage(rows){const groups={};for(const r of rows){const k=[r.hero,r.division||'unranked',r.season??'unknown'].join('|');const g=groups[k]??={hero:r.hero,role:r.role,division:r.division,season:r.season,players:0,core:0,mitigation:0};g.players++;const primary=r.role==='support'?'healing':'damage';if(Number.isFinite(r.metrics?.deaths)&&Number.isFinite(r.metrics?.[primary]))g.core++;if(Number.isFinite(r.metrics?.mitigation))g.mitigation++;}return Object.values(groups);}
function decode(s){return s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)));}
function discoverAtlas(html){return [...html.matchAll(/<a\b[^>]*class="player-leaderboard__row"[^>]*>[\s\S]*?<\/a>/g)].flatMap(m=>{const row=m[0],name=decode(row.match(/class="player-leaderboard__name"[^>]*>([^<]+)/)?.[1]||''),tag=decode(row.match(/class="player-leaderboard__id"[^>]*>([^<]+)/)?.[1]||''),avatar=row.match(/<img[^>]*src="([^"]+)"[^>]*class="player-leaderboard__avatar"/)?.[1];
 const rankRole=row.match(/player-leaderboard__rank-role-icon--([\w-]+)/)?.[1];
 const division=normalizeRankRecord(decode(row.match(/class="player-leaderboard__rank-label"[^>]*>([^<]+)/)?.[1]||''))?.division;
 return name?[{name,tag:validTag(tag)?tag:null,avatar,rankRole,division}]:[];
});}
function addTankHint(entry,hint){
 if(!hint)return;
 entry.tankHints??={};
 const key=[hint.platform,hint.hero].join('|');
 if(!entry.tankHints[key]?.verified||hint.verified)entry.tankHints[key]=hint;
}
function tankCohortKey({platform,hero,division,season}){
 return [platform,hero,division,season].filter(value=>value!=null).join('|');
}
function tankCore(row){
 return row.role==='tank'&&validDivisions.has(row.division)&&Number.isInteger(row.season)
  &&Number.isFinite(row.metrics?.damage)&&Number.isFinite(row.metrics?.deaths);
}
function tankQueue(eligible,counts,budget,now,retained=()=>false){
 const current=new Map();
 for(const platform of platforms)for(const group of counts[platform]){
  if(group.role!=='tank'||!validDivisions.has(group.division)||!Number.isInteger(group.season))continue;
  const key=tankCohortKey({...group,platform});
  current.set(key,group.core);
  const unspecific=tankCohortKey({...group,platform,season:null});
  current.set(unspecific,Math.max(current.get(unspecific)||0,group.core));
 }
 const buckets=new Map();
 for(const entry of eligible){
  let best=null;
  for(const hint of Object.values(entry.tankHints||{})){
   if(now-hint.at>28*24*HOUR||!tankHeroes.has(hint.hero)||!validDivisions.has(hint.division)||retained(entry,hint))continue;
   const key=tankCohortKey(hint);
   const count=current.get(key)||0;
   if(!best||count<best.count)best={key,count};
  }
  if(!best)continue;
  if(!buckets.has(best.key))buckets.set(best.key,{count:best.count,entries:[]});
  buckets.get(best.key).entries.push(entry);
 }
 const selected=[],limit=Math.floor(budget*.6);
 while(selected.length<limit){
  const bucket=[...buckets.values()].filter(b=>b.entries.length).sort((a,b)=>a.count-b.count)[0];
  if(!bucket)break;
  selected.push(bucket.entries.shift());
  bucket.count+=.5; // A hint does not guarantee a current ranked sample.
 }
 const seen=new Set(selected);
 return {targeted:selected.length,queue:[...selected,...eligible.filter(e=>!seen.has(e))].slice(0,budget)};
}
function targetedTankNames(names,counts,now,limit){
 const leads=names.flatMap(([name,entry])=>{
  const tankHints={};
  for(const [avatar,hints] of Object.entries(entry.atlasHints||{})){
   if(entry.matchedAvatars?.[avatar]>now-7*24*HOUR)continue;
   for(const hint of Object.values(hints))if(now-hint.at<24*HOUR)tankHints[tankCohortKey(hint)]=hint;
  }
  return Object.keys(tankHints).length?[{name,entry,tankHints}]:[];
 });
 return tankQueue(leads,counts,Math.ceil(limit/.6),now).queue.slice(0,limit).map(({name,entry})=>[name,entry]);
}
function readJSON(path,fallback){try{return JSON.parse(fs.readFileSync(path,'utf8'));}catch{return fallback;}}
async function main(){
 const cachePath=process.env.MEASUREMENT_CACHE;
 const state=readJSON(cachePath&&cachePath+'.discovery',null)||readJSON('references/discovery.json',{version:1,run:0,players:{},names:{},cursor:0});
 const previousReport=readJSON('references/coverage.json',{});
 state.run=(previousReport.run||state.run||0)+1;state.names??={};state.players??={};
 const now=Date.now(),deadline=now+38*60000,budget=Number(process.env.PROFILE_BUDGET||1400);
 const saved=cachePath?readJSON(cachePath,null):null;
 const old=Object.fromEntries(platforms.map(platform=>{
  const legacy=unpack(readJSON('references/'+platform+'.json',null));
  const cachedSeasons=new Map();
  for(const row of saved?.[platform]||[]){
   const key=rowIdentity(row);
   if(!cachedSeasons.has(key))cachedSeasons.set(key,new Set());
   cachedSeasons.get(key).add(row.season);
  }
  const unread=legacy.filter(row=>{
   if(!isBlizzardId(row.tag))return false;
   const seasons=cachedSeasons.get(rowIdentity(row));
   return seasons?!seasons.has(row.season):!(state.players[identity(row.tag)]?.checkedAt>row.at);
  });
  return [platform,saved?.[platform]?[...saved[platform],...unread]:legacy];
 }));
 const rows={pc:[...old.pc],console:[...old.console]};let lastStart=0,gate=Promise.resolve(),stop=false,requests=0,errors=0,publicProfiles=0,added=0,checked=0;
 const usableBefore=Object.fromEntries(platforms.map(platform=>[platform,capRows(old[platform],now)]));
 const coverageBefore=Object.fromEntries(platforms.map(platform=>[platform,saved?coverage(usableBefore[platform]):previousReport.platforms?.[platform]?.groups||[]]));
 const retainedTank=new Set(),existingTank=new Set(),protectionBackfill=new Set();
 for(const row of [...usableBefore.pc,...usableBefore.console]){
  if(!tankCore(row))continue;
  const key=rowIdentity(row)+'|'+tankCohortKey(row);
  existingTank.add(key);
  const metrics=Object.keys(row.metrics);
  if(metrics.some(key=>tankProtectionLimits[key])&&!metrics.some(key=>key.startsWith('tank-protection:')))protectionBackfill.add(rowIdentity(row));
  if(now-row.at<peerMaxAge-4*24*HOUR)retainedTank.add(key);
 }
 const rankedIds={pc:new Set(),console:new Set()},measuredIds={pc:new Set(),console:new Set()};
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 async function request(url,attempt=0){gate=gate.then(async()=>{await sleep(Math.max(0,1100-(Date.now()-lastStart)));lastStart=Date.now();});await gate;if(stop)throw Error('Collection paused');requests++;
  const response=await fetch(url,{signal:AbortSignal.timeout(20000),headers:{'User-Agent':'HeroCoach-public-reference-collector/2.0 (github.com/Necoyo/hero-coach)'}});
  if(!response.ok){if((response.status===429||response.status===503)&&attempt===0){const retry=response.headers.get('retry-after'),seconds=Number(retry),delay=retry?(Number.isFinite(seconds)?seconds*1000:Date.parse(retry)-Date.now()):15000;if(Number.isFinite(delay)&&delay<=60000){gate=gate.then(()=>sleep(Math.max(15000,delay)));return request(url,1);}}if(response.status===429||response.status===403||response.status===503)stop=true;const e=Error('HTTP '+response.status);e.status=response.status;throw e;}return response;
 }
 function addName(name,avatar,origin,hint){
  if(!name||name.length>40)return;
  const n=state.names[name]??={at:0,total:0,avatars:[],origin};
  if(avatar&&!n.avatars.includes(avatar))n.avatars.push(avatar);
  n.avatars=n.avatars.slice(-10);
  if(hint&&avatar){
   n.atlasHints??={};
   n.atlasHints[avatar]??={};
   n.atlasHints[avatar][hint.platform+'|'+hint.hero]=hint;
   for(const key of Object.keys(n.atlasHints))if(!n.avatars.includes(key))delete n.atlasHints[key];
  }
 }
 for(const tag of friends){const k=identity(tag);state.players[k]??={id:tag,name:tag.replace(/-\d+$/,''),origin:'seed',discoveredAt:now};addName(tag.replace(/-\d+$/,''),null,'seed');}
 // OverFast searches exact, case-sensitive display names. Query common names
 // in lower, title and upper case so one spelling does not define the sample.
 const searchNames=new Set(commonNames.flatMap(name=>[name,name.toLowerCase(),name.toUpperCase()]));
 for(const name of searchNames)addName(name,null,'name-search');
 const selected=heroes.filter((h,i)=>h.role!=='tank'&&i%3===(state.run-1)%3);
 const tankPlatform=platforms[(state.run-1)%platforms.length];
 const urls=[
  ...[...tankHeroes].flatMap(hero=>[0,1].map(page=>({platform:tankPlatform,hero,page}))),
  ...Array.from({length:8},(_,i)=>({platform:'pc',page:i})),
  ...selected.map(h=>({platform:'pc',hero:h.key,page:(state.run-1)%3}))
 ];
 for(const {platform,hero,page}of urls){
  if(stop||Date.now()>deadline)break;
  try{
   const query=new URLSearchParams({platform,page});if(hero)query.set('hero',hero);
   const r=await request('https://ow-atlas.com/top-500?'+query);
   for(const p of discoverAtlas(await r.text())){
    const hint=tankHeroes.has(hero)&&p.rankRole==='tank'&&p.division?{platform,hero,division:p.division,at:now}:null;
    addName(p.name,p.avatar,'hero-leaderboard',hint);
    if(p.tag){
     const entry=state.players[identity(p.tag)]??={id:p.tag,name:p.name,origin:'hero-leaderboard',discoveredAt:now};
     addTankHint(entry,hint);
    }
   }
  }catch(e){errors++;console.log('Discovery page unavailable: '+e.message);}
 }
 let names=Object.entries(state.names).filter(([name,n])=>!excludedReference(name)&&now-n.at>12*HOUR).sort(([a,x],[b,y])=>x.at-y.at||hash(a+state.run).localeCompare(hash(b+state.run)));
 // Balance open name searches with leaderboard-observed names so discovery is
 // not dominated by the highest-ranked accounts.
 const tankNames=targetedTankNames(names,coverageBefore,now,36);
 const targetedNames=new Set(tankNames.map(([name])=>name));
 const generic=names.filter(([name,n])=>!targetedNames.has(name)&&n.origin==='name-search'),observed=names.filter(([name,n])=>!targetedNames.has(name)&&n.origin!=='name-search');
 names=[...tankNames];while(names.length<72&&(generic.length||observed.length)){if(generic.length&&(names.length%2===0||!observed.length))names.push(generic.shift());else if(observed.length)names.push(observed.shift());else names.push(generic.shift());}
 for(const [name,n]of names){if(stop||Date.now()>deadline)break;try{
  const matchedIds=new Map();
  const searchPage=async offset=>{const url='https://overfast-api.tekrop.fr/players?name='+encodeURIComponent(name)+'&limit=200&offset='+offset+'&order_by=last_updated_at%3Adesc',response=await request(url),j=await response.json();if(!Array.isArray(j.results))return Number(j.total)||0;n.total=Number(j.total)||n.total||0;
   for(const p of j.results){const id=normalizeId(p.blizzard_id||p.player_id);if(!p.is_public||!isBlizzardId(id))continue;const k=identity(id),match=n.avatars.includes(p.avatar);if(!state.players[k]){state.players[k]={id,name:p.name,origin:match?'hero-leaderboard':n.origin,discoveredAt:now};added++;}const e=state.players[k];e.sourceUpdatedAt=p.last_updated_at?Number(p.last_updated_at)*1000:null;e.observed=Boolean(e.observed||match);
    if(match){
     for(const hint of Object.values(n.atlasHints?.[p.avatar]||{}))addTankHint(e,hint);
     if(!matchedIds.has(p.avatar))matchedIds.set(p.avatar,new Set());
     matchedIds.get(p.avatar).add(k);
    }
   }
   return n.total;};
  const total=await searchPage(0);let cursor=Number.isInteger(n.cursor)?n.cursor:200;if(cursor<=0||cursor>=total)cursor=200;
  const offsets=[...new Set([cursor,cursor+200])].filter(offset=>offset<total);
  for(const offset of offsets){if(stop||Date.now()>deadline)break;await searchPage(offset);}
  n.matchedAvatars??={};
  for(const [avatar,ids] of matchedIds)if(ids.size===1)n.matchedAvatars[avatar]=now;
  for(const avatar of Object.keys(n.matchedAvatars))if(!n.avatars.includes(avatar))delete n.matchedAvatars[avatar];
  n.cursor=total>200?cursor+offsets.length*200:0;if(n.cursor>=total)n.cursor=200;n.at=Date.now();
 }catch(e){errors++;console.log('Name discovery unavailable: '+e.message);}}
 console.log('Discovery: '+Object.keys(state.players).length+' unique candidate IDs; '+added+' newly discovered.');
 const previousTimes=new Map();for(const r of [...old.pc,...old.console])previousTimes.set(rowIdentity(r),Math.max(previousTimes.get(rowIdentity(r))||0,r.at));
 const observedAt=e=>previousTimes.get(hash(identity(e.id)))||0;
 for(const e of Object.values(state.players))if(observedAt(e))e.usable=true;
 const eligible=Object.values(state.players).filter(e=>!excludedReference(e.id)&&!excludedReference(e.name)).filter(e=>!e.retryAt||e.retryAt<=now).filter(e=>now-(e.checkedAt||observedAt(e))>(saved?24:3)*HOUR);
 // Backfill scope for known tank measurements once, then rotate older profiles.
 const retained=e=>observedAt(e)>0&&now-observedAt(e)<peerMaxAge-4*24*HOUR;
 const priority=e=>{const at=e.checkedAt||observedAt(e);if(saved&&!e.protectionChecked&&protectionBackfill.has(hash(identity(e.id))))return 7;if(!saved&&at&&e.usable&&now-at<4*24*HOUR)return 6;if(!retained(e)&&e.usable&&observedAt(e))return 5;if(!at&&e.observed)return 4;if(!at&&e.sourceUpdatedAt&&now-e.sourceUpdatedAt<90*24*HOUR)return 3;if(!at)return 2;return retained(e)?0:1;};
 eligible.sort((a,b)=>priority(b)-priority(a)||hash(a.id+state.run).localeCompare(hash(b.id+state.run)));
 const {queue,targeted}=tankQueue(eligible,coverageBefore,budget,now,(entry,hint)=>
  retainedTank.has(hash(identity(entry.id))+'|'+tankCohortKey(hint)));
 const targetedIds=new Set(queue.slice(0,targeted).map(entry=>hash(identity(entry.id))));
 console.log('Tank cohort queue: '+targeted+' targeted profile checks, '+(queue.length-targeted)+' general checks.');
 let next=0,targetedChecked=0;
 async function worker(){while(next<queue.length&&!stop&&Date.now()<deadline){const index=next++,entry=queue[index],id=entry.id;try{
  const response=await request('https://overfast-api.tekrop.fr/players/'+encodeURIComponent(normalizeId(id))),payload=await response.json();const fetchedAt=Date.now(),age=Number(response.headers.get('age')||0),at=fetchedAt-Math.max(0,Number.isFinite(age)?age*1000:0);
  entry.checkedAt=fetchedAt;
  const replacement={pc:[],console:[]};
  if(payload.summary&&payload.stats){publicProfiles++;entry.name=payload.summary.username||entry.name;entry.sourceUpdatedAt=Number(payload.summary.last_updated_at)*1000||entry.sourceUpdatedAt||null;
   entry.tankHints={};
   for(const platform of ['pc','console']){
    const rankSet=competitiveRankSet(payload.summary,platform);
    if(Number.isInteger(rankSet.season)&&['tank','damage','support'].some(role=>validDivisions.has(rankSet.roles[role]?.division)))rankedIds[platform].add(identity(id));
    let hasRows=false;
    for(const hero of heroes){const row=extract(payload,id,platform,hero.key,hero.role,at);if(!row.reject&&row.n>=5&&row.time>=1800){hasRows=true;replacement[platform].push({...row,playerId:identity(id),displayName:entry.name,discoverySource:entry.origin,sourceUpdatedAt:entry.sourceUpdatedAt});
     if(tankCore(row))
      addTankHint(entry,{platform,hero:hero.key,division:row.division,season:row.season,at:fetchedAt,verified:true});
    }}
    if(hasRows)measuredIds[platform].add(identity(id));
   }
  }
  // Commit a complete response together. An extraction error leaves the previous
  // measurements intact, while a successful private/empty response removes them.
  if(payload.summary&&payload.stats)entry.protectionChecked=true;
  const playerHash=hash(identity(id));
  for(const platform of platforms)rows[platform]=replaceMeasurements(rows[platform],replacement[platform],playerHash);
  entry.usable=Boolean(replacement.pc.length||replacement.console.length);
  if(!entry.usable)entry.retryAt=fetchedAt+7*24*HOUR;
 }catch(e){errors++;entry.checkedAt=Date.now();entry.retryAt=Date.now()+(e.status===404?7*24*HOUR:6*HOUR);console.log('Profile unavailable ('+e.message+'); previous fresh rows retained.');}
 checked++;if(index<targeted)targetedChecked++;if(checked%50===0)console.log('Fetched '+checked+'/'+queue.length+'; public='+publicProfiles+'; errors='+errors);
 }}
 await Promise.all([worker(),worker(),worker()]);
 fs.mkdirSync('references',{recursive:true});
 const report={version:1,at:Date.now(),run:state.run,candidates:Object.keys(state.players).length,newlyDiscovered:added,attempted:checked,publicFetched:publicProfiles,qualityThisRun:{roleRankedProfiles:Object.fromEntries(Object.entries(rankedIds).map(([k,v])=>[k,v.size])),profilesWithHeroMeasurements:Object.fromEntries(Object.entries(measuredIds).map(([k,v])=>[k,v.size])),newTankCoreSamples:0,newTargetedTankCoreSamples:0},requests,errors,rateLimited:stop,targetedTankChecks:targetedChecked,retentionDays:peerMaxAge/(24*HOUR),platforms:{}};
 const nextCache={};
 for(const platform of ['pc','console']){
  const final=capRows(rows[platform]),groups=coverage(final),players=new Set(final.map(rowIdentity)).size;
  nextCache[platform]=cacheRows(final);
  if(!measuredIds[platform].size&&previousReport.platforms?.[platform]){
   report.platforms[platform]=previousReport.platforms[platform];
   continue;
  }
  for(const row of final){
   if(!tankCore(row)||existingTank.has(rowIdentity(row)+'|'+tankCohortKey(row)))continue;
   report.qualityThisRun.newTankCoreSamples++;
   if(targetedIds.has(rowIdentity(row)))report.qualityThisRun.newTargetedTankCoreSamples++;
  }
  let bytes=0;
  if(measuredIds[platform].size)for(let partition=0;partition<16;partition++){
   const output=groupSummary(final,platform,partition,{checked,discovered:report.candidates,errors,partial:stop||checked<eligible.length});
   const dir='references/groups/'+partition;fs.mkdirSync(dir,{recursive:true});
   const content=JSON.stringify(output);fs.writeFileSync(dir+'/'+platform+'.json',content);bytes+=Buffer.byteLength(content);
  }
  report.platforms[platform]={players,heroMeasurements:final.length,bytes,groups};
  console.log(platform+': '+players+' public profiles, '+final.length+' hero measurements.');
 }
 fs.writeFileSync('references/coverage.json',JSON.stringify(report));
 if(cachePath){
  fs.writeFileSync(cachePath+'.discovery',JSON.stringify(state));
  if(measuredIds.pc.size||measuredIds.console.size)fs.writeFileSync(cachePath,JSON.stringify(nextCache));
 }
 console.log('Run complete: '+JSON.stringify({...report,platforms:Object.fromEntries(Object.entries(report.platforms).map(([k,v])=>[k,{...v,groups:undefined}]))}));
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
module.exports={unpack,groupSummary,capRows,cacheRows,coverage,discoverAtlas,tankQueue,targetedTankNames,replaceMeasurements,extract,normalizeId,isBlizzardId,identity};
