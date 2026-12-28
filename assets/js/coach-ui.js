const scoreEndpoint="https://overwatch-tools-scoring.onrender.com/v1/score";
;
// Pure data and readers shared by the dashboard and the scheduled reference refresh.
const HeroCoachReference = (() => {
// Excluding a whole group keeps a player out of their own published benchmark.
function peerGroup(name) {
 const display = String(name).normalize('NFKC').toLowerCase().replace(/[#-]\d{3,12}$/, '');
 let hash = 2166136261;
 for(const char of display) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
 return (hash >>> 0) % 16;
}
const peerMaxAge = 21 * 24 * 3600000;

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

const utilityFields=new Set(['players_saved','players_resurrected','players_protected','damage_amplified','healing_amplified','enemies_slept','negative_effects_cleansed','knockback_kills','damage_absorbed','ultimates_negated','enemies_hindered','enemies_frozen','enemies_trapped','earthshatter_stuns']);
const rateSuffix='_avg_per_10_min';
const fieldAliases={successful_resurrections:'players_resurrected',resurrects:'players_resurrected',
 damage_reflected:'damage_deflected',earthshatter_stun:'earthshatter_stuns',ultimate_negated:'ultimates_negated'};
function canonicalRateKey(key){
 const field=key.replace(/_+avg_per_10_min$/,'');
 return (fieldAliases[field]||field)+rateSuffix;
}
function usefulUtility(key){
 return typeof key==='string'&&key.endsWith(rateSuffix)&&utilityFields.has(canonicalRateKey(key).slice(0,-rateSuffix.length));
}
const fields={damage:'hero_damage_done',healing:'healing_done',deaths:'deaths',finals:'final_blows',elims:'eliminations',assists:'assists',mitigation:'damage_mitigated'};
const summaryFields={healing:'healing',deaths:'deaths',elims:'eliminations',assists:'assists'};
// Hero ability counters have their own units and cannot replace scoreboard mitigation.
const contextFields=[
 'damage_blocked','damage_prevented','damage_deflected','protects','shields_created','overhealth_created',
 'overhealth_provided','adaptive_shielding_created','deliverance_overhealth_granted',
 'immortality_field_deaths_prevented','life_grip_deaths_prevented','sound_barrier_damage_mitigated'
];
const observed=value=>Number.isFinite(value)&&value>=0;
function modeRates(raw,summary,includeContext){
 const rates={};
 for(const [key,field] of Object.entries(fields)){
  const names=key==='mitigation'?[field,'damage_mitigation','mitigation']:[field];
  const groups=[raw?.average,raw?.hero_specific,raw?.combat,raw?.assists];
  let value;
  for(const name of names){
   value=groups.map(g=>g?.[name+'_avg_per_10_min']).find(observed);
   if(value!==undefined)break;
  }
  if(value===undefined&&raw?.game?.time_played>0){
   for(const name of names){
    const total=[raw?.combat,raw?.assists,raw?.hero_specific].map(g=>g?.[name]).find(observed);
    if(total!==undefined){value=total*600/raw.game.time_played;break;}
   }
  }
  if(value===undefined&&summaryFields[key])value=summary?.average?.[summaryFields[key]];
  if(observed(value))rates[key]=value;
 }
 const specific=raw?.hero_specific,seconds=raw?.game?.time_played;
 const recordedAbilities={};
 for(const [sourceKey,value] of Object.entries(specific||{})){
  if(!observed(value))continue;
  const isRate=sourceKey.endsWith(rateSuffix);
  const key=canonicalRateKey(sourceKey),field=key.slice(0,-rateSuffix.length);
  const prefix=utilityFields.has(field)?'utility:':includeContext&&contextFields.includes(field)?'context:':null;
  if(!prefix||(!isRate&&(!includeContext||!(seconds>0&&Number.isFinite(seconds)))))continue;
  // Use the source's measured rate before deriving one from a career total.
  const priority=isRate?(sourceKey===key?3:2):1;
  const metric=prefix+key;
  if((recordedAbilities[metric]||0)>=priority)continue;
  recordedAbilities[metric]=priority;
  rates[metric]=isRate?value:value*600/seconds;
 }
 const knockback=raw?.game?.knockback_kills_avg_per_10_min;
 if(observed(knockback))rates['utility:knockback_kills_avg_per_10_min']=knockback;
 if(includeContext){
  const supplemental=[
   ['damage','all_damage_done',raw?.combat?.all_damage_done],
   ['assists','offensive_assists',raw?.assists?.offensive_assists],
   ['assists','defensive_assists',raw?.assists?.defensive_assists]
  ];
  for(const [core,field,total] of supplemental){
   if(rates[core]!==undefined)continue;
   const key=field+rateSuffix;
   const perTen=[raw?.average?.[key],raw?.assists?.[key]].find(observed);
   if(perTen!==undefined)rates['context:'+key]=perTen;
   else if(observed(total)&&seconds>0&&Number.isFinite(seconds))rates['context:'+key]=total*600/seconds;
  }
 }
 return rates;
}
function combineRates(samples,{includeContext=false}={}){
 const metrics={},modeMetrics={},totals={},observedTime={};
 let time=0;
 for(const {mode,raw,summary,seconds} of samples){
  if(!(seconds>0&&Number.isFinite(seconds)))continue;
  time+=seconds;
  const rates=modeRates(raw,summary,includeContext);modeMetrics[mode]=rates;
  for(const [key,value] of Object.entries(rates)){
   totals[key]=(totals[key]??0)+value*seconds;
   observedTime[key]=(observedTime[key]??0)+seconds;
  }
 }
 for(const [key,seconds] of Object.entries(observedTime)){
  if(seconds>=time*.5)metrics[key]=totals[key]/seconds;
 }
 return {metrics,modeMetrics};
}
// Direct protection is stronger evidence than generating temporary health.
const tankProtectionLimits={
 'utility:players_protected_avg_per_10_min':.10,
 'utility:damage_absorbed_avg_per_10_min':.10,
 'context:damage_blocked_avg_per_10_min':.10,
 'context:damage_prevented_avg_per_10_min':.10,
 'context:damage_deflected_avg_per_10_min':.08,
 'context:protects_avg_per_10_min':.08,
 'context:shields_created_avg_per_10_min':.06,
 'context:overhealth_provided_avg_per_10_min':.06,
 'context:overhealth_created_avg_per_10_min':.05,
 'context:adaptive_shielding_created_avg_per_10_min':.05
};
const abilityPeerSeconds=1200;
function abilityReadings(samples,{metrics,modeMetrics}=combineRates(samples,{includeContext:true})){
 const readings=[];
 const keys=new Set(Object.values(modeMetrics).flatMap(Object.keys));
 const reportedUtilities=new Map(samples.map(({mode,raw})=>{
  const keys=Object.keys(raw?.hero_specific||{}).filter(key=>usefulUtility(key)&&observed(raw.hero_specific[key]));
  if(observed(raw?.game?.knockback_kills_avg_per_10_min))keys.push('knockback_kills_avg_per_10_min');
  return [mode,new Set(keys.map(key=>'utility:'+canonicalRateKey(key)))];
 }));
 for(const key of keys){
  const utility=key.startsWith('utility:');
  if(!(utility||contextFields.includes(key.replace(/^context:/,'').slice(0,-rateSuffix.length))))continue;
  const observedModes=samples.flatMap(({mode,seconds})=>{
   if(utility&&!reportedUtilities.get(mode)?.has(key))return [];
   const value=modeMetrics[mode]?.[key];
   return observed(value)?[{key,mode,seconds,value}]:[];
  });
  readings.push(...observedModes);
  if(observedModes.length===2&&observedModes.every(sample=>sample.seconds>=abilityPeerSeconds)){
   readings.push({key,mode:null,seconds:observedModes.reduce((time,sample)=>time+sample.seconds,0),value:metrics[key]});
  }
 }
 return readings;
}
function abilityPeerKey({key,mode},role){
 const prefix=role==='tank'&&tankProtectionLimits[key]?'tank-protection':'ability';
 return prefix+':'+(mode||'combined')+':'+key;
}
function flatten(raw){const out={};for(const cat of raw||[])if(Array.isArray(cat.stats))out[cat.category]=Object.fromEntries(cat.stats.filter(x=>Number.isFinite(x.value)).map(x=>[x.key,x.value]));return out;}
function extract(payload,tag,platform,hero,role,at=Date.now()){
 const comp=payload.summary?.competitive?.[platform]||{},ranks=competitiveRankSet(payload.summary,platform),rank=ranks.roles[role];
 const division=rank?.division||null;
 const samples=['quickplay','competitive'].map(mode=>({mode,raw:flatten(payload.stats?.[platform]?.[mode]?.career_stats?.[hero])})).filter(s=>s.raw.game?.time_played>0);
 const time=samples.reduce((n,s)=>n+s.raw.game.time_played,0),n=samples.reduce((n,s)=>n+(s.raw.game.games_played||0),0);
 if(!(time>0)||!Number.isFinite(n)||n<0)return {reject:"No hero experience in Competitive or Quick Play"};
 const modeTimes=Object.fromEntries(samples.map(s=>[s.mode,s.raw.game.time_played]));
 const timed=samples.map(s=>({...s,seconds:s.raw.game.time_played}));
 const {metrics,modeMetrics}=combineRates(timed);
 // Publish separate mode distributions alongside the career fallback.
 for(const {mode,seconds} of timed){
  if(seconds<abilityPeerSeconds)continue;
  for(const key of Object.keys(fields)){
   const value=modeMetrics[mode][key];
   if(observed(value))metrics['core:'+mode+':'+key]=value;
  }
 }
 for(const reading of abilityReadings(timed)){
  if(reading.seconds>=abilityPeerSeconds)metrics[abilityPeerKey(reading,role)]=reading.value;
 }
 return {tag,hero,role,platform,division,tier:rank?.tier??null,season:ranks.season,n,time,metrics,modeMetrics,modeTimes,qpShare:(modeTimes.quickplay||0)/time,at,url:'https://overwatch.blizzard.com/en-us/career/'+encodeURIComponent(tag)+'/'};
}

const friends=['Necoy-2548','Johnnei-2958','Maeryll-2831','Myaaw-2156','Rheonry-2804'];
// Applies to automated peer collection only, including previously cached seeds.
function excludedReference(tag){return /^teilya(?:[-#]2311)?$/i.test(tag);}

const heroes = [{"key":"ana","name":"Ana","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/985b06beae46b7ba3ca87d1512d0fc62ca7f206ceca58ef16fc44d43a1cc84ed.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]},{"key":"anran","name":"Anran","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/2c38b41d79a1ce9a08b9ad8eb7edf3ff819bd448af16a5815be8c7fdb7203aa0.png","role":"damage","subrole":"flanker","gamemodes":["quickplay"]},{"key":"ashe","name":"Ashe","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4076bbaa2eb52a0bfe612434071e56e7702d5454473dbbea2f9e392a9d997a94.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay","stadium"]},{"key":"baptiste","name":"Baptiste","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/d4e6f1ca45d9f88fa89260787397f141a6f007b14e5b26698883b6a17bab9680.png","role":"support","subrole":"tactician","gamemodes":["quickplay"]},{"key":"bastion","name":"Bastion","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4ede795c2a681aaccfa72d0c901cba0cb8a2c292fd6a97b2ba9faed161c2d184.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"brigitte","name":"Brigitte","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/795fba91376d87d441a7f359ae12a3175dfa95825ccc4414cc6b95b129fc4cb0.png","role":"support","subrole":"survivor","gamemodes":["quickplay","stadium"]},{"key":"cassidy","name":"Cassidy","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/9240cd64cc8ef58df9acbf55204ab1b5d8578f743fda5931f0dbccbd75ab841b.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay","stadium"]},{"key":"dmon","name":"D.Mon","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a46c60b8562fdbd0b8308396d0808f7606fba208bc67cccf3f82fe56d2c73b9d.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay"]},{"key":"doctrine","name":"Doctrine","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/2492a15c575c12314907d0d77501ec337b4d56796bc7f03e5dfb50d415612bae.png","role":"support","subrole":"survivor","gamemodes":["quickplay"]},{"key":"domina","name":"Domina","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/1161c112292c56c052c0ae711792fcde06e3251b98bc9709e582dd7585b5dcd6.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay"]},{"key":"doomfist","name":"Doomfist","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ff5c54f43ad253c7faeda9c4ed31d42582ea6b19205d197866f3dd0c0aa14c16.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"dva","name":"D.Va","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/df5a5532862d9292634fb3dc0e51a4705aa601de65e5e815513ccc663d84de56.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"echo","name":"Echo","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/d4f2d5b0c2b7e82d61353186c5f23152ccba9d3569b50839aa580dca3e9114ba.png","role":"damage","subrole":"recon","gamemodes":["quickplay"]},{"key":"emre","name":"Emre","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/c51e2f698138861c0e3b6cfab3c3ca9d67fd709be175e7c397aa6f2649712a30.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"freja","name":"Freja","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/811963897c352d9f178bec882d94bd0281074feee7c429c5145b6b8ea8ebe862.png","role":"damage","subrole":"recon","gamemodes":["quickplay","stadium"]},{"key":"genji","name":"Genji","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/156b12c20b1aea872c1eeb5bb37a7de1047b2ab30ecefd0663a8925badde1ea8.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"hanzo","name":"Hanzo","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/78b61c3e806fb26b02b8980fba62189155074fc15bd865b0883268e546030be5.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay"]},{"key":"hazard","name":"Hazard","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ca48b96dbae6ea7f58ce8a5e73513c8c62b1685bdbf258020fb78bb21a008b5f.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"hudson","name":"Hudson","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/d264b22e6ddd205ff85afb6711ad1c1eeaeb812a9f2b0b9a0a54d3df0db9c10e.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"illari","name":"Illari","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ce42d1455e03e79f321345fea84b27a8918b5db8bd7ab9b2ca9e569606ede9e4.png","role":"support","subrole":"survivor","gamemodes":["quickplay"]},{"key":"jetpack-cat","name":"Jetpack Cat","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/03a184cd0de27091e0099ac22635ad9615a8f6997881a5c25cc5f2444764f729.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]},{"key":"junker-queen","name":"Junker Queen","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/06eeecb359f311f43a8f5121d4f9f3a93c565d70b30e94ef543c05596c9a39dc.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"junkrat","name":"Junkrat","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/7660b9fc6f25f30858fdd8797fe0d52b2306f1e78fef99843f58a274e69af046.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"juno","name":"Juno","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/c0167d251e57b0aa2b1e16c37d87f0e7c77263db9dd0503d77b5f2589bf3e4a0.png","role":"support","subrole":"survivor","gamemodes":["quickplay","stadium"]},{"key":"kiriko","name":"Kiriko","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/408603fe037e8576078eaac5eab2fb251489ced4003b11f5f522776d43d0b83d.png","role":"support","subrole":"medic","gamemodes":["quickplay","stadium"]},{"key":"lifeweaver","name":"Lifeweaver","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/3376515cebed0904012e67e956f6d1b9c12e03da642845eeaf787b7e4c7b339d.png","role":"support","subrole":"medic","gamemodes":["quickplay"]},{"key":"lucio","name":"Lúcio","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/040bb13f5123ab93faad2f95627ba184608aef4b2469a4d3003859c7087df044.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]},{"key":"mauga","name":"Mauga","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/33d39bb439c08975197fc52eff4874716839711b5356c4fdc174f9c24bac1d0e.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay"]},{"key":"mei","name":"Mei","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4a55ced3bd597fb08e0fde9dc007f8543ac616ba98ca3db9b0e4d871a8ae17f8.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"mercy","name":"Mercy","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/3bfb8bd8ec827e53d870f1238ab73d8aa1f5dbfbcfaaf7f96ffcd35b5c6102ab.png","role":"support","subrole":"medic","gamemodes":["quickplay","stadium"]},{"key":"mizuki","name":"Mizuki","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a9733c2367e0cbd70b9316fd2e1e17028653ec56d0051ea6ff098531dc4f99fc.png","role":"support","subrole":"survivor","gamemodes":["quickplay"]},{"key":"moira","name":"Moira","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/f48f8485056d5d00dad195859188d23e50f7126b8b08b5646f46ef1b42f5e1de.png","role":"support","subrole":"medic","gamemodes":["quickplay","stadium"]},{"key":"orisa","name":"Orisa","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a73958a28551f5254f3ab3f97c5f5f8d698a95c0b6a515d1a2b1caac169205a6.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay","stadium"]},{"key":"pharah","name":"Pharah","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/60ac2d5de4a6d34644d8872233da402f1436c87f804bb11a21661bb30bf4a51f.png","role":"damage","subrole":"recon","gamemodes":["quickplay","stadium"]},{"key":"ramattra","name":"Ramattra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ddef7c9fb8ce4256e8508196b486f81950efe7aaa6cf27fec4668beb4cd15774.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"reaper","name":"Reaper","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/dc6ff07ac790c00dc95a40882449617bb6e0e38906b353a630cffe0c815270a9.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"reinhardt","name":"Reinhardt","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/551fbe070c16fdfcc17f7f1de63af22c53e7d2f1340fc2f3172441504527bc4e.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"roadhog","name":"Roadhog","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/89ddf07e4b619ed96169042e296a1b8856d102746f35add88284b44a9a5a6a03.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay"]},{"key":"shion","name":"Shion","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/070481cf871590a2b45a51d1335f9fe3d65eb4e4d361ecdd998b34fae2ed65d5.png","role":"damage","subrole":"flanker","gamemodes":["quickplay"]},{"key":"sierra","name":"Sierra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4bfd3d8b95844231115cb5bf4db03344c71bc3e865189c52403b2dc51438e63a.png","role":"damage","subrole":"recon","gamemodes":["quickplay"]},{"key":"sigma","name":"Sigma","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/a4c032fa466c9a6d9c6974747635d7ef910027f91cd58892af0c899db565f92d.png","role":"tank","subrole":"stalwart","gamemodes":["quickplay","stadium"]},{"key":"sojourn","name":"Sojourn","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/82b8c1b8765dcb9a0ba16e343c3516bf324c771ac81e9878473280216e70a889.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay","stadium"]},{"key":"soldier-76","name":"Soldier: 76","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/c93b5f0a528c40473188f77cc2a267aee7d5b6cf5c9e104105d634b4388674e2.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"sombra","name":"Sombra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/47727b02a16e3bd7b2447d86ae1edf11587bc320b2aecb4f2f16a7ca4ad4e8a0.png","role":"support","subrole":"tactician","gamemodes":["quickplay"]},{"key":"symmetra","name":"Symmetra","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ebec57e8bd68b3d4383edfeb34f8f52dd0b94a6467d594c2fee722e8a97c32aa.png","role":"damage","subrole":"specialist","gamemodes":["quickplay"]},{"key":"torbjorn","name":"Torbjörn","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/ce17118cedc29b0d2ac1e059666bed36b9531c85079b0b894bb402d12c917ba9.png","role":"damage","subrole":"specialist","gamemodes":["quickplay","stadium"]},{"key":"tracer","name":"Tracer","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4504f6f15cb3feaa92ecd38e01dcf751cb5abdac2e0bb52d0555727e53277502.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"vendetta","name":"Vendetta","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/cf8ffb52b6f315546d5e94e9d6defad5a2c570798776956de23f47536f9529da.png","role":"damage","subrole":"flanker","gamemodes":["quickplay","stadium"]},{"key":"venture","name":"Venture","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/dcab9123f5f55df22e54d4e797de43c71b917e0149dd059a7fd6136f48464cd0.png","role":"damage","subrole":"flanker","gamemodes":["quickplay"]},{"key":"widowmaker","name":"Widowmaker","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/6e4702b45f196aaf51555cf57327322721f45458b17f5f0643ed008a88378259.png","role":"damage","subrole":"sharpshooter","gamemodes":["quickplay"]},{"key":"winston","name":"Winston","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/46a10db3aa908c590ddc4e7606376a88143d1f1306ecfbea043263040f9529a5.png","role":"tank","subrole":"initiator","gamemodes":["quickplay","stadium"]},{"key":"wrecking-ball","name":"Wrecking Ball","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/9ef1d58867136e0b26f928d896000b9dab216118f6e2f59e53f2e975e1e27afa.png","role":"tank","subrole":"initiator","gamemodes":["quickplay"]},{"key":"wuyang","name":"Wuyang","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/4959500b495b35c0908be2abda56b53f2601b2c5cc39a1cfde8df1bffd38d66d.png","role":"support","subrole":"survivor","gamemodes":["quickplay","stadium"]},{"key":"zarya","name":"Zarya","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/9b6f63cc66ddf9d5e0862173c733cc0d2e574c5c89357798d91b93b2f95a7080.png","role":"tank","subrole":"bruiser","gamemodes":["quickplay","stadium"]},{"key":"zenyatta","name":"Zenyatta","portrait":"https://d15f34w2p8l1cc.cloudfront.net/overwatch/7d1546b1541a8afc39353f9337a408d6275a141b0432b7e560ef61579996b0fc.png","role":"support","subrole":"tactician","gamemodes":["quickplay","stadium"]}];

return {rankOrder, rankRoleKey, normalizeRankRecord, competitiveRankSet, usefulUtility, canonicalRateKey, fields, combineRates, tankProtectionLimits, abilityReadings, abilityPeerKey, extract, heroes, friends, excludedReference, peerMaxAge, peerGroup};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = HeroCoachReference;

;
// Load only the requested profile. Keep the shared rank benchmarks.
HeroCoachReference.friends.length = 0;

// Pasting a different link into an open Coach tab can change only
// the fragment. Re-run the same startup validation as a fresh tab.
window.addEventListener("hashchange", () => {
  if (/^#(?:player|ow-profile)=/.test(location.hash)) location.reload();
});

const coachLinks = (() => {
  const validTag = /^[\p{L}\p{M}\p{N}_-]{2,32}-\d{3,12}$/u;
  const roles = ["support", "damage", "tank", "all"];
  const oneOf = (value, list, fallback) => list.includes(value) ? value : fallback;
  const tag = value => {
    const player = value.trim().replace(/#(\d+)$/, "-$1");
    return validTag.test(player) ? player : null;
  };

  function read() {
    // Navigation between tools is handled by tool-nav.js. A personal link
    // uses a separate, deliberately bookmarkable fragment and no stats.
    if (!location.hash.startsWith("#player=")) return;
    const raw = location.hash.slice(1);
    history.replaceState(history.state, "", location.pathname + location.search);
    if (raw.length > 1200) return { invalid:true };
    const f = new URLSearchParams(raw);
    const player = tag(f.get("player"));
    if (!player) return { invalid:true };
    return {
      player,
      platform:oneOf(f.get("platform"), ["pc","console"], "pc"),
      region:oneOf(f.get("region"), ["europe","americas","asia"], "europe"),
      preferred:oneOf(f.get("preferred"), roles, "auto"),
      view:oneOf(f.get("role"), roles, null),
      lessAim:f.get("aim") === "1",
      wallpaper:f.get("scene") === "street" ? "street" : "original",
      season:oneOf(f.get("season"), ["base","christmas"], null),
      provider:oneOf(f.get("provider"), ["eu","overfast"], "auto")
    };
  }

  function build(preferred, view) {
    const link = new URL("./", location.href);
    const params = new URLSearchParams(account);
    if (personal) params.set("aim", "1");
    if (preferred !== "auto") params.set("preferred", preferred);
    if (view) params.set("role", view);
    if (profileProvider !== "auto") params.set("provider", profileProvider);
    params.set("scene", wallpaper);
    params.set("season", streetSeason);
    link.hash = params.toString();
    return link.href;
  }

  return {tag,read,build};
})();

;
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

;
function personalRates(hero,samples){
 return personalMeasurements(hero.key,samples);
}

;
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

;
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

;
// Hero Coach application section: 02-profile-data.js
function roleRank(role = selectedRole) {
  if (rankOverrides[role] !== "auto") return rankOverrides[role];
  const division = benchmarkRank(profile,account.platform,role).division;
  if (division === "champion") return "grandmaster";
  return ranks[division] ? division : "all";
}
function roleRankLabel(role) {
  if (rankOverrides[role] !== "auto") return ranks[rankOverrides[role]] + " · manual";
  const value = competitiveRankSet(profile,account.platform).roles[role];
  if (!value) return "Rank unknown";
  return (value.division==='ultimate'||value.division==='champion'?'Champion':ranks[value.division] || value.division) + (Number.isFinite(value.tier) ? " " + value.tier : "");
}
const usableMeta=entry=>entry && Date.now()-entry.at<=72*3600000 ? entry : null;
const metaEntry = (role = selectedRole) => usableMeta(metaCache[metaKey("competitive",roleRank(role))]);
const metaFor = (hero,role = selectedRole) => metaEntry(role)?.rows.find(row => row.hero === hero);
function developmentDivision(role,summary=profile,platform=account.platform){
 if(goalRanks[role]!=="auto")return goalRanks[role];
 const known=rankOverrides[role]!=="auto"?rankOverrides[role]:competitiveRankSet(summary,platform).roles[role]?.division;
 const index=rankOrder.indexOf(known);
 return index<0?'master':rankOrder[Math.min(index+1,rankOrder.length-1)];
}
// The meta endpoint combines Grandmaster and Champion, but peer profiles distinguish them.
const goalFor = role => {const target=developmentDivision(role);return target==='champion'?'grandmaster':target;};
const targetFor = hero => {
  const role = catalog.find(item => item.key === hero)?.role || selectedRole;
  return usableMeta(metaCache[metaKey("competitive",goalFor(role))])?.rows.find(row => row.hero === hero);
};
const metaLabel = (role = selectedRole) => account.platform.toUpperCase() + " · " + regions[account.region] + " · Competitive · " + ranks[roleRank(role)];
function combineStats(entries) {
  const validEntries = entries.filter(Boolean);
  if (!validEntries.length) return null;
  const sum = key => {
    const values = validEntries.map(item => item[key]).filter(Number.isFinite);
    return values.length ? values.reduce((a,b)=>a+b,0) : null;
  };
  const completeOutcomes=validEntries.every(item=>item.games_played===0||played(item));
  const result = {games_played:sum("games_played"),games_won:completeOutcomes?sum("games_won"):null,time_played:sum("time_played"),total:{},average:{}};
  for (const key of ["eliminations","assists","deaths","damage","healing"]) {
    const totals = validEntries.map(item=>item.total?.[key]).filter(Number.isFinite);
    result.total[key] = totals.length ? totals.reduce((a,b)=>a+b,0) : null;
    const samples = validEntries.filter(item=>Number.isFinite(item.average?.[key]) && item.time_played > 0);
    const seconds = samples.reduce((total,item)=>total+item.time_played,0);
    result.average[key] = seconds ? samples.reduce((total,item)=>total+item.average[key]*item.time_played,0)/seconds : null;
  }
  result.winrate = result.games_played > 0 && Number.isFinite(result.games_won) ? result.games_won/result.games_played*100 : null;
  result.kda = result.total.deaths > 0 && Number.isFinite(result.total.eliminations) && Number.isFinite(result.total.assists) ? (result.total.eliminations+result.total.assists)/result.total.deaths : null;
  return result;
}
let combinedHero = key => combineStats(Object.values(data).map(entry=>entry.stats.heroes[key]));
const combinedGeneral = () => combineStats(Object.values(data).map(entry=>entry.stats.general));
function validCareer(value) {
  return value && typeof value === "object" && !Array.isArray(value) && Object.values(value).some(hero => hero && typeof hero.game === "object");
}
function accuracyDetails(hero) {
  const samples = Object.entries(career).map(([mode,entry]) => {
    const stats = entry.stats?.[hero];
    return {mode,value:stats?.combat?.weapon_accuracy,time:stats?.game?.time_played};
  }).filter(item => Number.isFinite(item.value) && item.value >= 0 && item.value <= 100 && item.time > 0);
  if (!samples.length) return {value:null,samples};
  const seconds = samples.reduce((total,item)=>total+item.time,0);
  return {value:samples.reduce((total,item)=>total+item.value*item.time,0)/seconds,samples};
}
const accuracy = hero => accuracyDetails(hero).value;
// User input is kept separate from the scoring model and can be edited in the UI.

;
let ignoredHeroes = new Set();
let profileProvider='auto';
let providerDiagnostics=[];
const providerNames={eu:'OWAPI.EU',overfast:'OverFast'};
const euURL=()=> 'https://owapi.eu/stats/'+account.platform+'/'+encodeURIComponent(account.player)+'/complete';
const snake=key=>String(key??'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/([a-z])(\d)/g,'$1_$2').toLowerCase();
function sourceNumber(value){
  if(Number.isFinite(value))return value;
  if(typeof value!=='string')return null;
  if(/^\d+:\d{2}(?::\d{2})?$/.test(value))return value.split(':').map(Number).reduce((total,part)=>total*60+part,0);
  return /^-?\d+(?:\.\d+)?%?$/.test(value)?Number(value.replace('%','')):null;
}
function heroKeyFromSource(key){
  const clean=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(clean(key)==='allheroes')return 'all-heroes';
  return catalog.find(hero=>clean(hero.key)===clean(key)||clean(hero.name)===clean(key))?.key||snake(key).replaceAll('_','-');
}
function normalizeCareer(raw){
  const out={};
  for(const [hero,stats] of Object.entries(raw||{})){
    if(!stats||typeof stats!=='object')continue;
    const normalized={};
    for(const [group,fields] of Object.entries(stats))if(fields&&typeof fields==='object'&&!Array.isArray(fields)){
      normalized[snake(group)]=Object.fromEntries(Object.entries(fields).map(([key,value])=>[snake(key),sourceNumber(value)]).filter(([,value])=>value!==null));
    }
    out[heroKeyFromSource(hero)]=normalized;
  }
  return out;
}
function sourceSummary(raw,top={},allowPartial=false){
  const choose=(...values)=>values.map(sourceNumber).find(value=>value!==null&&value>=0)??null;
  const game=raw?.game||{},combat=raw?.combat||{},assists=raw?.assists||{},avg=raw?.average||{};
  // The API's topHeroes game counters are preferred: legacy career heroWins may differ.
  const n=choose(top.gamesPlayed,game.games_played);
  // Some OWAPI profiles expose zero placeholder top-card wins despite positive career wins.
  const topWins=choose(top.gamesWon),careerWins=choose(game.games_won,game.game_won);
  const reportedPercent=choose(game.win_percentage,top.winPercentage);
  const reportedWins=topWins===0 && careerWins>0 && reportedPercent>0 ? careerWins : choose(topWins,careerWins);
  const wins=n!==null&&reportedWins!==null&&reportedWins<=n?reportedWins:null;
  const seconds=choose(top.timePlayed,game.time_played);
  if(allowPartial?!(n>0||seconds>0)&&wins===null:n===null||wins===null)return null;
  const stats={games_played:n,games_won:wins,time_played:seconds,total:{},average:{}};
  for(const [key,total,average] of [
    ['eliminations',combat.eliminations,avg.eliminations_avg_per_10_min],['deaths',combat.deaths,avg.deaths_avg_per_10_min],
    ['assists',assists.assists,avg.assists_avg_per_10_min],['damage',combat.hero_damage_done,avg.hero_damage_done_avg_per_10_min],
    ['healing',assists.healing_done,avg.healing_done_avg_per_10_min]]){stats.total[key]=choose(total);stats.average[key]=choose(average);}
  stats.winrate=n>0&&wins!==null?wins/n*100:null;
  stats.kda=stats.total.deaths>0&&Number.isFinite(stats.total.eliminations)&&Number.isFinite(stats.total.assists)?(stats.total.eliminations+stats.total.assists)/stats.total.deaths:null;
  return stats;
}
function adaptEU(payload){
  if(payload?.private===true)throw new Error("OWAPI.EU reports a private profile. Check Career Profile Visibility in the game.");
  if(typeof payload?.name!=='string'||(!payload.quickPlayStats&&!payload.competitiveStats))throw new Error("OWAPI.EU did not return a recognised full profile.");
  if(payload.name.toLowerCase()!==account.player.replace(/-\d+$/,'').toLowerCase())throw new Error("The returned profile name does not match the selected player.");
  const bundle={modes:{},career:{},profile:{username:payload.name,avatar:payload.icon,competitive:{[account.platform]:{}},_fetchedAt:Date.now(),_provider:'OWAPI.EU'}};
  if(Number.isInteger(payload.competitiveStats?.season))bundle.profile.competitive[account.platform].season=payload.competitiveStats.season;
  for(const rating of Array.isArray(payload.ratings)?payload.ratings:[]){
    const role=rankRoleKey(rating.role),rank=normalizeRankRecord({division:rating.group,tier:rating.tier,rank_icon:rating.rankIcon});
    if(!['support','damage','tank','open'].includes(role)||!rank)continue;
    bundle.profile.competitive[account.platform][role]=rank;
  }
  for(const [mode,field] of Object.entries({competitive:'competitiveStats',quickplay:'quickPlayStats'})){
    const source=payload[field];if(!source)continue;
    const career=normalizeCareer(source.careerStats),tops=Object.fromEntries(Object.entries(source.topHeroes||{}).map(([key,value])=>[heroKeyFromSource(key),value]));
    const general=sourceSummary(career['all-heroes']);if(!general)continue;
    const heroes={};
    for(const key of new Set([...Object.keys(career),...Object.keys(tops)]))if(key!=='all-heroes'){
      const stats=sourceSummary(career[key],tops[key],true);if(stats)heroes[key]=stats;
    }
    if(!Object.keys(heroes).length && general.games_played>0)continue;
    bundle.modes[mode]={general,heroes,_season:mode==='competitive'?(source.season??null):null};bundle.career[mode]=career;
  }
  if(!Object.keys(bundle.modes).length)throw new Error("Profile found, but no usable game stats.");
  return bundle;
}
function advancesProfileCounters(current, candidate){
  const games=candidate.games_played-current.games_played;
  const currentTime=current.time_played, candidateTime=candidate.time_played;
  if(games<0||!Number.isFinite(currentTime)||!Number.isFinite(candidateTime))return false;
  const seconds=candidateTime-currentTime;
  // Providers can disagree by a few seconds on the same cumulative playtime.
  return games>0?seconds>=-5:seconds>0;
}
async function loadPersonal(token,signal){
  // Keep the displayed profile intact while the sources are being compared.
  const next={data:{...data},career:{...career},errors:{},profile};
  const diagnostics=[];
  const missing=new Set(Object.keys(modes));let freshProfile=false,roleSummaryAttempted=false;
  for(const mode of missing)next.errors[mode]="Not refreshed yet.";
  const choices=profileProvider==='auto'?['eu','overfast']:[profileProvider];
  for(const source of choices){
    if(token!==generation)return;
    if(!missing.size&&freshProfile)break;
    notice(source==='eu'?"Trying OWAPI.EU for public profile stats…":"Trying OverFast for public profile stats…");
    if(source==='eu'){
      const url=euURL();
      try{
        const payload=await request(url,signal);if(token!==generation)return;
        const bundle=adaptEU(payload);
        for(const mode of [...missing])if(bundle.modes[mode]){
          next.data[mode]={stats:bundle.modes[mode],at:Date.now(),source:'OWAPI.EU',url};
          if(validCareer(bundle.career[mode]))next.career[mode]={stats:bundle.career[mode],at:Date.now(),source:'OWAPI.EU'};else delete next.career[mode];
          missing.delete(mode);delete next.errors[mode];
        }
        next.profile=bundle.profile;freshProfile=true;
        diagnostics.push({name:'OWAPI.EU',url,ok:true,message:"Public profile loaded · "+Object.keys(bundle.modes).map(m=>modes[m]).join(' + ')});
      }catch(error){diagnostics.push({name:'OWAPI.EU',url,ok:false,message:errorText(error)});for(const mode of missing)next.errors[mode]=errorText(error);}
    }else{
      await Promise.all([...missing].map(mode=>loadMode(mode,token,next,signal)));
      if(token!==generation)return;
      for(const mode of [...missing]){
        diagnostics.push({name:'OverFast · '+modes[mode],url:endpoint(mode),ok:!next.errors[mode],message:next.errors[mode]||"Profile stats loaded."});
        if(!next.errors[mode]){missing.delete(mode);delete next.career[mode];}
      }
      if(!roleSummaryAttempted){
        const url='https://overfast-api.tekrop.fr/players/'+encodeURIComponent(account.player)+'/summary';
        const loaded=await loadProfile(url,token,next,signal);
        if(token!==generation)return;
        roleSummaryAttempted=true;freshProfile=freshProfile||loaded;
        diagnostics.push({name:"OverFast · role ranks",url,ok:loaded,message:loaded?"Profile and role ranks loaded.":"Role ranks could not be refreshed."});
      }
    }
  }
  // OWAPI.EU can provide career stats and role ratings separately. In automatic
  // mode, merge OverFast's summary to fill any missing role-specific rank.
  let ranksCheck;
  if(profileProvider==='auto'&&freshProfile&&!roleSummaryAttempted){
    notice("Comparing public profile sources…");
    const url='https://overfast-api.tekrop.fr/players/'+encodeURIComponent(account.player)+'/summary';
    ranksCheck=loadProfile(url,token,next,signal).then(loaded=>({name:"OverFast · role ranks",url,ok:loaded,message:loaded?"Profile and role ranks merged.":"Role ranks could not be refreshed; available profile ranks were kept."}));
  }
  const comparisons=profileProvider==='auto'?Object.keys(modes).map(async mode=>{
    const primary=next.data[mode];
    if(primary?.source!=='OWAPI.EU' || next.errors[mode])return;
    const url=endpoint(mode);
    try{const alternate=await request(url,signal);if(token!==generation)return;
      if(!valid(alternate))throw new Error("No usable alternative stats.");
      const old=primary.stats.general,newer=alternate.general;
      const advanced=advancesProfileCounters(old,newer);
      if(advanced){next.data[mode]={stats:alternate,source:'OverFast',at:Date.now(),url};delete next.career[mode];}
      const reason=newer.games_played>old.games_played?"More games reported. Used OverFast.":"More playtime reported. Used OverFast.";
      return {name:'OverFast · '+modes[mode],url,ok:true,message:advanced?reason:"No advance in comparable counters. Kept OWAPI.EU."};
    }catch(error){return {name:"OverFast · comparison "+modes[mode],url,ok:false,message:errorText(error)};}
  }):[];
  const checked=await Promise.all([ranksCheck,...comparisons]);
  if(token!==generation)return;
  diagnostics.push(...checked.filter(Boolean));
  ({data,career,errors,profile}=next);
  profileError=!freshProfile;
  providerDiagnostics=diagnostics;
  for(const mode of Object.keys(modes))if(!errors[mode])delete careerErrors[mode];
}
function renderProviders(){
  byId('profileProvider').value=profileProvider;
  byId('providerDiagnostics').replaceChildren(...providerDiagnostics.map(item=>{
    const row=node('p',item.name+' · '+(item.ok?"Success":"Failed")+' · '+item.message,item.ok?'':'error');
    const link=node('a'," Open source");link.href=item.url;link.target='_blank';link.rel='noopener';row.append(link);return row;
  }));
}

const reviewedKits={"ana":{"abilities":[{"name":"Biotic Rifle","description":"Long-range rifle that heals allies and damages enemies.  Hold to zoom in."},{"name":"Sleep Dart","description":"Fires a dart that puts an enemy to sleep."},{"name":"Biotic Grenade","description":"Throws a grenade that heals and increases healing on allies, while damaging and preventing healing on enemies."},{"name":"Nano Boost","description":"Increases an ally's damage, while reducing damage taken."}],"at":1797014819041},"anran":{"abilities":[{"name":"Zhuque Fans","description":"Hand fans that shoot fiery projectiles."},{"name":"Fan the Flames","description":"Hot wind blast that amplifies burning damage."},{"name":"Dancing Blaze","description":"Dodge all damage while striking nearby enemies, healing yourself for each enemy hit."},{"name":"Inferno Rush","description":"Propel yourself forward and damage enemies you impact."},{"name":"Vermillion Ascent","description":"Charge forward, exploding on impact and instantly igniting enemies."},{"name":"Vermillion Revival","description":"When dead, revive yourself in a fiery explosion."},{"name":"Ignition","description":"Hit enemies with fire attacks to burn them."}],"at":1797014819041},"ashe":{"abilities":[{"name":"The Viper","description":"Semi-automatic rifle.  Hold to zoom in, increasing damage and accuracy but slowing rate of fire."},{"name":"Coach Gun","description":"Blast enemies in front of you and knock yourself backwards."},{"name":"Dynamite","description":"Throw an explosive that detonates after a short delay or immediately when shot."},{"name":"B.O.B.","description":"Deploy Bob. He charges forward and knocks enemies into the air, then attacks with his arm cannons."}],"at":1797014819041},"baptiste":{"abilities":[{"name":"Biotic Launcher","description":"Three-round burst gun.  Lob a healing projectile that heals all allies near the impact."},{"name":"Regenerative Burst","description":"Activate to heal yourself and nearby allies instantly, with additional healing over time. Instant heal is doubled for targets less than half health."},{"name":"Immortality Field","description":"Toss a device that prevents allies from dying. The device can be destroyed."},{"name":"Amplification Matrix","description":"Project a matrix that doubles the damage and healing effects of allied projectiles."},{"name":"Exo Boots","description":"Hold crouch to jump higher."}],"at":1797014819041},"bastion":{"abilities":[{"name":"Configuration: Assault","description":"A slow-moving tank with a powerful rotary cannon."},{"name":"Configuration: Recon","description":"Mobile, with a lightweight and highly accurate weapon."},{"name":"A-36 Tactical Grenade","description":"Fire a bomb that bounces off walls and explodes when it impacts enemies or the ground."},{"name":"Reconfigure","description":"Switch between weapon configurations."},{"name":"Configuration: Artillery","description":"Become immobile and fire up to 3 powerful artillery shells."}],"at":1797014819041},"brigitte":{"abilities":[{"name":"Rocket Flail","description":"Melee weapon with extended range."},{"name":"Repair Pack","description":"Heals an ally for a short duration."},{"name":"Whip Shot","description":"Launch your flail forward to knock an enemy away from you."},{"name":"Barrier Shield","description":"Hold  to deploy a frontal energy barrier."},{"name":"Shield Bash","description":"Available when Barrier Shield is deployed. Dash forward to knock back an enemy."},{"name":"Rally","description":"Gain armor, empower Barrier Shield, and provide extra health to nearby allies."},{"name":"Inspire","description":"Dealing damage to enemies heals nearby allies."}],"at":1797014819041},"cassidy":{"abilities":[{"name":"Peacekeeper","description":"Accurate, powerful revolver.  Wildly fire remaining rounds."},{"name":"Combat Roll","description":"Roll in the direction you're moving to take reduced damage and reload."},{"name":"Flashbang","description":"Hinder enemies in front of you, slowing them and disabling movement abilities."},{"name":"Deadeye","description":"Face off against your enemies. Press Q to lock on, then Q or ABILITY 3 to fire."}],"at":1797014819041},"dmon":{"abilities":[{"name":"Plasma Saber ","description":"Fast energy melee weapon."},{"name":"Portable Fusion Repeater","description":"Heavy machine gun."},{"name":"Power Barrier","description":"Hold  to deploy a frontal energy barrier."},{"name":"Surging Strike","description":"While Power Barrier is deployed, strike forward to damage and push enemies back."},{"name":"Fusion Repeater","description":"Activate a rapid-fire machine gun."},{"name":"Propulsors","description":"Consume fuel to surge in any horizontal direction."},{"name":"Eject!","description":"Eject out of your mech when it is destroyed."},{"name":"Limit Break","description":"Unleash a sweeping slash that grants self overhealth and amplifies damage taken by enemies."},{"name":"Call Mech","description":"Reassemble mech."}],"at":1797014819041},"doctrine":{"abilities":[{"name":"Eternal Scepter","description":"Mid-range weapon that heals allies and damages enemies.  Infused: Fires a larger piercing blast."},{"name":"Infuse","description":"Add a powerful effect to your next ability."},{"name":"Invigorating Drones","description":"Deploy drones to an ally, granting attack speed and healing.  Infused: Also deploy drones to yourself."},{"name":"Shrouded Momentum","description":"Rush horizontally with damage reduction.  Infused: Gain free-flight."},{"name":"Deliverance","description":"Launch a swarm of drones that reduces enemy maximum health and grants allies overhealth."}],"at":1797014819041},"domina":{"abilities":[{"name":"Photon Magnum","description":"Medium-range beam that culminates in a high impact shot."},{"name":"Barrier Array","description":"Construct a segmented barrier."},{"name":"Sonic Repulsors","description":"Push enemies back, stunning them if they hit a wall."},{"name":"Crystal Charge","description":"Project an explosive crystal and reactivate to detonate it."},{"name":"Panopticon","description":"Fire a hard-light barrier that imprisons enemies and detonates on expiration."}],"at":1797014819041},"doomfist":{"abilities":[{"name":"Hand Cannon","description":"Short-range weapon with spread. Reloads automatically."},{"name":"Rocket Punch","description":"Hold to charge then release to launch forward and knock an enemy back. Damage increases if the enemy hits a wall."},{"name":"Seismic Slam","description":"Leap and smash the ground."},{"name":"Power Block","description":"Protect yourself from frontal attacks. Blocking heavy damage empowers Rocket Punch."},{"name":"Meteor Strike","description":"Press Q to leap up into the air. Move the targeting circle, then press ABILITY 3 to strike the targeted area."}],"at":1797014819041},"dva":{"abilities":[{"name":"Fusion Cannons","description":"Automatic short-range spread weapons."},{"name":"Light Gun","description":"Automatic weapon."},{"name":"Boosters","description":"Fly in the direction you are facing."},{"name":"Defense Matrix","description":"Block projectiles in an area in front of you."},{"name":"Micro Missiles","description":"Launch a volley of explosive rockets."},{"name":"Self-Destruct","description":"Eject and overload your mech, causing it to explode after a short time."},{"name":"Call Mech","description":"Call down a new mech."},{"name":"Eject!","description":"Eject out of your mech when it is destroyed."}],"at":1797014819041},"echo":{"abilities":[{"name":"Tri-Shot","description":"Fires 3 shots at once, in a triangle pattern."},{"name":"Sticky Bombs","description":"Fire a volley of sticky bombs that detonate after a delay."},{"name":"Flight","description":"Fly forward quickly and then free-fly briefly."},{"name":"Focusing Beam","description":"Channel a beam for a few seconds. Deals very high damage to targets under half health."},{"name":"Duplicate","description":"Become a copy of the targeted hero. They cannot swap heroes for the duration."},{"name":"Glide","description":"Hold jump to glide while falling."}],"at":1797014819041},"emre":{"abilities":[{"name":"Synthetic Burst Rifle","description":"Three-round burst weapon.  Hold to zoom in, tightening accuracy and increasing fall off range."},{"name":"Cyber Frag","description":"Throw a grenade that detonates shortly after bouncing."},{"name":"Override Protocol","description":"An override initiates, transforming you into a living weapon."},{"name":"Altered Vitals","description":"Passive health regeneration activates sooner and instantly restores 30 health when activated."}],"at":1797014819041},"freja":{"abilities":[{"name":"Bola Shot","description":"Fire an explosive bola. Hitting an enemy wraps them up and pulls in other nearby enemies."},{"name":"Quick Dash","description":"Vault in the direction you're moving and refresh Take Aim."},{"name":"Take Aim","description":"Slow your momentum to take aim with a high speed explosive bolt. Using Quick Dash refreshes Take Aim."},{"name":"Updraft","description":"Launch upward with a gust of wind."}],"at":1797014819041},"genji":{"abilities":[{"name":"Shuriken","description":"Throw an accurate burst of 3 projectiles.  Throw a fan of 3 projectiles in an arc."},{"name":"Deflect","description":"Deflect incoming projectiles towards the direction you are aiming and block melee attacks."},{"name":"Swift Strike","description":"Rapidly dash forward and inflict damage on enemies. Eliminations reset the cooldown."},{"name":"Dragonblade","description":"Unsheathe a deadly melee weapon."},{"name":"Cyber-Agility","description":"Climb on walls and double jump."}],"at":1797014819041},"hanzo":{"abilities":[{"name":"Storm Bow","description":"Hold to charge then release to launch arrows further."},{"name":"Storm Arrows","description":"The next 5 arrows ricochet and fire instantly at reduced damage."},{"name":"Sonic Arrow","description":"Reveals enemies for a short time upon impact."},{"name":"Lunge","description":"Double Jump."},{"name":"Dragonstrike","description":"Launch a deadly Dragon Spirit that devastates enemies it passes through."},{"name":"Wall Climb","description":"Jump at walls to climb up them."}],"at":1797014819041},"hazard":{"abilities":[{"name":"Bonespur","description":"Fire a burst of spikes."},{"name":"Spike Guard","description":"Protect yourself from frontal damage, firing homing spikes at nearby enemies and regenerating ammo."},{"name":"Violent Leap","description":"Lunge forward. Activate again to slash at enemies, knocking them back."},{"name":"Jagged Wall","description":"Launch a spiked wall that damages and knocks back nearby enemies."},{"name":"Downpour","description":"Rain down a torrent of spikes, immobilizing enemies."},{"name":"Vault","description":"Scale short walls and grab ledges."}],"at":1797014819041},"hudson":{"abilities":[{"name":"Stakeout","description":"Enemies that are capturing or contesting the objective are revealed to you."},{"name":"Interrogator","description":"Handgun that fires four simultaneous shots."},{"name":"Weatherproof","description":"Open your unbreakable umbrella to knock back enemies and block incoming damage."},{"name":"Roughhouse","description":"Dash forward and strike enemies, slowing their movement."},{"name":"High Line","description":"Launch a grappling hand that attaches to terrain, swinging you forward."},{"name":"Lights Out","description":"Fire an explosive that plunges the enemy into darkness, limiting their visibility. Increases Hudson's attack and movement speed."}],"at":1797014819041},"illari":{"abilities":[{"name":"Solar Rifle","description":"Long range auto-charging rifle.  Medium range healing beam that consumes solar energy."},{"name":"Captive Sun","description":"Fire an explosive ball of solar energy. Enemies hit are slowed and explode after taking significant damage."},{"name":"Healing Pylon","description":"Deploy a pylon that heals allies."},{"name":"Outburst","description":"Launches you in the direction you are moving, knocking back enemies. Hold jump to go higher."}],"at":1797014819041},"jetpack-cat":{"abilities":[{"name":"Biotic Pawjectiles","description":"Mid-range projectile spread that heals allies and damages enemies."},{"name":"Frenetic Flight","description":"Accelerate in your movement direction. Fuel recovery is slower while carrying another player."},{"name":"Lifeline","description":"Toggle into transport mode, allowing an ally to be towed. Increases movement speed and heals your ally."},{"name":"Purr","description":"Pulsing area heal that increases in frequency over time. Knockback nearby enemies when activated."},{"name":"Catnapper","description":"Dive towards a ground location, knocking down enemies and tethering the nearest one to you."}],"at":1797014819041},"junker-queen":{"abilities":[{"name":"Scattergun","description":"Pump action shotgun."},{"name":"Commanding Shout","description":"Grants temporary health and movement speed to yourself and allies."},{"name":"Carnage","description":"Wound all enemies in front of you, dealing damage over time and reducing the cooldown for each enemy hit."},{"name":"Rampage","description":"Charge forward. Wounds enemies, dealing damage over time and preventing them from being healed."},{"name":"Adrenaline Rush","description":"Heal from all damage over time dealt by wounds."}],"at":1797014819041},"junkrat":{"abilities":[{"name":"Frag Launcher","description":"Bouncing explosive projectile weapon."},{"name":"Concussion Mine","description":"Throw a knockback mine with LSHIFT then detonate it with ABILITY 1."},{"name":"Steel Trap","description":"Place an immobilizing trap."},{"name":"RIP-Tire","description":"Drive and detonate an exploding tire."},{"name":"Total Mayhem","description":"Deals no damage to self with explosives. Drop bombs on death."}],"at":1797014819041},"juno":{"abilities":[{"name":"Mediblaster","description":"Burst fire weapon that heals allies and damages enemies."},{"name":"Pulsar Torpedoes","description":"Press  to lock on, then SECONDARY FIRE to fire homing projectiles. Heals allies over time and damages enemies."},{"name":"Orbital Ray","description":"Call down a ray that travels forward, healing allies and increasing their damage."},{"name":"Hyper Ring","description":"Deploy a ring that increases movement speed of allies that pass through it."},{"name":"Glide Boost","description":"Glide horizontally with increased movement speed."},{"name":"Martian Overboots","description":"While airborne, press SPACE to double jump and hold SPACE to hover."}],"at":1797014819041},"kiriko":{"abilities":[{"name":"Healing Ofuda","description":"Channel a burst of healing talismans that can seek targeted allies."},{"name":"Kunai","description":"Thrown long-ranged projectile."},{"name":"Swift Step","description":"Teleport directly to an ally."},{"name":"Protection Suzu","description":"Throw a protective charm to make allies become briefly invulnerable and cleansed of most negative effects."},{"name":"Kitsune Rush","description":"Summon a fox spirit that rushes forward, accelerating the movement, attack speed, and cooldowns of allies that follow in its path."}],"at":1797014819041},"lifeweaver":{"abilities":[{"name":"Healing Blossom","description":"Hold to charge a healing burst. Release to heal a targeted ally. Passively charges at a reduced rate when not in use."},{"name":"Thorn Volley","description":"Rapidly fires pairs of projectiles."},{"name":"Petal Platform","description":"Throw a platform that springs upwards when stepped on. Resets when not in use."},{"name":"Rejuvenating Dash","description":"Dash towards your traveling direction and lightly heal yourself."},{"name":"Life Grip","description":"Pull an ally to your location, protecting them as they travel."},{"name":"Tree of Life","description":"Place a tree that instantly heals allies upon sprouting and continues healing periodically as it lives."}],"at":1797014819041},"lucio":{"abilities":[{"name":"Sonic Amplifier","description":"Sonic projectile launcher."},{"name":"Crossfade","description":"Switches between two songs: Healing Boost heals nearby allies, and Speed Boost makes nearby allies move faster."},{"name":"Amp It Up","description":"Increase the effectiveness of your current song."},{"name":"Soundwave","description":"Create a short-range blast wave to knock enemies away from you."},{"name":"Sound Barrier","description":"Create temporary extra health for nearby allies."},{"name":"Wall Ride","description":"Jump onto a wall to ride along it."}],"at":1797014819041},"mauga":{"abilities":[{"name":"Overrun","description":"Charge forward and stomp to launch enemies. You are unstoppable while charging."},{"name":"Cardiac Overdrive","description":"Gain damage reduction and nearby allies heal themselves by dealing damage."},{"name":"Berserker","description":"Gain temporary health when dealing critical damage."},{"name":"Cage Fight","description":"Deploy a barrier that traps yourself and enemies."}],"at":1797014819041},"mei":{"abilities":[{"name":"Endothermic Blaster","description":"Short-range spray weapon that slows enemies.  Long-range icicle launcher."},{"name":"Cryo-Freeze","description":"Become invulnerable and heal yourself."},{"name":"Ice Wall","description":"Create a wall in front of you."},{"name":"Blizzard","description":"Launch a weather control drone that freezes enemies in a wide area."}],"at":1797014819041},"mercy":{"abilities":[{"name":"Caduceus Staff","description":"Hold to heal an ally.  Hold to increase an ally's damage inflicted."},{"name":"Caduceus Blaster","description":"Automatic weapon."},{"name":"Guardian Angel","description":"Fly towards an ally. While in flight, Jump launches you forward, and Crouch launches you upward."},{"name":"Resurrect","description":"Revive a dead teammate."},{"name":"Angelic Descent","description":"Fall very slowly."},{"name":"Valkyrie","description":"Gain the ability to fly. Abilities are enhanced."}],"at":1797014819041},"mizuki":{"abilities":[{"name":"Spirit Glaive","description":"Bouncing projectile that damages enemies."},{"name":"Healing Kasa","description":"Throw your hat to bounce it between allies, healing them."},{"name":"Binding Chain","description":"Launch your chain at an enemy, hindering their movement."},{"name":"Katashiro Return","description":"Leap forward, gaining increased movement speed. Reactivate to teleport back."},{"name":"Kekkai Sanctuary","description":"Create a sanctuary that heals allies within and absorbs enemy projectiles that pass through it."},{"name":"Remedy Aura","description":"Heal nearby allies. Grows stronger when damaging and healing others."}],"at":1797014819041},"moira":{"abilities":[{"name":"Biotic Grasp","description":"Hold to heal all allies in front of you. Consumes biotic energy.  Long range beam weapon. Damage dealt heals you and replenishes your biotic energy."},{"name":"Biotic Orb","description":"Launch a bouncing sphere that either heals nearby allies or damages nearby enemies."},{"name":"Fade","description":"Disappear, move faster, and become invulnerable, but you cannot shoot."},{"name":"Coalescence","description":"Fire a beam that heals allies and damages enemies."}],"at":1797014819041},"orisa":{"abilities":[{"name":"Augmented Fusion Driver","description":"Automatic heat based weapon."},{"name":"Energy Javelin","description":"Launch your javelin at an enemy to stun and knock them back. More effective if the enemy hits a wall."},{"name":"Fortify","description":"Gain temporary health, reducing all damage taken and becoming unstoppable."},{"name":"Javelin Spin","description":"Spin your javelin to destroy projectiles and block melee attacks, while also pushing enemies and increasing forward speed."},{"name":"Terra Surge","description":"Sweep in enemies and anchor down, gaining the effects of Fortify and charging up a surge of damage. Use Q to unleash the surge early."}],"at":1797014819041},"pharah":{"abilities":[{"name":"Rocket Launcher","description":"Long-range explosive projectile weapon."},{"name":"Jet Dash","description":"Boost horizontally."},{"name":"Jump Jet","description":"Fly rapidly upwards. Grants some fuel."},{"name":"Concussive Blast","description":"Launch an explosive blast to knock back enemies."},{"name":"Barrage","description":"Launch a continuous volley of mini-rockets."},{"name":"Hover Jets","description":"Hold to hover. Slows falling when fuel is empty. Fuel only regenerates while on the ground."}],"at":1797014819041},"ramattra":{"abilities":[{"name":"Void Accelerator (Omnic Form)","description":"Fire a stream of projectiles."},{"name":"Void Barrier (Omnic Form)","description":"Create a barrier at the targeted location."},{"name":"Pummel (Nemesis Form)","description":"Punch, creating a wave of piercing energy with every swing."},{"name":"Ravenous Vortex","description":"Fire a sphere of energy that detonates on the ground, slowing and pulling down enemies. Re-activate to detonate early."},{"name":"Annihilation","description":"Enter Nemesis Form and create a deadly swarm that lashes out at nearby enemies, persisting longer when damaging enemies."}],"at":1797014819041},"reaper":{"abilities":[{"name":"Hellfire Shotguns","description":"Short-range spread weapons."},{"name":"Shadow Step","description":"Teleport to a targeted location."},{"name":"Wraith Form","description":"Move faster and become invulnerable, but you cannot shoot."},{"name":"Death Blossom","description":"Damage all nearby enemies."},{"name":"The Reaping","description":"Dealing damage heals you."}],"at":1797014819041},"reinhardt":{"abilities":[{"name":"Rocket Hammer","description":"Devastating melee weapon."},{"name":"Charge","description":"Charge forward and smash an enemy against a wall."},{"name":"Fire Strike","description":"Launch a fiery projectile."},{"name":"Barrier Field","description":"Hold  to deploy a frontal energy barrier."},{"name":"Earthshatter","description":"Knock down all enemies in front of you."}],"at":1797014819041},"roadhog":{"abilities":[{"name":"Scrap Gun","description":"Short-range shotgun that fires in two bursts."},{"name":"Trash Compactor","description":"Absorb enemy projectiles, compacting them into an explosive ball of scrap."},{"name":"Chain Hook","description":"Drag a targeted enemy towards you."},{"name":"Take a Breather","description":"Heal yourself and reduce damage taken."},{"name":"Whole Hog","description":"Damage and knock back enemies in front of you."}],"at":1797014819041},"shion":{"abilities":[{"name":"Kira Pistols","description":"Rapid-fire anima pistols."},{"name":"Execution","description":"Fire an X-shaped volley. Hold to tighten its spread."},{"name":"Joyride","description":"Rev your engine. Reactivate to dismount and launch your bike forward."},{"name":"Evade","description":"Dash and briefly gain overhealth."},{"name":"Satsuriku Spree","description":"Rush forward 3 times in a storm of gunfire."}],"at":1797014819041},"sierra":{"abilities":[{"name":"Helix Rifle","description":"Automatic assault weapon. Shoots in a spiral pattern, gaining accuracy with sustained fire."},{"name":"Tracking Shot","description":"Marks an enemy. Helix Rifle shots automatically track marked enemies."},{"name":"Tremor Charge","description":"Throw a charge that creates a shockwave on impact."},{"name":"Anchor Drone","description":"Launch an Anchor Drone. Reactivate to grapple to it."},{"name":"Trailblazer","description":"Deploy a drone that flies forward and drops explosives."}],"at":1797014819041},"sigma":{"abilities":[{"name":"Hyperspheres","description":"Launch two charges which implode after a short duration, dealing damage in an area."},{"name":"Kinetic Grasp","description":"Absorb projectiles in front of you and convert them into extra health."},{"name":"Accretion","description":"Gather a mass of debris and throw it at an enemy to knock them down."},{"name":"Experimental Barrier","description":"Hold to propel a floating barrier; release to stop. Press again to recall the barrier to you."},{"name":"Gravitic Flux","description":"Manipulate gravity to lift enemies into the air and slam them back down."}],"at":1797014819041},"sojourn":{"abilities":[{"name":"Railgun","description":"Rapid firing projectiles that generate energy on hit.  High impact shot that consumes stored energy and pierces enemies."},{"name":"Power Slide","description":"Ground slide that can cancel into a high jump."},{"name":"Disruptor Shot","description":"Launch an energy burst that deals damage to enemies within it."},{"name":"Overclock","description":"Railgun energy auto-charges for a short duration."}],"at":1797014819041},"soldier-76":{"abilities":[{"name":"Heavy Pulse Rifle","description":"Automatic assault weapon."},{"name":"Sprint","description":"Run faster while moving forward."},{"name":"Biotic Field","description":"Deploy a field that heals you and your allies."},{"name":"Helix Rockets","description":"Launch a volley of explosive rockets."},{"name":"Tactical Visor","description":"Automatically aims your weapon at targets in view."}],"at":1797014819041},"sombra":{"abilities":[{"name":"Machine Pistol","description":"Short-range automatic weapon."},{"name":"Hotfix","description":"Heal an ally over time for a set amount of health. Can also freely hack health packs and most enemy deployables."},{"name":"Cyberspace","description":"Launch a projectile that explodes on impact, creating a zone that weakens enemies and heals allies."},{"name":"Translocator","description":"Throw a beacon and teleport to it. Become stealthed for a short duration after teleporting."},{"name":"EMP","description":"Deal damage to all nearby enemies equal to a percentage of their current health, hacking them and destroying barriers around you."}],"at":1797014819041},"symmetra":{"abilities":[{"name":"Photon Projector","description":"Short-range beam weapon with increasing damage.  Hold to charge, release to fire explosive orb."},{"name":"Sentry Turret","description":"Deploy a small turret that damages and slows enemies."},{"name":"Teleporter","description":"Create two temporary teleporters that enable instant travel between them."},{"name":"Photon Barrier","description":"Deploy a massive energy barrier."}],"at":1797014819041},"torbjorn":{"abilities":[{"name":"Rivet Gun","description":"Slow firing, long-ranged weapon.  Inaccurate but powerful short-range weapon."},{"name":"Forge Hammer","description":"Swing to repair your turret or damage an enemy."},{"name":"Deploy Turret","description":"Deploy a self-building turret."},{"name":"Overload","description":"Gain additional extra health as well as improved attack, movement, and reload speed."},{"name":"Molten Core","description":"Create pools of molten slag that damage enemies. Deals additional damage to armor."}],"at":1797014819041},"tracer":{"abilities":[{"name":"Pulse Pistols","description":"Short-range automatic weapons."},{"name":"Blink","description":"Teleport in the direction you are moving."},{"name":"Recall","description":"Travel back in time to your previous location and health."},{"name":"Pulse Bomb","description":"Throw out a powerful sticky explosive."}],"at":1797014819041},"vendetta":{"abilities":[{"name":"Palatine Fang","description":"Hard-light greatsword. Combo swings to end with a destructive overhead slash."},{"name":"Warding Stance","description":"Block with your sword, reducing frontal damage and deflecting melee attacks. Blocking damage depletes energy."},{"name":"Whirlwind Dash","description":"Rush forward into a circular slash."},{"name":"Soaring Slice","description":"Hurl your sword in the direction you are facing and then fly to it."},{"name":"Projected Edge","description":"Available while Warding Stance is active. Consume energy to fire a wide projectile."},{"name":"Sundering Blade","description":"Cleave through most defenses, dealing severe damage to enemies in front of you."}],"at":1797014819041},"venture":{"abilities":[{"name":"SMART Excavator","description":"Launch a seismic charge that bursts after a short distance."},{"name":"Drill Dash","description":"Dash forward while above or underground, pushing enemies back. The cooldown is accelerated while Burrow is active."},{"name":"Burrow","description":"Move underground and become invulnerable. Press or hold  LSHIFT  to emerge and damage enemies."},{"name":"Tectonic Shock","description":"Send out damaging shockwaves."}],"at":1797014819041},"widowmaker":{"abilities":[{"name":"Widow's Kiss","description":"Automatic assault weapon.  Hold for long-ranged sniper weapon."},{"name":"Grappling Hook","description":"Launch a hook that pulls you towards a ledge."},{"name":"Venom Mine","description":"Launch a poison trap."},{"name":"Infra-Sight","description":"Provide your team with a view of the enemy's location."}],"at":1797014819041},"winston":{"abilities":[{"name":"Tesla Cannon","description":"Electric frontal-cone weapon.  Hold to charge, release to fire focused electricity."},{"name":"Jump Pack","description":"Leap forward into the air. Landing on an enemy damages them."},{"name":"Barrier Projector","description":"Deploy a protective energy dome."},{"name":"Primal Rage","description":"Gain immense health, but you can only leap and punch enemies."}],"at":1797014819041},"wrecking-ball":{"abilities":[{"name":"Quad Cannons","description":"Automatic assault weapons."},{"name":"Grappling Claw","description":"Launch a grappling claw to rapidly swing around the area. Enables high speed collisions to damage and knockback enemies."},{"name":"Roll","description":"Transform into a ball and increase maximum movement speed."},{"name":"Piledriver","description":"Slam into the ground below to damage and launch enemies upward."},{"name":"Adaptive Shield","description":"Create temporary extra health that increases with more nearby enemies. Some of the health can be transferred to allies."},{"name":"Minefield","description":"Deploy a massive field of proximity mines."}],"at":1797014819041},"wuyang":{"abilities":[{"name":"Xuanwu Staff","description":"Fire a damaging water orb. Hold to control its trajectory and empower its explosion."},{"name":"Restorative Stream","description":"Place a passive healing stream on an ally. Hold on the target to manually heal at an improved rate, consuming resource."},{"name":"Rushing Torrent","description":"Ride water to move faster and jump higher."},{"name":"Tidal Blast","description":"Protect an ally or yourself with water that detonates after a short duration. The explosion knocks down enemies and massively heals the host target."},{"name":"Guardian Wave","description":"Send a water wave forward that increases the amount of healing received by allies and knocks back enemies."}],"at":1797014819041},"zarya":{"abilities":[{"name":"Particle Cannon","description":"Short-range linear beam weapon.  Energy grenade launcher."},{"name":"Particle Barrier","description":"Create a damage barrier around you."},{"name":"Projected Barrier","description":"Create a damage barrier around an ally."},{"name":"Graviton Surge","description":"Launch a gravity well that pulls enemies to it."},{"name":"Energy","description":"Damage blocked by barriers increases Particle Cannon damage."}],"at":1797014819041},"zenyatta":{"abilities":[{"name":"Orb of Destruction","description":"Energy projectile weapon.  Charge to release more projectiles."},{"name":"Orb of Discord","description":"Launch this orb at an enemy to increase the damage they take."},{"name":"Orb of Harmony","description":"Launch this orb at an ally to heal them."},{"name":"Transcendence","description":"Become invulnerable, move faster, and heal nearby allies."},{"name":"Snap Kick","description":"Quick melee damage increased by 50%, and its knockback is significantly increased."}],"at":1797014819041}};

;
// Hero Coach application section: 03-advice-engine.js
function structuredCloneSafe(value){return JSON.parse(JSON.stringify(value));}
let heroKits = structuredCloneSafe(reviewedKits);
let kitsLoading = false;
let kitError = '';

// Traits describe kit requirements, not a ranking. Reworks invalidate the reviewed mapping.

;
const kitSignature=kit=>kit?.abilities?.map(a=>[a.name,a.description].map(text=>text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ')||'').join(':')).sort().join('|');
const reviewedKitSignatures=Object.fromEntries(Object.entries(reviewedKits).map(([key,kit])=>[key,kitSignature(kit)]));

;
function validKit(value){return value && Array.isArray(value.abilities)&&value.abilities.length>0&&value.abilities.every(a=>typeof a.name==='string'&&typeof a.description==='string')&&Number.isFinite(value.at)&&value.at<=Date.now();}
function restoreKits(value){for(const [key,kit] of Object.entries(value||{}))if(/^[a-z0-9-]+$/.test(key)&&validKit(kit)){if(!heroKits[key]||kit.at>heroKits[key].at)heroKits[key]=kit;}}
async function loadKits(){
  if(kitsLoading)return;
  const needed=catalog.filter(hero=>!heroKits[hero.key]||Date.now()-heroKits[hero.key].at>=86400000);
  if(!needed.length)return;
  // Keep the scoring input stable while individual descriptions arrive.
  const updated=Object.create(null);
  kitsLoading=true;kitError='';renderAdvice();let failures=0;
  try{
    for(const hero of needed){
      try{
        const result=await request('https://overfast-api.tekrop.fr/heroes/'+encodeURIComponent(hero.key)+'?locale=en-us');
        const entry={abilities:result.abilities,at:Date.now()};
        if(!validKit(entry))throw new Error("No usable hero description.");
        updated[hero.key]={abilities:entry.abilities.map(a=>({name:a.name,description:a.description})),at:entry.at};
      }catch(error){failures++;kitError="Some mechanics could not be refreshed. "+errorText(error);if(failures>=3)break;}
      // Respect the public endpoint's rate limit, including for the first full catalog load.
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }finally{restoreKits(updated);kitsLoading=false;persist();render();}
}

let playerPreferences = {}; // Legacy import compatibility only; never contributes to scoring.
function applyPreferences(value){
  if(!value || typeof value!=='object' || Array.isArray(value))return;
  playerPreferences=Object.fromEntries(Object.entries(value).filter(([key,item])=>/^[a-z0-9-]+$/.test(key)&&item&&[-1,0,1].includes(item.value)).map(([key,item])=>[key,{value:item.value,note:typeof item.note==='string'?item.note.slice(0,500):''}]));
}

;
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

;
function personalMeasurements(key,samples=personalSamples(key)){
 return HeroCoachReference.combineRates(samples).metrics;
}

;
const endpoint = mode => "https://overfast-api.tekrop.fr/players/" + encodeURIComponent(account.player) + "/stats/summary?platform=" + account.platform + "&gamemode=" + mode;

;
// Hero Coach application section: 04-recommendations.js
function node(tag,text = "",cls = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = cls;
  return item;
}
function portrait(hero) {
  const img = node("img");
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  if (hero?.portrait?.startsWith("https://")) img.src = hero.portrait;
  img.onerror = () => img.remove();
  return img;
}
function valid(stats) {
  return stats && Number.isFinite(stats.general?.games_played) && stats.heroes && typeof stats.heroes === "object"
    && !Array.isArray(stats.heroes) && Object.values(stats.heroes).every(value => value && typeof value === "object" && !Array.isArray(value));
}
function validMeta(rows) {
  return Array.isArray(rows) && rows.length > 0 && rows.every(row => typeof row.hero === "string"
    && Number.isFinite(row.winrate) && row.winrate >= 0 && row.winrate <= 100
    && Number.isFinite(row.pickrate) && row.pickrate >= 0 && row.pickrate <= 100);
}
function played(stats) {
  return stats && Number.isFinite(stats.games_played) && stats.games_played > 0
    && Number.isFinite(stats.games_won) && stats.games_won >= 0 && stats.games_won <= stats.games_played;
}
function winrate(stats) {
  if (!played(stats)) return null;
  return Number.isFinite(stats.winrate) ? stats.winrate : stats.games_won / stats.games_played * 100;
}

;
let lastIgnored=null;
function undoIgnored(){
  if(!lastIgnored||lastIgnored.account!==accountKey())return;
  const hero=lastIgnored.hero;lastIgnored=null;setIgnored(hero,false);
}
function setIgnored(hero,ignore){
  lastIgnored=ignore?{hero,account:accountKey()}:null;
  if(ignore)ignoredHeroes.add(hero);else ignoredHeroes.delete(hero);
  persist();render();
  const name=catalog.find(h=>h.key===hero)?.name||hero;
  byId("undoDismissal").hidden=!ignore;
  byId("dismissalNotice").textContent=ignore?name+" hidden from your suggestions.":name+" restored.";
  byId("dismissalFeedback").hidden=false;
  byId('adviceStatus').textContent=ignore?name+" ignored for this profile. The next heroes have moved up.":name+" is included in recommendations again.";
}
function resetSuggestions(){
  const count=ignoredHeroes.size;ignoredHeroes.clear();lastIgnored=null;byId("dismissalFeedback").hidden=true;persist();render();
  byId('adviceStatus').textContent=count+" ignored heroes are included again for "+displayTag()+". Performance checks still apply.";
}
function restoreIgnored(value){ignoredHeroes=new Set(Array.isArray(value)?value.filter(key=>typeof key==='string'&&/^[a-z0-9-]+$/.test(key)):[]);}

let progressHistory = {};
let updateEvidence = "No comparison with an earlier snapshot yet.";
function progressCounters(){
 const result={};for(const [mode,entry]of Object.entries(data))if(!errors[mode]){
  const heroes={};for(const [key,s]of Object.entries(entry.stats.heroes))if(played(s))heroes[key]={n:s.games_played,w:s.games_won,t:s.time_played,metric:metricCounterSnapshot(mode,key)};
  result[mode]={source:entry.source,season:mode==='competitive'?(entry.stats._season??profile?.competitive?.[account.platform]?.season??null):null,heroes};
 }return result;
}
function captureProgress(){
  const key=accountKey(),now=Date.now(),modesNow=progressCounters();
  if(!Object.keys(modesNow).length)return;
  const history=progressHistory[key]||[],last=history.at(-1);
  if(last && JSON.stringify(last.modes)===JSON.stringify(modesNow)){updateEvidence="No new hero counters received · the source may be delayed.";return;}
  let added=0,comparable=false;
  if(last)for(const [mode,current] of Object.entries(modesNow)){const old=last.modes[mode];if(!old||old.source!==current.source||(old.season??null)!==(current.season??null))continue;
    for(const [hero,s] of Object.entries(current.heroes)){const prior=old.heroes[hero];if(prior&&s.n>=prior.n&&s.w>=prior.w&&s.t>=prior.t&&s.w-prior.w<=s.n-prior.n){added+=s.n-prior.n;comparable=true;}}}
  updateEvidence=!last?"Baseline saved · recent form will be tracked from now on.":added>0?"New hero counters received · "+added+" additional hero games (hero switches may count).":comparable?"Source data changed; no additional hero games confirmed.":"Source or measurement period changed · new comparison baseline.";
  progressHistory[key]=[...history.filter(s=>s.at>=now-14*86400000),{at:now,modes:modesNow}].slice(-120);
}

;
let savedAccounts = {};
function switchCoachProfile(next) {
  lastIgnored=null;
  persist();
  generation++;
  providerDiagnostics=[];
  updateEvidence="No comparison for this profile yet.";
  account = next;
  selectedHero=null;
  // Keep the aim preference when changing player.
  data = {};
  errors = {};
  profile = null;
  profileError = false;
  career = {};
  for (const key of Object.keys(careerErrors)) delete careerErrors[key];

  goalRanks = {support:"auto",damage:"auto",tank:"auto"};
  rankOverrides = {support:"auto",damage:"auto",tank:"auto"};
  const saved = savedAccounts[accountKey()];
  restoreIgnored(saved?.ignoredHeroes);
  for (const mode of Object.keys(modes)) if (valid(saved?.data?.[mode]?.stats)) data[mode] = {...saved.data[mode],source:saved.data[mode].source||"Saved locally"};
  profile = saved?.profile || null;
  for (const role of ["support","damage","tank"]) {
    if (saved?.goalRanks?.[role] === "auto" || (ranks[saved?.goalRanks?.[role]] && saved.goalRanks[role] !== "all")) goalRanks[role] = saved.goalRanks[role];
    if (saved?.rankOverrides?.[role] === "auto" || ranks[saved?.rankOverrides?.[role]]) rankOverrides[role] = saved.rankOverrides[role];
  }
  for (const mode of Object.keys(modes)) if (validCareer(saved?.career?.[mode]?.stats)) career[mode] = saved.career[mode];
  persist();
}
function persist() {
  savedAccounts[accountKey()] = {data,profile,career,goalRanks,rankOverrides,ignoredHeroes:[...ignoredHeroes]};
  try {
    localStorage.setItem(storageKey,JSON.stringify({progressHistory,account,personal,profileProvider,playerPreferences,goalRanks,rankOverrides,metaCache,heroKits,accounts:savedAccounts}));
    byId("historyStorage").textContent="History saved in this browser only · private browsing or clearing site data may erase it.";
  } catch {
    byId("storageNote").textContent = "Automatic saving is unavailable here.";
    const historyDetails=byId("historyStorage").closest?.("details");if(historyDetails)historyDetails.open=true;
    byId("historyStorage").textContent="History could not be saved. Recommendations still work, but recent tracking may restart after closing or reloading this page.";
  }
}
function restore() {
  try {
    const current=localStorage.getItem(storageKey);
    const saved = JSON.parse(current || localStorage.getItem('ow2-hero-coach-v3'));
    if(saved && !current){delete saved.goalRanks;for(const a of Object.values(saved.accounts||{}))delete a.goalRanks;}
    if(['auto','eu','overfast'].includes(saved?.profileProvider))profileProvider=saved.profileProvider;
    if(saved?.playerPreferences)applyPreferences(saved.playerPreferences);
    if(saved?.heroKits)restoreKits(saved.heroKits);
    // Undo the withdrawn automatic preference from the interim build only.
    if(saved?.preferenceMigrations?.necoy_no_ana_doctrine===true){for(const [key,entry] of Object.entries(saved.accounts||{})){if(/necoy-2548/i.test(key)&&Array.isArray(entry.ignoredHeroes))entry.ignoredHeroes=entry.ignoredHeroes.filter(k=>k!=='ana'&&k!=='doctrine');}}
    if (!saved) return;
    if(saved.progressHistory && typeof saved.progressHistory==="object")for(const [key,list] of Object.entries(saved.progressHistory)){if(Array.isArray(list))progressHistory[key]=list.filter(s=>Number.isFinite(s?.at)&&s.at<=Date.now()&&s.modes&&Object.values(s.modes).every(m=>typeof m?.source==="string"&&m.heroes&&Object.values(m.heroes).every(v=>Number.isFinite(v?.n)&&Number.isFinite(v?.w)&&Number.isFinite(v?.t)&&v.n>=0&&v.w>=0&&v.w<=v.n&&v.t>=0))).slice(-120);}
    if (/^.+-\d+$/.test(saved.account?.player) && ["pc","console"].includes(saved.account.platform) && regions[saved.account.region]) account = saved.account;
    personal = false; // Each new page starts in the general mode.

    for (const role of ["support","damage","tank"]) {
      if (saved.goalRanks?.[role] === "auto" || (ranks[saved.goalRanks?.[role]] && saved.goalRanks[role] !== "all")) goalRanks[role] = saved.goalRanks[role];
      if (saved.rankOverrides?.[role] === "auto" || ranks[saved.rankOverrides?.[role]]) rankOverrides[role] = saved.rankOverrides[role];
    }
    for (const [key,entry] of Object.entries(saved.metaCache || {})) {
      if (validMeta(entry?.rows) && Number.isFinite(entry.at) && entry.at <= Date.now() && (!metaCache[key] || entry.at > metaCache[key].at)) metaCache[key] = entry;
    }
    savedAccounts = saved.accounts || {};
    const entry = savedAccounts[accountKey()];
    restoreIgnored(entry?.ignoredHeroes);
    for (const mode of Object.keys(modes)) if (valid(entry?.data?.[mode]?.stats)) data[mode] = {...entry.data[mode],source:entry.data[mode].source||"Saved locally"};
    profile = entry?.profile || null;
    for (const mode of Object.keys(modes)) if (validCareer(entry?.career?.[mode]?.stats)) career[mode] = entry.career[mode];
  } catch {}
}
function notice(message,error = false,detailsOnly = false) {
  const help=byId("privacyHelp"),status=byId("status");
  byId("connectionStatus").textContent=message;
  byId("headerNotice").hidden=detailsOnly&&!error;
  if(help)help.hidden = !(error && /None of the selected profile sources|private profile|profile not found/i.test(message));
  if(status){status.textContent = message;status.classList.toggle("error",error);}
}

;
const presetPlayers = ["Necoy-2548","Johnnei-2958","Maeryll-2831","Myaaw-2156","Rheonry-2804","Teilya-2311"];
function syncControls() {
  for (const [index, player] of presetPlayers.entries()) {
    byId("preset"+index).setAttribute("aria-pressed",String(account.player.toLowerCase()===player.toLowerCase()));
  }
  byId("personalToggle").setAttribute("aria-checked",String(personal));
  byId("personalToggle").textContent = "Less Aim";
  byId("personalToggle").title = personal?"Less Aim prioritizes forgiving kits where your results support the pick.":"Favor heroes with forgiving aim requirements.";
  const aimHelp=byId('aimHeroTiers')?.parentElement;
  if(aimHelp){
    aimHelp.ontoggle=renderAimHeroList;
    renderAimHeroList();
  }
  for (const button of document.querySelectorAll("[data-role]")) button.setAttribute("aria-pressed",String(button.dataset.role === selectedRole));
  byId("modeExplanation").textContent = personal ? "Your results + role win-rate data · preference for heroes that rely less on precision." : "The loaded player's results + role win-rate data.";
}

;
function pickReadiness(){
  const key=[account.player.toLowerCase(),account.platform].join('|'),batch=referenceBatch[key];
  const hasProfile=Object.keys(data).length>0;
  if(busy&&!hasProfile)return {hold:true,text:'Loading the profile for '+displayTag()+'…'};
  if(!hasProfile)return {hold:true,text:Object.keys(errors).length?'Picks unavailable · See Data and connection for the profile error.':'Load a public profile to see your hero picks.'};
  if(referencePending.has(key)||batch?.state==='loading'||batch?.partial)
    return {hold:true,text:'Profile loaded · Comparing your heroes with peers before ranking your picks…'};
  if(busy||(typeof waitForCoachMeta!=='function'&&['support','damage','tank'].some(role=>pendingMeta.has(metaKey(active,roleRank(role))))))
    return {hold:true,text:'Updating profile and rank stats before ranking your picks…'};
  if(Object.keys(modes).every(mode=>errors[mode]))return {text:'Saved profile · The refresh failed. Picks use the last available stats.'};
  if(batch?.state!=='ready')return {text:'Peer check unavailable · Picks use the data on hand. Refresh to retry.'};
  if(pendingMeta.size)return {text:'Rank win rates are updating. Picks may change.'};
  if(kitsLoading)return {text:personal?'Peer check complete · Less Aim picks may change as hero abilities update.':'Top three ready · Checking hero abilities for trial picks.'};
  return {text:''};
}

;
// Hero Coach application section: 08-progress-tracking.js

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


;
// Hero Coach application section: 06-data-sources.js
function metaURL(mode,division,platform = account.platform,region = account.region) {
  const params = new URLSearchParams({platform,gamemode:mode,region});
  if (mode === "competitive" && division !== "all") params.set("competitive_division",division);
  return "https://overfast-api.tekrop.fr/heroes/stats?" + params;
}
async function request(url,signal) {
  let response;
  try {
    const timeout = AbortSignal.timeout(20000);
    response = await fetch(url,{cache:"no-store",credentials:"omit",signal:signal?AbortSignal.any([signal,timeout]):timeout});
  } catch (error) {
    const host = (() => { try { return new URL(url).host; } catch { return "the data source"; } })();
    if (error?.name === "TimeoutError") throw new Error("Request to " + host + " timed out after 20 seconds.");
    throw new Error("Could not reach " + host + ". The browser may be offline, blocking the request, or rejecting it through CORS.");
  }
  let body;
  try { body = await response.json(); } catch { throw new Error("HTTP "+response.status+" · The source did not return JSON (possibly an outage or security page)."); }
  if (!response.ok) {
    const descriptions = {403:"The source refused the request; this does not prove your profile is private.",404:"Profile not found. A recently public profile may still be cached.",429:"Too many requests.",503:"The source is temporarily unavailable.",504:"Blizzard did not respond in time."};
    const retry = body?.retry_after ?? body?.error?.retry_after;
    throw new Error("HTTP " + response.status + " · " + (descriptions[response.status] || "The source reported an error.")
      + (Number.isFinite(retry) && retry > 0 ? " Try again in " + Math.ceil(retry / 60) + " minutes." : ""));
  }
  return body;
}
function errorText(error) {
  if (error.name === "TimeoutError") return "The request took longer than 20 seconds.";
  if (error instanceof TypeError) return "Dashboard data error: " + (error.message || "an unexpected value could not be processed") + ". Reload the page; this is not a confirmed network failure.";
  return error.message || "An unexpected dashboard error occurred.";
}
async function loadMeta(force = false,division = roleRank(),background = false) {
  const key = metaKey(active,division);
  if (pendingMeta.has(key)) return pendingMeta.get(key);
  if (!force && metaCache[key] && Date.now() - metaCache[key].at < 3600000) return;
  const url = metaURL(active,division);
  const task = (async () => {
    try {
      const rows = await request(url);
      if (!validMeta(rows)) throw new Error("No usable meta stats for this selection.");
      metaCache[key] = {rows,at:Date.now(),url};
      delete metaErrors[key];
    } catch (error) { metaErrors[key] = errorText(error); }
    finally {
      pendingMeta.delete(key);
      persist();
      if(!background)render();
    }
  })();
  pendingMeta.set(key,task);
  if(!background)renderAdvice();
  return task;
}

async function loadAllMeta(force = false,token = generation,background = false) {
  const divisions = [...new Set(["support","damage","tank"].map(roleRank).concat(["support","damage","tank"].map(goalFor)))];
  // Sequential requests stay within the public instance's burst limit.
  for (const division of divisions) {
    if (token !== generation) return;
    await loadMeta(force,division,background);
  }
}
async function loadCareer(mode,token,signal) {
  const url = "https://overfast-api.tekrop.fr/players/" + encodeURIComponent(account.player) + "/stats/career?platform=" + account.platform + "&gamemode=" + mode;
  try {
    const stats = await request(url,signal);
    if (token !== generation) return;
    if (!validCareer(stats)) throw new Error("No detailed stats available.");
    career[mode] = {stats,at:Date.now(),source:"OverFast"};
    delete careerErrors[mode];
  } catch (error) { if (token === generation) careerErrors[mode] = errorText(error); }
}
async function loadMode(mode,token,next,signal) {
  const url = endpoint(mode);
  try {
    const stats = await request(url,signal);
    if (token !== generation) return;
    if (!valid(stats)) throw new Error("The source returned no usable profile stats.");
    next.data[mode] = {stats,at:Date.now(),source:"OverFast"};
    delete next.errors[mode];
  } catch (error) { if (token === generation) next.errors[mode] = errorText(error); }
}
async function loadProfile(url,token,next,signal) {
  try {
    const result = await request(url,signal);
    if (token === generation && typeof result.username === "string") {
      next.profile=mergeRankSummary(next.profile,result,account.platform);
      return true;
    }
  } catch {}
  return false;
}
let catalogRequest;
function loadCatalog() {
  catalogRequest ??= request("https://overfast-api.tekrop.fr/heroes").then(latest => {
    if (Array.isArray(latest) && latest.length && latest.every(hero => typeof hero.key === "string" && typeof hero.name === "string" && ["support","damage","tank"].includes(hero.role))) catalog = latest;
  }).catch(() => {}).finally(() => {catalogRequest=undefined;});
  return catalogRequest;
}
// In automatic mode an explicit privacy response can precede a less specific
// error from the fallback provider. Keep the original reason visible.
function profileFailureMessage(diagnostics){
  const failures=diagnostics.filter(d=>!d.ok&&d.name!=='OverFast · role ranks');
  if(failures.some(d=>/reports a private profile/i.test(d.message)))
    return "The selected source reports a private profile.";
  if(failures.length&&failures.every(d=>/^HTTP 404\b/.test(d.message)))
    return "Profile not found. Check the BattleTag and platform.";
  if(failures.length&&failures.every(d=>/^(Could not reach |Request to .* timed out|HTTP (429|5\d\d)\b)/.test(d.message)))
    return "Profile services are unavailable. Check your connection or try again later.";
  return "None of the selected profile sources could provide new stats. Open Data and connection for details.";
}
let profileRefresh;
async function refresh({checkSite = false,nextAccount = account} = {}) {
  const switching = nextAccount.player !== account.player || nextAccount.platform !== account.platform || nextAccount.region !== account.region;
  if (busy && !switching) return;
  profileRefresh?.abort();
  const controller = new AbortController();
  profileRefresh = controller;
  const {signal} = controller;
  busy = true;
  let refreshStage = "preparing the refresh";
  let token = generation;
  try {
    if (switching) {
      setAccount(nextAccount);
      token = generation;
    }
    const coach = typeof prepareCoachScore === 'function';
    if (coach) prepareCoachScore(account.platform);
    notice(checkSite?"Checking for a site update…":"Starting profile refresh…");
    for (const id of ["refresh","file","profileProvider"]) if(byId(id))byId(id).disabled=true;
    if (switching) render(); else renderAdvice();
    const siteUpdate = checkSite ? reloadUpdatedSite(signal) : false;
    captureProgress();
    refreshStage = "loading the profile sources";
    // The catalog has a complete local fallback. Refresh it in the background so
    // a slow or unavailable catalog endpoint cannot hold up the player's profile.
    void loadCatalog().then(() => {
      if (token === generation && !busy) render();
    }).catch(error => console.warn("Could not update the hero list", error));
    const [updated] = await Promise.all([siteUpdate,loadPersonal(token,signal)]);
    if(updated||token!==generation)return;
    if (Object.keys(errors).length === Object.keys(modes).length) {
      render();
      const cached = Object.keys(data).length ? " Previously loaded stats remain visible." : "";
      notice(profileFailureMessage(providerDiagnostics)+cached, true);
      return;
    }
    if(!referenceCache[referenceKey(selectedHero)])selectedHero=null;
    if(Object.keys(errors).length<2)notice("Profile loaded · refreshing rank win-rate data and hero descriptions…");
    render();
    queueReferences();
    refreshStage = "refreshing rank and meta data";
    const metaRefresh=loadAllMeta(true,token,coach);
    if(coach)void metaRefresh.then(()=>{
      if(token===generation&&!busy)render();
    }).catch(error=>console.warn('Could not render updated rank win rates',error));
    const detailed=Object.keys(modes).filter(mode=>data[mode]?.source === "OverFast" && !errors[mode]).map(mode=>loadCareer(mode,token,signal));
    await Promise.all([coach?waitForCoachMeta(metaRefresh):metaRefresh,...detailed]);
    if (token !== generation) return;
    captureProgress();
    queueReferences();
    // Catalog already fetched alongside the profile.
    void loadKits().catch(error=>{kitError=errorText(error);});
    refreshStage = "saving the refreshed results";
    persist();
    const failures = Object.keys(errors).length;
    const sources=[...new Set(Object.entries(data).filter(([mode])=>!errors[mode]).map(([,entry])=>entry.source))];
    if(failures){
      notice("Some stats are missing. "+(Object.keys(data).length?"Previously loaded stats remain visible. ":"")+"Open Data and connection for each source's error.",true);
    }else{
      notice("Profile refreshed via "+sources.join(' + ')+'.',false,true);
    }
    render();
  } catch(error) {
    if(!signal.aborted){notice("Refresh stopped while " + refreshStage + ". Your loaded stats remain available. " + errorText(error),true);try{render();}catch{}}
  } finally {
    if (profileRefresh === controller) {
      profileRefresh = undefined;
      busy = false;
      for (const id of ["refresh","file","profileProvider"]) if(byId(id))byId(id).disabled=false;
      try{renderAdvice();}catch(error){notice("Dashboard controls could not be refreshed: "+errorText(error),true);}
    }
  }
}

;
// Presentation only. Inspect the same profile and benchmark state used by Coach.
// A successful check doesn't mean the publisher has posted the latest matches.
function coachHealth({player,busy,modes,data,career,errors,careerErrors,profileError,peers,globalStats,now}){
 const rows=[];
 const status=(state,label,title,hint)=>({state,label,title,hint,rows});
 if(!player)return status('idle','No profile loaded','Check your profile data','Enter your BattleTag or choose a quick profile.');
 const keys=Object.keys(modes),loaded=keys.filter(key=>data[key]?.stats);
 const pending=()=>status('pending','Update pending','Checking your stats…','Your recommendations will update when the checks finish.');
 if(busy&&!loaded.length)return pending();
 if(!loaded.length)return status('error','Connection issue','Couldn’t load your stats','Check your BattleTag, platform and profile visibility. You can try another source in Advanced connection settings.');
 const available=(name,state,text)=>rows.push({name,state,text});
 let details=0;
 for(const key of keys){
  const entry=data[key],games=entry?.stats?.general?.games_played;
  const count=Number.isFinite(games)?games.toLocaleString('en-US')+(games===1?' game':' games'):'No game count';
  const imported=/file|JSON/i.test(entry?.source);
  const old=!Number.isFinite(entry?.at)||entry.at>now||now-entry.at>48*3600000;
  const note=errors[key]?'Previous data':imported?'Snapshot':old?'Check date':'';
  available(modes[key],!entry||note||!games?'limited':'ok',entry?[count,note].filter(Boolean).join(' · '):'Unavailable');
  const detail=career[key];
  if(entry&&!careerErrors[key]&&detail?.stats&&Object.keys(detail.stats).length&&
     (!detail.source||detail.source===entry.source)&&!(detail.at<entry.at))details++;
 }
 const coverage=(name,value)=>available(name,value,value==='ok'?'Available':value==='pending'?'Checking…':value==='limited'?'Partial':'Unavailable');
 coverage('Hero performance',!details?'missing':details===loaded.length?'ok':'limited');
 coverage('Peer comparisons',peers);
 coverage('Global hero stats',globalStats);
 if(busy)return pending();
 if(keys.every(k=>errors[k]))return status('error','Connection issue','Refresh failed','You’re seeing previously loaded stats. Check your profile visibility or try again later.');
 if(rows.some(r=>r.state==='pending'))return pending();
 if(rows.some(r=>r.state!=='ok')||profileError)return status('limited','Limited data','Some stats are missing or older',
  profileError?'Role ranks could not be refreshed. We use available ranks or the Platinum baseline.':'Your picks use the available data. Refresh later to check for updates.');
 return status('ok','Up to date','Profile checked','New matches may take time to appear on your public profile.');
}

function renderCoachHealth(){
 const key=account.player.toLowerCase()+'|'+account.platform;
 const batch=referenceBatch[key];
 const roles=['support','damage','tank'];
 const coverage=values=>values.every(Boolean)?'ok':values.some(Boolean)?'limited':'missing';
 const ranks=roles.map(role=>metaKey('competitive',roleRank(role)));
 const globalStats=ranks.some(k=>pendingMeta.has(k))?'pending':
   coverage(roles.map((role,i)=>!metaErrors[ranks[i]]&&metaEntry(role)?.rows?.length));
 let peers='missing';
 if(referencePending.has(key)||batch?.state==='loading')peers='pending';
 else if(batch?.state==='ready'){
  const played=catalog.filter(h=>Object.values(data).some(d=>d.stats?.heroes?.[h.key]?.time_played>0));
  const usable=played.some(hero=>{
   const metrics=referenceResult(hero.key)?.current?.metrics;
   return metrics?.deaths&&metrics[hero.role==='support'?'healing':'damage'];
  });
  if(usable)peers=batch.partial?'limited':'ok';
 }
 const health=coachHealth({player:account.player,busy,modes,data,career,errors,careerErrors,profileError,peers,globalStats,now:Date.now()});
 const badge=byId('healthStatus'),rows=byId('healthRows'),action=byId('healthAction');
 badge.dataset.state=health.state;
 if(badge.textContent!==health.label)badge.textContent=health.label;
 byId('healthTitle').textContent=health.title;
 byId('healthHint').textContent=health.hint;
 action.disabled=busy;
 action.querySelector('use').setAttribute('href',account.player?'#reloadIcon':'#person');
 action.querySelector('span').textContent=!account.player?'Load profile':busy?'Refreshing…':'Refresh stats';
 rows.hidden=!health.rows.length;
 rows.replaceChildren(...health.rows.map(({name,state,text})=>{
  const row=node('div'),value=node('dd',text,'health-status');
  value.dataset.state=state;
  row.append(node('dt',name),value);
  return row;
 }));
 const times=Object.values(data).map(d=>d.at).filter(Number.isFinite);
 const stamp=byId('healthTime');
 stamp.hidden=!times.length;
 stamp.textContent=times.length?'Last retrieved · '+date(Math.max(...times)):'';
}

if(typeof module!=='undefined'&&module.exports)module.exports={coachHealth};

;
// Copy only the active profile's scoring inputs. No account IDs, UI state or other profiles.
function scoreInput() {
  const key=[account.player.toLowerCase(),account.platform].join('|');
  const batch=referenceBatch[key];
  const refs={};
  for(const hero of catalog) {
    const row=referenceCache[referenceKey(hero.key)];
    if(row)refs[hero.key]=row;
  }
  const meta={};
  for(const role of ['support','damage','tank'])for(const division of [roleRank(role),goalFor(role)]) {
    const id=metaKey(active,division);
    if(metaCache[id])meta[id]=metaCache[id];
  }
  const modesOnly=source=>Object.fromEntries(Object.entries(source).map(([m,{stats,at,source}])=>[m,{stats,at,source}]));
  const flags=source=>Object.fromEntries(Object.keys(source).filter(k=>source[k]).map(k=>[k,true]));
  return {platform:account.platform,region:account.region,catalog,personal,rankOverrides,goalRanks,
    data:modesOnly(data),career:modesOnly(career),careerErrors:flags(careerErrors),errors:flags(errors),
    profile:profile&&{competitive:profile.competitive,_fetchedAt:profile._fetchedAt},profileError:!!profileError,
    meta,metaErrors:flags(metaErrors),ignored:[...ignoredHeroes],history:progressHistory[accountKey()]||[],
    refs,reference:batch?{state:batch.state,partial:batch.partial}:null,
    kits:Object.fromEntries(Object.entries(heroKits).filter(([k,v])=>v.at!==reviewedKits[k]?.at))};
}
function wireInput(input){
  return JSON.stringify(input,(k,v)=>['tag','player','battletag','player_id','playerId','username','signature','players'].includes(k)?undefined:v);
}


;
// The browser receives a tree of display text and allowed UI attributes only.
function displayNode(item){
  if(typeof item==='string')return document.createTextNode(item);
  const [tag,attrs,children]=item;
  if(!/^(a|article|aside|button|details|div|em|h[1-6]|i|img|label|li|ol|option|p|select|small|span|strong|summary|caption|table|tbody|td|th|thead|tr|ul|b|section|br|time)$/.test(tag))throw Error('Invalid display element');
  const el=document.createElement(tag);
  for(const [name,value] of Object.entries(attrs)){
    if(name==='widthPercent'){el.style.width=value;continue;}
    if(name==='value')continue;
    if(/^(href|src)$/.test(name)&&!/^https:\/\//.test(value))continue;
    if(/^(aria-[a-z-]+|class|type|id|title|alt|src|href|rel|target|loading|decoding|hidden|disabled|scope|colSpan|tabIndex|data-hero)$/.test(name))el.setAttribute(name,value);
  }
  el.append(...children.map(displayNode));
  if('value' in attrs)el.value=attrs.value;
  return el;
}
function makeRequest(){
  let current,previous='',answer;
  function reset(){
    current?.abort();current=null;previous='';answer=null;
  }
  function request(input,onReady){
    const body=wireInput(input);
    if(previous===body)return answer;
    reset();
    const controller=current=new AbortController();
    previous=body;
    const timer=setTimeout(()=>controller.abort(),75000);
    (async()=>{
      try{
        const headers={'Content-Type':'application/json'};
        let payload=body;
        if(typeof CompressionStream==='function'){
          payload=await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
          headers['Content-Encoding']='gzip';
        }
        const res=await fetch(scoreEndpoint,{method:'POST',headers,body:payload,signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});
        if(!res.ok)throw Error(res.status===429?'Too many requests. Wait a minute and retry.':'Scoring is temporarily unavailable.');
        const value=await res.json();
        if(current===controller)answer=value;
      }catch(error){
        if(current===controller)answer={error:error.message?.startsWith('Too many')?error.message:'Scoring is temporarily unavailable.'};
      }finally{clearTimeout(timer)}
      if(current===controller)onReady();
    })();
    return null;
  }
  request.reset=reset;
  return request;
}
function scoreFailure(target,message,retry){
  const button=node('button','Retry');
  button.type='button';button.onclick=retry;
  target.replaceChildren(document.createTextNode(message+' '),button);
}


;
const coachRequest=makeRequest(),detailRequest=makeRequest();
let currentReport=null, initialRoster=null, reportGeneration, scoreWarmup;
function prepareCoachScore(platform){
  if(!account.player)return;
  void loadCounterwatch(platform);
  if(scoreWarmup||!scoreEndpoint.startsWith('https://'))return;
  const url=new URL('/health',scoreEndpoint);
  scoreWarmup=fetch(url,{mode:'no-cors',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(70000)})
    .catch(()=>{}).finally(()=>{scoreWarmup=null;});
}
function waitForCoachMeta(refresh){
  let timer;
  const headStart=new Promise(resolve=>{timer=setTimeout(resolve,2000);});
  return Promise.race([refresh,headStart]).finally(()=>clearTimeout(timer));
}
function renderAimHeroList(){
  const target=byId('aimHeroTiers');
  if(target&&currentReport)target.replaceChildren(...currentReport.parts.aimHeroTiers.map(displayNode));
}
function renderProfileRoleAdvice(summary){
  const panel=byId('roleAdvice');
  if(panel){
    panel.hidden=!summary;
    panel.replaceChildren(...(currentReport?.parts.roleAdvice||[]).map(displayNode));
  }
  for(const button of document.querySelectorAll('[data-pick-role]')){
    const active=button.dataset.pickRole===summary?.strongest?.role;
    button.classList.toggle('is-strongest',active);
    if(active)button.setAttribute('aria-label',summary.strongest.label+', strongest role');
    else button.removeAttribute('aria-label');
  }
}
function renderRoster(){
  const detail=byId('heroDetail'),list=byId('roster'),empty=byId('empty');
  if(!currentReport){list.replaceChildren();detail.replaceChildren();empty.textContent='';return}
  const role=selectedRole;
  const hero=catalog.find(h=>h.key===selectedHero&&h.role===role)?.key||null;
  const ready=currentReport.role===role&&(!hero||hero===currentReport.selectedHero);
  if(ready)detailRequest.reset();
  const result=ready?currentReport:detailRequest({tool:'detail',role,hero,state:scoreInput()},renderRoster);
  detail.replaceChildren();empty.textContent='';
  if(!result||result.error){
    if(list.dataset.role!==role)list.replaceChildren();
    if(result?.error)scoreFailure(empty,result.error,()=>{detailRequest.reset();renderRoster()});
    else empty.textContent='Loading hero performance…';
    return;
  }
  selectedHero=result.selectedHero;
  for(const id of ['empty','roster','heroDetail'])byId(id).replaceChildren(...result.parts[id].map(displayNode));
  list.dataset.role=role;
  for(const button of list.querySelectorAll('button')){
    const key=catalog.find(h=>h.name===button.getAttribute('aria-label'))?.key;
    button.onclick=()=>{selectedHero=key;renderRoster();void loadReference(key)};
  }
}
function requestBoard(board,status,readiness){
  if(reportGeneration!==generation){
    coachRequest.reset();detailRequest.reset();initialRoster=null;currentReport=null;
    board.replaceChildren();renderProfileRoleAdvice(null);
    reportGeneration=generation;
  }
  if(!readiness.hold)initialRoster??={role:selectedRole,hero:selectedHero};
  const report=readiness.hold?null:coachRequest({tool:'coach',...initialRoster,state:scoreInput()},render);
  board.setAttribute('aria-busy',String(Boolean(!report&&(!readiness.hold||busy))));
  if(!report?.parts){
    if(!currentReport)renderRoster();
    if(report?.error){
      const message=currentReport?report.error+' Showing your last picks.':report.error;
      scoreFailure(status,message,()=>{coachRequest.reset();render()});
    }else if(!readiness.hold){
      status.textContent=currentReport?'Updating your hero picks…':'Ranking your heroes…';
    }
    return;
  }
  if(currentReport===report)return;
  currentReport=report;
  const label={support:'Support',damage:'DPS',tank:'Tank'};
  const role=k=>k?{role:k,label:label[k]}:null;
  renderProfileRoleAdvice({strongest:role(report.summary?.strongest),queue:role(report.summary?.queue)});
  board.style.setProperty('--shared-rows',report.rows);
  board.classList.add('aligned-picks');
  const open=new Set([...board.querySelectorAll('details[open][id]')].map(d=>d.id));
  board.replaceChildren(...report.parts.recommendations.map(displayNode));
  for(const d of board.querySelectorAll('details[id]'))d.open=open.has(d.id);
  for(const button of board.querySelectorAll('.dismiss-pick,.flex-dismiss')){
    const key=catalog.find(h=>h.name===button.getAttribute('aria-label').replace(/^Ignore (flex )?/,''))?.key;
    button.onclick=()=>{if(key)setIgnored(key,true)};
  }
  for(const select of board.querySelectorAll('select')){
    const [,which,key]=/^(Target|Comparison) rank (tank|damage|support)$/.exec(select.getAttribute('aria-label'));
    select.onchange=()=>{
      (which==='Target'?goalRanks:rankOverrides)[key]=select.value;
      persist();render();loadAllMeta();queueReferences();
    };
  }
  renderAimHeroList();
}


;
function renderAdvice() {
  syncControls();
  byId('resetSuggestions').disabled=ignoredHeroes.size===0;
  byId('resetSuggestions').textContent="Restore all suggestions"+(ignoredHeroes.size?' ('+ignoredHeroes.size+')':'');
  const entry = combinedGeneral();
  const meta = metaEntry();
  let metaText = metaLabel() + " · ";
  if (meta) metaText += "Fetched " + date(meta.at) + (Date.now() - meta.at > 3600000 ? " · saved stats, possibly outdated" : "");
  else metaText += "No meta stats loaded yet";
  if (pendingMeta.has(metaKey(active,roleRank()))) metaText += " · refreshing…";
  if (metaErrors[metaKey(active,roleRank())]) metaText += " · " + metaErrors[metaKey(active,roleRank())] + (meta ? " · previous stats remain visible" : "");
  byId("metaStatus").replaceChildren(node("span",metaText));
  const link = node("a","Source","source-link");
  link.href = metaURL(active,roleRank());
  link.target = "_blank";
  link.rel = "noopener";
  byId("metaStatus").append(link);
  const loaded = Object.keys(modes).filter(mode=>data[mode]);
  byId("adviceStatus").textContent = loaded.length === 2 ? "Experience from Competitive + Quick Play · meta from Competitive."
    : loaded.length ? "Experience from " + modes[loaded[0]] + " · the other mode is missing."
    : "Personal data is missing. Recommendations are provisional.";
  const recommendationScroll = byId("recommendations").scrollLeft;
  const readiness=pickReadiness(),status=byId('pickStatus');
  if(status.textContent!==readiness.text)status.textContent=readiness.text;
  const board=byId('recommendations');
  board.setAttribute('aria-busy',String(Boolean(busy||(readiness.hold&&loaded.length))));

;
requestBoard(board,status,readiness);board.scrollLeft=recommendationScroll;}
;
function render() {

  const parts = displayTag().split("#");
  byId("playerHeading").replaceChildren(document.createTextNode(parts[0]),node("span",parts[1] ? "#" + parts[1] : ""));
  byId("playerContext").textContent = account.platform.toUpperCase() + " / " + regions[account.region];
  byId("profileLink").href = "https://overwatch.blizzard.com/en-us/career/" + encodeURIComponent(account.player) + "/";
  for (const mode of Object.keys(modes)) byId(mode + "Link").href = endpoint(mode);
  renderAdvice();

  const general = combinedGeneral();
  byId("overviewStats").replaceChildren(...[["Games",fmt(general?.games_played)],["Win rate",percent(winrate(general))],["Playtime",duration(general?.time_played)]].map(([label,value]) => {
    const item=node("div");item.append(node("strong",value),node("small",label));return item;
  }));
  const timestamps = Object.values(data).map(entry=>entry.at).filter(Number.isFinite);
  byId("freshness").textContent=updateEvidence+" New matches may take about an hour to appear in public stats.";
  byId("stamp").textContent = "Stats last retrieved · " + (timestamps.length ? date(Math.max(...timestamps)) : "Unknown");
  renderProviders();
  byId("dataDetails").replaceChildren(...Object.entries(modes).map(([mode,label])=>node("p",label + " · " + (data[mode] ? fmt(data[mode].stats.general.games_played) + " games · " + (data[mode].source||"Saved source") + " · " + date(data[mode].at) : "no profile data") + (errors[mode] ? " · " + errors[mode] : ""))));
  renderRoster();
}

;
// Page controls for the existing Hero Coach scripts. Run after
// the ranking engine and before the classic account and startup bindings.
(() => {
  const ui = id => document.getElementById(id);
  const links = coachLinks;
  const incoming = links.read();
  const preferences = ui("defaultRole");
  const board = ui("recommendations");
  const buttons = [...document.querySelectorAll("[data-pick-role]")];
  const roles = ["support", "damage", "tank"];
  const labels = {support:"Support", damage:"DPS", tank:"Tank"};
  const current = () => Object.keys(data).length > 0;
  // The update marker is consumed by restoreAfterSiteUpdate during startup.
  const update = history.state?.heroCoachUpdate;
  let manual = incoming?.view || globalThis.overwatchNav?.preferredRole || update?.view || update?.selectedRole || null;
  let advice = null;
  const profiles = ui("profiles");
  const shortcuts = presetPlayers.map(player => player + ":pc");
  let previousIdentity = "";

  // A blank visit must never refresh a preset or restore someone else's
  // account. Only a deliberate link or a submitted BattleTag starts a load.
  presetPlayers.length = 0;
  account = {player:"",platform:"pc",region:"europe"};
  persist = () => {
    // Keep profile-specific choices and counters in this tab only.
    if (account.player) savedAccounts[accountKey()] = {
      data, profile, career, goalRanks, rankOverrides, ignoredHeroes:[...ignoredHeroes]
    };
  };
  restore = () => {
    streetSeason = incoming?.season || (new Date().getMonth() === 11 ? "christmas" : "base");
    wallpaper = incoming?.wallpaper || "original";
    if (update?.preferred) preferences.value = update.preferred;
    if (!incoming?.player) return;
    const {player,platform,region,provider,lessAim,preferred} = incoming;
    account = {player,platform,region};
    profileProvider = provider;
    personal = lessAim;
    preferences.value = preferred;
  };

  function showForm() {
    ui("battletag").value = displayTag();
    ui("platform").value = account.platform;
    ui("region").value = account.region;
    ui("profileProvider").value = profileProvider;
  }
  function toggleMenu(open) {
    ui("profilePanel").hidden = !open;
    ui("playerMenu").setAttribute("aria-expanded", String(open));
    ui("copyFallback").hidden = true;
    ui("linkFeedback").textContent = "Personal links include your BattleTag and choices.";
  }
  function loadPlayer(player,platform,region) {
    if (profiles.open) profiles.close();
    globalThis.overwatchNav?.choose();
    refresh({checkSite:true,nextAccount:{player,platform,region}});
  }

  function submitProfile(input,platform,region) {
    const player = links.tag(input.value);
    if (!player) {
      const message = "Enter your complete BattleTag, including the number after #.";
      if (profiles.open) {
        input.setCustomValidity(message);
        input.reportValidity();
      } else {
        notice(message,true);
        input.focus();
      }
      return;
    }
    loadPlayer(player,platform.value,region.value);
  }

  function showProfiles() {
    toggleMenu(false);
    ui("quickTag").setCustomValidity("");
    ui("quickTag").value = ui("battletag").value;
    ui("quickPlatform").value = ui("platform").value;
    ui("quickRegion").value = ui("region").value;
    // Match Map Picks. Show shortcuts on demand, never prefetch a profile.
    const keys = new Set([...shortcuts, ...Object.keys(savedAccounts)]);
    const presets = ui("presets");
    presets.replaceChildren();
    for (const key of keys) {
      const [player,platform] = key.split(":");
      if (!links.tag(player) || !["pc","console"].includes(platform)) continue;
      const name = player.replace(/-\d+$/, "");
      const button = node("button", name + (platform === "pc" ? "" : " · Console"));
      button.type = "button";
      button.title = player.replace(/-(\d+)$/, "#$1");
      button.setAttribute("aria-pressed", String(current() && key === accountKey()));
      button.onclick = () => loadPlayer(player,platform,ui("quickRegion").value);
      presets.append(button);
    }
    if (!current()) ui("playerMenu").setAttribute("aria-expanded", "true");
    profiles.showModal();
  }

  function updateForm() {
    const loaded = current();
    renderCoachHealth();
    const id = accountKey() + ":" + account.region;
    if (previousIdentity !== id) {
      previousIdentity = id;
      showForm();
    }
    ui("loadLabel").hidden = loaded;
    ui("playerHeading").hidden = !loaded;
    ui("playerMenu").setAttribute("aria-controls",loaded ? "profilePanel" : "profiles");
    if (loaded) ui("playerMenu").removeAttribute("aria-haspopup");
    else ui("playerMenu").setAttribute("aria-haspopup","dialog");
    ui("profileForm").hidden = loaded;
    ui("intro").hidden = loaded;
    ui("overviewStats").hidden = !loaded;
    ui("welcomeGuide").hidden = loaded || busy;
    if (!loaded) for (const section of document.querySelectorAll(".coach-help")) delete section.dataset.tone;
    ui("result").hidden = !loaded;
    ui("snapshots").hidden = !account.player;
    ui("metaStatus").hidden = !loaded;
    ui("loadProfile").textContent = busy && !loaded ? "Loading…" : "Load my profile";
    ui("loadProfile").setAttribute("aria-busy", String(busy));
    document.body.dataset.view = loaded ? "picks" : busy ? "loading" : "welcome";
  }

  const originalRefresh = refresh;
  refresh = async (options = {}) => {
    const next = options.nextAccount || account;
    if (!next.player) return;
    const switched = next.player !== account.player || next.platform !== account.platform || next.region !== account.region;
    if (switched) {
      manual = null;
      advice = null;
      closeInfoPopover(null);
      ui("performance").open = false;
    }
    toggleMenu(false);
    await originalRefresh(options);
    updateForm();
  };

  const defaultView = () => preferences.value === "auto"
    ? advice?.strongest?.role || advice?.queue?.role ||
      roles.find(role => board.querySelector("article." + role + " .pick")) || selectedRole
    : preferences.value;

  function showRole() {
    const view = manual || defaultView();
    board.dataset.visibleRole = view;
    ui("result").dataset.tone = view;
    for (const section of document.querySelectorAll(".coach-help")) section.dataset.tone = view;
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.pickRole === view)));
    for (const article of board.children) article.hidden = view !== "all" && !article.classList.contains(view);
    const count = board.querySelectorAll("article." + view + " .pick").length;
    ui("advice").textContent = view === "all" ? "All roles" : count === 3 ? "Your top three" : "Your picks";
    const rank = board.querySelector("article." + view + " .current-rank strong");
    const context = ui("roleLabel");
    // In a single-role view the rank itself opens that role's settings.
    const previous = context.querySelector(".goal-settings");
    if (previous) {
      previous.open = false;
      previous.querySelector("summary").textContent = "Rank & source";
      previous.querySelector("summary").removeAttribute("aria-label");
      board.querySelector("article." + previous.dataset.rankRole + " .rank-flow").append(previous);
    }
    context.replaceChildren();
    if (view !== "all" && rank) {
      const flow = rank.closest(".rank-flow");
      const settings = flow.querySelector(".goal-settings");
      settings.dataset.rankRole = view;
      const summary = settings.querySelector("summary");
      summary.textContent = rank.textContent;
      summary.title = "Rank & source";
      summary.setAttribute("aria-label", labels[view] + " · " + rank.textContent + " · Rank & source");
      context.append(settings);
      if (advice?.strongest?.role === view) context.append(node("b","Strongest role"));
    }
    if (view !== "all" && selectedRole !== view) {
      selectedRole = view;
      selectedHero = null;
      if (current()) {
        for (const tab of document.querySelectorAll("[data-role]")) tab.setAttribute("aria-pressed", String(tab.dataset.role === view));
        renderRoster();
      }
    }
    updateForm();
  }

  // The same evidence requirement that earns the existing strongest-role
  // badge drives the default. Never invent a badge for a fallback role.
  const profileAdvice = renderProfileRoleAdvice;
  renderProfileRoleAdvice = value => {
    advice = value;
    profileAdvice(value);
  };

  function decorate() {
    for (const article of board.children) {
      // Use the same role icon in the comparison columns and the two role selectors.
      const selector = buttons.find(button => article.classList.contains(button.dataset.pickRole));
      const icon = selector?.querySelector("svg");
      if (icon) article.querySelector(".role-mark")?.replaceChildren(icon.cloneNode(true));
      const tail = article.querySelector(".role-tail");
      const ranking = tail.querySelector(".full-role-ranking > summary");
      if (ranking) {
        const mark = ui("heroes").querySelector("svg").cloneNode(true);
        mark.querySelector("use").setAttribute("href","#ranking");
        ranking.prepend(mark);
      }
      // The original uses a shared row count across roles. A player with
      // few Tank games must still get one full row of Support picks here.
      for (const card of tail.querySelectorAll(":scope > .pick")) article.insertBefore(card,tail);
      const picks = [...article.querySelectorAll(".pick")];
      article.style.setProperty("--count", String(picks.length || 1));
      picks.forEach((card,i) => {
        const name = card.getAttribute("aria-label");
        const title = card.querySelector(".hero-stats-title");
        title.querySelector(".pick-name").textContent = name;
        title.prepend(node("small","0" + (i+1) + (i === 0 ? " / Top pick" : " / Alternative"),"place"));
        const action = title.querySelector(".hero-stats-action");
        action.setAttribute("aria-hidden","true");
        action.textContent = "Full stats";
        card.append(action);
        const summary = card.querySelector(".hero-stats-entry > summary");
        summary.setAttribute("aria-label", (i+1) + ". " + name + " · Full stats");
        const hero = catalog.find(h => h.name === name);
        if (hero) {
          const content = card.querySelector(".info-content");
          const more = node("button","Explore " + name + " performance","performance-link");
          more.onclick = () => openPerformance(hero);
          content.prepend(more);
        }
      });
      const trial = tail.querySelector(".trial-heading");
      if (trial) {
        const title = trial.querySelector(".hero-stats-title");
        title.prepend(tail.querySelector(".flex-label"));
        const sample = tail.querySelector(".flex-choice > .advice-confidence");
        if (sample) title.append(sample);
        const action = title.querySelector(".hero-stats-action");
        action.textContent = "Why this pick?";
        trial.querySelector("summary").append(action);
      }
    }
    board.classList.toggle("compare-rows", board.querySelectorAll(".pick").length === 9);
    ui("resetSuggestions").hidden = ui("resetSuggestions").disabled;
    showRole();
  }

  const originalAdvice = renderAdvice;
  renderAdvice = () => {
    if (!account.player) return;
    ui("roleLabel").replaceChildren();
    originalAdvice();
    decorate();
  };
  const fullRender = render;
  render = () => {
    if (account.player) fullRender();
    updateForm();
  };

  function openPerformance(hero) {
    closeInfoPopover(null);
    if (hero) {
      selectedRole = hero.role;
      selectedHero = hero.key;
      renderRoster();
      for (const tab of document.querySelectorAll("[data-role]")) tab.setAttribute("aria-pressed",String(tab.dataset.role === selectedRole));
    }
    ui("performance").open = true;
    const target = ui(hero ? "heroDetail" : "heroes");
    if (hero) target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start"});
  }

  async function copyLink() {
    const link = links.build(preferences.value,manual);
    try {
      await navigator.clipboard.writeText(link);
      ui("linkFeedback").textContent = "Copied. Bookmark this link to reopen your picks.";
    } catch {
      ui("linkFeedback").textContent = "Select and copy your personal link.";
      ui("copyFallback").hidden = false;
      ui("manualLink").value = link;
      ui("manualLink").select();
    }
  }

  // Attach the page controls once the shared account and scene scripts
  // have bound the standard buttons. Keep their ranking and stats handlers.
  document.addEventListener("DOMContentLoaded", () => {
    showForm();
    updateForm();
    if (!account.player) syncControls();
    ui("healthAction").onclick = () => account.player ? refresh({checkSite:true}) : showProfiles();
    ui("connectionPanel").addEventListener("toggle", () => {
      if (ui("connectionPanel").open) renderCoachHealth();
    });
    if (incoming?.player || update?.account?.player) globalThis.overwatchNav?.choose();
    if (incoming?.invalid) notice("This profile link is incomplete. Enter your full BattleTag.",true);
    ui("accountForm").onsubmit = event => {
      event.preventDefault();
      submitProfile(ui("battletag"), ui("platform"), ui("region"));
    };
    ui("quickProfile").onsubmit = event => {
      event.preventDefault();
      submitProfile(ui("quickTag"), ui("quickPlatform"), ui("quickRegion"));
    };
    ui("quickTag").oninput = () => ui("quickTag").setCustomValidity("");
    ui("playerMenu").onclick = () => current() ? toggleMenu(ui("profilePanel").hidden) : showProfiles();
    ui("accountToggle").onclick = showProfiles;
    ui("cancelChange").onclick = () => profiles.close();
    profiles.onclose = () => {
      ui("playerMenu").setAttribute("aria-expanded", "false");
      ui("playerMenu").focus({preventScroll:true});
    };
    ui("copyProfile").onclick = copyLink;
    document.addEventListener("click", event => {
      for (const settings of document.querySelectorAll(".goal-settings[open]")) {
        if (!settings.contains(event.target)) settings.open = false;
      }
      if (!ui("profilePanel").hidden && !ui("accountMenu").contains(event.target)) toggleMenu(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      for (const settings of document.querySelectorAll(".goal-settings[open]")) {
        settings.open = false;
        settings.querySelector("summary").focus();
      }
      if (!ui("profilePanel").hidden) {
        toggleMenu(false);
        ui("playerMenu").focus();
      }
    });
    for (const button of buttons) button.addEventListener("click", () => {
      manual = button.dataset.pickRole;
      showRole();
    });
    ui("openStats").onclick = () => openPerformance();
    for (const tab of document.querySelectorAll("[data-role]")) tab.onclick = () => {
      if (board.dataset.visibleRole !== "all") manual = tab.dataset.role;
      selectedRole = tab.dataset.role;
      render();
    };
    const settings = ui("settings");
    ui("appearance").onclick = ui("preferences").onclick = () => {
      toggleMenu(false);
      settings.showModal();
    };
    ui("done").onclick = () => settings.close();
    for (const dialog of [settings,profiles]) dialog.onclick = event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    };
    preferences.onchange = () => {
      manual = null;
      showRole();
    };
    ui("wallpaperOriginal").onclick = () => setWallpaper("original");
    ui("wallpaperStreet").onclick = () => setWallpaper("street");
    ui("christmasToggle").onclick = () => setStreetSeason(christmas ? "base" : "christmas");
    const openScene = ui("openStreet").onclick;
    ui("openStreet").onclick = () => {
      settings.close();
      openScene();
    };
    ui("streetView").addEventListener("close",()=>ui("appearance").focus({preventScroll:true}));
    ui("profileProvider").onchange = () => {
      if (busy) return;
      profileProvider = ui("profileProvider").value;
      if (account.player) refresh();
    };
  });
})();

;
// Hero Coach application section: 07-account-controls.js
function setAccount(next) {
  byId("dismissalFeedback").hidden=true;
  switchCoachProfile(next);
  byId("battletag").value = displayTag().split("#")[0]; byId("tagNumber").value = displayTag().split("#")[1];
  byId("platform").value = account.platform;
  byId("region").value = account.region;
}
const siteUpdateParam = "hero-coach-update";
function siteAssets(page) {
  const elements = page.querySelectorAll('script[src^="assets/js/"], link[rel="stylesheet"][href^="assets/css/"]');
  return Array.from(elements, element => element.getAttribute("src") || element.getAttribute("href")).join("\n");
}
async function reloadUpdatedSite(signal) {
  if (!["http:", "https:"].includes(location.protocol)) return false;
  const url = new URL(location.href);
  url.searchParams.set(siteUpdateParam, String(Date.now()));
  try {
    const response = await fetch(url, {cache:"no-store", mode:"same-origin", signal:AbortSignal.any([signal,AbortSignal.timeout(2500)])});
    if (!response.ok) return false;
    const page = new DOMParser().parseFromString(await response.text(), "text/html");
    const assets = siteAssets(page);
    if (signal.aborted || !page.getElementById("accountForm") || !assets || assets === siteAssets(document)) return false;
    const context = {account, profileProvider, personal, selectedRole, wallpaper, streetSeason,
      view:byId("recommendations")?.dataset.visibleRole, preferred:byId("defaultRole")?.value};
    history.replaceState({...history.state, heroCoachUpdate:context}, "", url);
    notice("Site update found. Reloading…");
    location.reload();
    return true;
  } catch {
    return false;
  }
}
function restoreAfterSiteUpdate() {
  const context = history.state?.heroCoachUpdate;
  if (!context) return;
  const url = new URL(location.href);
  url.searchParams.delete(siteUpdateParam);
  const {heroCoachUpdate, ...state} = history.state;
  history.replaceState(state, "", url);
  const next = context.account;
  if (next.player !== account.player || next.platform !== account.platform || next.region !== account.region) setAccount(next);
  ({profileProvider, personal, selectedRole, wallpaper, streetSeason} = context);
}
byId("refresh").onclick = () => refresh({checkSite:true});
byId('profileProvider').onchange=()=>{if(busy){byId('profileProvider').value=profileProvider;return;}profileProvider=byId('profileProvider').value;persist();refresh();};
byId("resetSuggestions").onclick = resetSuggestions;
byId("undoDismissal").onclick=undoIgnored;
byId("accountForm").onsubmit = async event => {
  event.preventDefault();
  const name=byId("battletag").value.trim();
  const tag = name.includes("#") ? name : name+"#"+byId("tagNumber").value.trim();
  if (!/^.{2,32}#[0-9]{3,12}$/.test(tag)) { notice("Enter a complete BattleTag, for example Name#1234.",true); return; }
  const nextAccount = {player:tag.replace(/#(\d+)$/,"-$1"),platform:byId("platform").value,region:byId("region").value};
  globalThis.overwatchNav?.choose();
  await refresh({checkSite:true,nextAccount});
};
byId("accountToggle").onclick = () => {
  const panel = byId("accountSettings");
  panel.hidden = !panel.hidden;
  byId("accountToggle").setAttribute("aria-expanded", String(!panel.hidden));
};
for (const [index, player] of presetPlayers.entries()) {
  byId("preset"+index).onclick = () => {
    globalThis.overwatchNav?.choose();
    return refresh({nextAccount:{player,platform:"pc",region:"europe"}});
  };
}
byId("personalToggle").onclick = async () => {
  // Local preference stays usable while network requests are in flight.

  personal = !personal;
  persist();
  render();
};

for (const button of document.querySelectorAll("[data-role]")) button.onclick = () => { selectedRole = button.dataset.role; render(); };
byId("save").onclick = () => {
  const blob = new Blob([JSON.stringify({version:4,heroKits,ignoredHeroes:[...ignoredHeroes],playerPreferences,goalRanks,rankOverrides,player:account.player,platform:account.platform,region:account.region,modes:data,metaCache,profile,career},null,2)],{type:"application/json"});
  const url = URL.createObjectURL(blob);
  const link = node("a");
  link.href = url;
  link.download = account.player + "-OW2.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
byId("file").onchange = async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file || busy) return;
  const token = generation;
  input.value = "";
  busy = true;
  byId("refresh").disabled = input.disabled = true;
  try {
    renderAdvice();
    const json = JSON.parse(await file.text());
    if (token !== generation) return;
    if(json?.name && (json.quickPlayStats||json.competitiveStats)){
      const bundle=adaptEU(json);data={};career={};errors={};for(const [mode,stats] of Object.entries(bundle.modes)){data[mode]={stats,at:null,source:"OWAPI.EU · local JSON"};career[mode]={stats:bundle.career[mode],at:null,source:"OWAPI.EU · local JSON"};delete errors[mode];delete careerErrors[mode];}
      profile={...bundle.profile,_fetchedAt:null};profileError=false;providerDiagnostics=[];persist();queueReferences();render();notice("OWAPI.EU file loaded. The name was checked; the BattleTag suffix, platform and original measurement date are not included in this file.");return;
    }
    const raw = valid(json);
    const imported = raw ? {[byId("importMode").value]:{stats:json}} : json?.player === account.player && json?.platform === account.platform ? json.modes : null;
    const entries = Object.keys(modes).filter(mode => valid(imported?.[mode]?.stats));
    const compatible = json?.player === account.player && json?.platform === account.platform;
    const metaEntries = compatible ? Object.entries(json.metaCache || {}).filter(([,entry]) => validMeta(entry?.rows) && Number.isFinite(entry.at) && entry.at <= Date.now()) : [];
    if (!entries.length && !metaEntries.length) throw new Error("Choose a snapshot of this account or standalone OverFast profile stats.");
    for (const mode of entries) {
      const entry = imported[mode];
      data[mode] = {stats:entry.stats,at:Number.isFinite(entry.at) && entry.at <= Date.now() ? entry.at : null,source:raw ? "Standalone JSON · account cannot be verified" : "Local file"};
      delete errors[mode];
    }
    if (compatible) for (const mode of Object.keys(modes)) if (validCareer(json.career?.[mode]?.stats)) career[mode] = json.career[mode];
    for (const [key,entry] of metaEntries) if (!metaCache[key] || entry.at > metaCache[key].at) metaCache[key] = entry;

    if (compatible && json.profile?.username) profile = json.profile;
    if(compatible && json.version===4){restoreKits(json.heroKits);restoreIgnored(json.ignoredHeroes);if(json.playerPreferences)applyPreferences(json.playerPreferences);for(const role of ['support','damage','tank']){if(json.goalRanks?.[role]==='auto'||ranks[json.goalRanks?.[role]])goalRanks[role]=json.goalRanks[role];if(json.rankOverrides?.[role]==='auto'||ranks[json.rankOverrides?.[role]])rankOverrides[role]=json.rankOverrides[role];}}
    persist();
    queueReferences();
    render();
    notice(raw ? "Standalone JSON loaded. Check which account this file belongs to." : "Snapshot loaded.");
  } catch (error) {
    if (token === generation) notice(error instanceof SyntaxError ? "This file contains invalid JSON." : error.message,true);
  } finally {
    if (token === generation) {
      busy = false;
      byId("refresh").disabled = input.disabled = false;
      renderAdvice();
    }
  }
};

;
// One street and camera. Each season supplies scenery, atmosphere and surface
// tokens via its data-season selector. Player and recommendation state is separate.
const streetSeasons = {
  base: {caption:'King’s Row · Evening', holidayLights:false},
  christmas: {caption:'King’s Row · Winter Wonderland', holidayLights:true}
};
const wallpapers={
  original:{base:'Hero selection',christmas:'Winter Wonderland'},
  street:{base:'King’s Row · Evening',christmas:'King’s Row · Winter Wonderland'}
};
const landmarks={
  original:{
    base:{name:'Tower searchlights',hint:'Touch the tall spire to sweep the bay with light.'},
    christmas:{name:'Northern lights',hint:'Touch the aurora to light up the sky and the ice.'}
  },
  street:{
    base:{name:'Nightfall in King’s Row',hint:'Touch the clock tower to turn dusk into night. The inn door opens, too.'},
    christmas:{name:'Christmas tree lights',hint:'Light the tree, touch the clock for nightfall, or open the inn door.'}
  }
};
let wallpaper='original';
let streetSeason='christmas';
try {
  const savedStyle=localStorage.getItem('hero-coach-wallpaper');
  if(Object.hasOwn(wallpapers,savedStyle))wallpaper=savedStyle;
  const saved=localStorage.getItem('hero-coach-street-season');
  if(Object.hasOwn(streetSeasons,saved))streetSeason=saved;
} catch {}
let christmas=streetSeason==='christmas';

function setStreetSeason(id,remember=false){
  if(!Object.hasOwn(streetSeasons,id))return;
  streetSeason=id;
  const season=streetSeasons[id];
  christmas=id==='christmas';
  document.body.dataset.season=id;
  document.body.classList.toggle('christmas',season.holidayLights);
  setWallpaper(wallpaper);
  const toggle=byId('christmasToggle');
  toggle.setAttribute('aria-checked',String(christmas));
  if(remember){try{localStorage.setItem('hero-coach-street-season',id);}catch{}}
}
function applyChristmas(){setStreetSeason(christmas?'christmas':'base');}
byId('christmasToggle').onclick=()=>setStreetSeason(christmas?'base':'christmas',true);
function setInnDoor(open){
  const door=byId('innDoor');
  door.setAttribute('aria-pressed',String(open));
  door.title=open?'Close the inn door':'Open the inn door';
}
byId('innDoor').onclick=()=>setInnDoor(byId('innDoor').getAttribute('aria-pressed')!=='true');
function setLandmark(active){
  document.body.dataset.landmark=active?'lit':'idle';
  for(const id of ['sceneLandmark','landmarkShortcut']){
    byId(id).setAttribute('aria-pressed',String(active));
  }
}
function setNightfall(active){
  document.body.dataset.nightfall=active?'night':'dusk';
  byId('winterClock').setAttribute('aria-pressed',String(active));
  if(wallpaper==='street' && streetSeason==='base')setLandmark(active);
}
function toggleNightfall(){setNightfall(document.body.dataset.nightfall!=='night');}
function toggleLandmark(){
  if(wallpaper==='street' && streetSeason==='base')toggleNightfall();
  else setLandmark(document.body.dataset.landmark!=='lit');
}
byId('winterClock').onclick=toggleNightfall;
byId('sceneLandmark').onclick=toggleLandmark;
byId('landmarkShortcut').onclick=toggleLandmark;
const wallpaperDialog=byId('streetView');
byId('openStreet').onclick=()=>{
  wallpaperDialog.prepend(byId('streetWorld'));
  byId('innDoor').tabIndex=wallpaper==='street'?0:-1;
  byId('sceneLandmark').tabIndex=0;
  byId('winterClock').tabIndex=byId('winterClock').hidden?-1:0;
  wallpaperDialog.showModal();
};
byId('closeStreet').onclick=()=>wallpaperDialog.close();
wallpaperDialog.onclose=()=>{
  document.body.prepend(byId('streetWorld'));
  byId('innDoor').tabIndex=-1;
  byId('sceneLandmark').tabIndex=-1;
  byId('winterClock').tabIndex=-1;
};


function setWallpaper(id,remember=false){
  if(!Object.hasOwn(wallpapers,id))return;
  setInnDoor(false);
  setLandmark(false);
  wallpaper=id;
  document.body.dataset.wallpaper=id;
  setNightfall(false);
  byId('winterClock').hidden=id!=='street' || streetSeason!=='christmas';
  const caption=wallpapers[id][streetSeason]||streetSeasons[streetSeason].caption;
  byId('streetCaption').textContent=caption;
  const landmark=landmarks[id][streetSeason];
  byId('sceneLandmark').setAttribute('aria-label',landmark.name);
  byId('sceneLandmark').title=landmark.name;
  byId('streetHint').textContent=landmark.hint;
  byId('landmarkShortcut').textContent=landmark.name;
  byId('wallpaperOriginal').setAttribute('aria-pressed',String(id==='original'));
  byId('wallpaperStreet').setAttribute('aria-pressed',String(id==='street'));
  if(remember){try{localStorage.setItem('hero-coach-wallpaper',id);}catch{}}
}
byId('wallpaperOriginal').onclick=()=>setWallpaper('original',true);
byId('wallpaperStreet').onclick=()=>setWallpaper('street',true);

;
// One movable explanation window. Re-rendering cards cannot move or hide this portal.
let activeExplanation=null;
function windowPosition(x,y,w,h,vw,vh){return {left:Math.max(12,Math.min(x,vw-w-12)),top:Math.max(12,Math.min(y,vh-h-12))};}
function placeExplanation(x,y){if(!activeExplanation)return;const body=activeExplanation.body;body.style.width=Math.min(activeExplanation.info.classList.contains('hero-stats-entry')?600:540,document.documentElement.clientWidth-24)+'px';const rect=body.getBoundingClientRect(),p=windowPosition(x,y,rect.width,rect.height,document.documentElement.clientWidth,window.innerHeight);body.style.left=p.left+'px';body.style.top=p.top+'px';}
function closeInfoPopover(info,returnFocus=false){
 if(activeExplanation&&(!info||activeExplanation.info===info)){const current=activeExplanation;activeExplanation=null;current.body.classList.remove('floating-explanation');current.body.style.left='';current.body.style.top='';current.info.append(current.body);current.info.open=false;if(returnFocus)(current.trigger.isConnected?current.trigger:document.getElementById(current.trigger.id))?.focus({preventScroll:true});return;}
 if(info){info.open=false;if(returnFocus)info.querySelector('summary')?.focus();}
}
function openExplanation(info,event){
 closeInfoPopover(null);const trigger=info.querySelector('summary'),body=info.querySelector('.info-content');if(!body)return;
 const title=trigger.getAttribute('aria-label')||trigger.textContent.replace(/^ⓘ /,'');
 if(!body.querySelector('.window-handle')){
  const content=node('div','','window-content');while(body.firstChild)content.append(body.firstChild);
  const handle=node('div','','window-handle');handle.tabIndex=0;handle.setAttribute('aria-label','Move explanation with arrow keys');
  handle.append(node('strong',title),node('span','Drag to move'));
  const close=node('button','×','popover-close');close.type='button';close.setAttribute('aria-label','Close explanation');handle.append(close);body.append(handle,content);
 }
 activeExplanation={info,trigger,body,drag:null};info.open=true;body.classList.add('floating-explanation');body.setAttribute('role','dialog');body.setAttribute('aria-label',title);document.body.append(body);
 const r=trigger.getBoundingClientRect();placeExplanation(event?.detail?event.clientX+16:r.left,event?.detail?event.clientY+16:r.bottom+8);
 if(!event?.detail)body.querySelector('.popover-close')?.focus({preventScroll:true});
}
document.addEventListener('click',event=>{
 const target=event.target,close=target.closest?.('.popover-close');
 if(close){event.preventDefault();closeInfoPopover(null,true);return;}
 if(activeExplanation?.body.contains(target))return;
 const summary=target.closest?.('.info-popover>summary');
 if(summary){event.preventDefault();const info=summary.parentElement;if(activeExplanation?.info===info)closeInfoPopover(info,true);else openExplanation(info,event);return;}
 const pick=target.closest?.('#recommendations .pick');
 if(pick&&!target.closest('button,a,input,select,details')&&!window.getSelection()?.toString()){
   const info=pick.querySelector('.hero-stats-entry');
   if(info){if(activeExplanation?.info===info)closeInfoPopover(info,true);else openExplanation(info,event);return;}
 }
 closeInfoPopover(null);
});
document.addEventListener('pointerdown',event=>{
 const handle=event.target.closest?.('.window-handle');if(!handle||event.target.closest('button')||!activeExplanation||event.button!==0)return;
 event.preventDefault();const r=activeExplanation.body.getBoundingClientRect();activeExplanation.drag={x:event.clientX,y:event.clientY,left:r.left,top:r.top};handle.setPointerCapture(event.pointerId);
});
document.addEventListener('pointermove',event=>{const d=activeExplanation?.drag;if(d)placeExplanation(d.left+event.clientX-d.x,d.top+event.clientY-d.y);});
document.addEventListener('pointerup',()=>{if(activeExplanation)activeExplanation.drag=null;});
document.addEventListener('pointercancel',()=>{if(activeExplanation)activeExplanation.drag=null;});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&activeExplanation){event.preventDefault();closeInfoPopover(null,true);return;}
 if(event.target.matches?.('.window-handle')&&activeExplanation&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();const r=activeExplanation.body.getBoundingClientRect();placeExplanation(r.left+({ArrowLeft:-20,ArrowRight:20}[event.key]||0),r.top+({ArrowUp:-20,ArrowDown:20}[event.key]||0));}
});
if(typeof window!=='undefined')window.addEventListener('resize',()=>{if(activeExplanation){const r=activeExplanation.body.getBoundingClientRect();placeExplanation(r.left,r.top);}});

for (const button of document.querySelectorAll("[data-pick-role]")) {
  button.addEventListener("click", () => {
    byId("recommendations").dataset.visibleRole = button.dataset.pickRole;
    for (const choice of document.querySelectorAll("[data-pick-role]")) {
      choice.setAttribute("aria-pressed", String(choice === button));
    }
  });
}
for(const link of document.querySelectorAll('header a[href="#connectionPanel"]'))link.addEventListener('click', () => {
  byId('connectionPanel').open = true;
});

try{
 restore();
 restoreAfterSiteUpdate();
 if (globalThis.overwatchNav?.connect()) {
   document.querySelector('[data-pick-role="'+selectedRole+'"]')?.click();
 }
 setStreetSeason(streetSeason);
 // Keep the last selected friend account when reopening this browser.
 byId("battletag").value = displayTag().split("#")[0]; byId("tagNumber").value = displayTag().split("#")[1];
 byId("platform").value = account.platform;
 byId("region").value = account.region;
 render();
}catch(error){notice("Dashboard setup failed: "+errorText(error),true);}
// Keep refresh outside the render guard: a rendering problem must not leave the
// page forever on its initial “connecting” message or prevent data recovery.
void refresh();

