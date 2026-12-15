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
function competitiveWinRateEvidence(stats){
 const rate=winrate(stats);
 if(rate===null)return null;
 // Discount brief hero swaps. Ramp in after 20 effective games and reach
 // full sample weight at 60, separately from the mixed-mode career record.
 const seconds=Number.isFinite(stats.time_played)?Math.max(0,stats.time_played):0;
 const sample=Math.min(stats.games_played,Math.floor(seconds/480));
 const weight=Math.max(0,Math.min(1,(sample-20)/40));
 if(!weight)return {rate,games:stats.games_played,sample,points:0};
 const p=Math.max(0,Math.min(1,rate/100));
 // Use only the part of a Wilson interval beyond an even record.
 const z=1.28,z2=z*z;
 const center=(sample*p+z2/2)/(sample+z2);
 const radius=z*Math.sqrt(sample*p*(1-p)+z2/4)/(sample+z2);
 const edge=Math.max(0,Math.abs(center-.5)-radius);
 const points=Math.sign(p-.5)*Math.min(.25,6*edge)*weight;
 return {rate,games:stats.games_played,sample,points};
}
function roleHistory(role){
  const rows=catalog.filter(hero=>hero.role===role).map(hero=>({hero,seconds:Math.max(0,combinedHero(hero.key)?.time_played||0)})).filter(item=>item.seconds>0).sort((a,b)=>b.seconds-a.seconds);
  return {rows,total:rows.reduce((sum,item)=>sum+item.seconds,0),favorite:rows[0]||null};
}
function hoursSignal(hero){
  const history=roleHistory(hero.role),seconds=Math.max(0,combinedHero(hero.key)?.time_played||0),max=history.favorite?.seconds||0;
  return {seconds,history,familiarity:max?Math.log1p(seconds/3600)/Math.log1p(max/3600):0,novelty:max?1-seconds/max:1};
}
function scoreParts(item){
 const metaDetail=metaScoreDetail(item),meta=metaDetail.score,stats=item.stats,n=played(stats)?stats.games_played:0,own=n?winrate(stats):null;
 const evidenceN=Math.min(n,Math.max(0,(stats?.time_played||0)/600),400),hours=hoursSignal(item.hero);
 const assessment=performanceAssessment(item.hero);
 const populationEffect=meta===null?0:Math.max(-1,Math.min(1,(meta-50)*.3));
 const base=50+populationEffect;
 const rows=evidence(item.hero.key),time=rows.reduce((s,r)=>s+(r.stats.time_played||0),0);
 const competitive=competitiveWinRateEvidence(rows.find(row=>row.mode==='competitive')?.stats);
 let results=0;
 for(const row of rows){
  const units=Math.min(row.stats.games_played,(row.stats.time_played||0)/600,400);
  const share=time?(row.stats.time_played||0)/time:0;
  const signal=Math.max(-1,Math.min(1,(winrate(row.stats)-50)/15));
  results+=share*(row.mode==='competitive'?1.5:.5)*signal*(signal>0?units/(units+50):.35);
 }
 const supported=adviceEvidence(item.hero).level==='supported';
 const aim=personal?kitAssessment(item.hero.key).aim:0;
 const peerAdjustment=supported?(assessment.rankingScore??0):0,trend=recentMetricTrend(item.hero);
 const uncertainty=.6/Math.sqrt(1+evidenceN/15)+.8*(1-assessment.confidence),recentAdjustment=trend.score/3;
 return {base,meta,metaConfidence:metaDetail.confidence,results,competitive,aim,familiarity:0,hours,personalShare:0,recent:recentSignal(item.hero.key),recentAdjustment,trend,assessment,peerAdjustment,uncertainty,total:base+results+peerAdjustment+recentAdjustment-uncertainty,n,own,evidenceN};
}
function mainScore(item){return scoreParts(item)?.total ?? -Infinity;}
function learningScore(item){
  const parts=scoreParts(item);if(!parts)return -Infinity;
  return parts.base+parts.results+.75*parts.aim+parts.hours.novelty*model.learningPoints;
}
function tankTiebreak(assessment){
 if(!['same-rank','target-rank'].includes(assessment.scope))return null;
 const core=assessment.rows.filter(row=>row.n>=10&&Number.isFinite(row.points));
 const damage=core.find(row=>row.key==='damage'),deaths=core.find(row=>row.key==='deaths');
 if(!damage||!deaths)return null;
 const clearGap=row=>row.effect<=-.5&&meaningfulMetric(row);
 const survivalGap=Number(clearGap(deaths));
 // Use confidence-adjusted points. The death bonus already depends on
 // contribution. Mitigation and matched protection share a bounded budget.
 const protection=core.filter(row=>row.key==='mitigation'||row.protection);
 const impact=damage.points+deaths.points+protection.reduce((sum,row)=>sum+row.points,0);
 return {gaps:Number(clearGap(damage))+survivalGap,survivalGap,impactBand:Math.round(2*impact)};
}
function compareTankTiebreak(a,b){
 if(!a||!b)return Number(Boolean(b))-Number(Boolean(a));
 return a.gaps-b.gaps||a.survivalGap-b.survivalGap||b.impactBand-a.impactBand;
}
function lessAimRanking(parts,group,peerOrder,evidenceBand,role){
 if(!personal||group<2)return null;
 const {assessment,aim}=parts;
 const comparable=['same-rank','target-rank'].includes(assessment.scope);
 const effect=comparable&&assessment.confidence>=.25?assessment.effect:0;
 // A large role-defining shortfall or weak results across the kit cannot be
 // offset by easier mechanics. Thin or mixed-rank gaps cannot trigger this.
 const shortfall=comparable&&(effect<=-.4||assessment.rows.some(row=>
  row.n>=10&&row.weight>=.18&&row.effect<=-.6&&meaningfulMetric(row)&&Math.abs(row.difference)>=.25*row.baseline));
 // Weaker stats shrink the boost. Strong observed results on a precise
 // hero reduce the penalty because the player already makes the kit work.
 const synergy=aim>0?(shortfall?0:Math.min(1,Math.max(0,1+2.5*effect))):Math.max(0,1-2.5*Math.max(0,effect));
 // Support uses weighted peer points instead of the wider breadth bands.
 // Match the bonus to the scale so aim preference cannot bury a large lead.
 const credit=aim*synergy*(group===3&&role!=='support'?2:1);
 return {shortfall,credit,order:(group===3?peerOrder:3*evidenceBand)+credit};
}
function compareLessAim(a,b){
 if(!a||!b)return 0;
 return b.order-a.order;
}
function smallerSampleEdge(candidate,established){
 const own=candidate.parts.assessment,other=established.parts.assessment;
 if(other.state!=='below'||(personal&&candidate.parts.aim<Math.max(2,established.parts.aim)))return null;
 // Apply the same core shortfall check as the main-pick safeguard before
 // moving a small sample forward. It can still appear in its usual place.
 if(own.severeCore>=2&&own.effect<-.35)return null;
 // Match the same role stats on both sides. Each gap is relative to that
 // hero's own benchmark, so a tank with a higher raw damage ceiling has no edge.
 const relativeGap=(row,assessment)=>{
  const gap=Math.max(-1,Math.min(1,row.difference/row.baseline));
  if(row.key!=='deaths')return gap;
  return gap<0&&!assessment.survivalCredit?0:-gap;
 };
 const required=new Set([candidate.hero.role==='support'?'healing':'damage','deaths']);
 let gain=0,weight=0,best=null;
 for(const row of own.rows){
  if(row.n<10||row.baseline<=0||row.key.startsWith('utility:'))continue;
  const peer=other.rows.find(r=>r.key===row.key&&r.n>=10&&r.baseline>0);
  if(!peer)continue;
  const difference=relativeGap(row,own)-relativeGap(peer,other);
  const sharedWeight=Math.min(row.weight,peer.weight);
  required.delete(row.key);
  gain+=difference*sharedWeight;
  weight+=sharedWeight;
  if((!best||difference*sharedWeight>best.gain)&&difference>=.05)best={key:row.key,difference,gain:difference*sharedWeight};
 }
 // The smaller sample has to earn its placement with a clear improvement
 // as well as a positive overall margin. Identical results favor confidence.
 const margin=.01+.03*Math.max(0,other.confidence-own.confidence);
 return best&&!required.size&&gain>weight*margin?{hero:established.hero.name,key:best.key,difference:best.difference}:null;
}
function compareSmallerSamples(ranked){
 const supported=ranked.filter(item=>item.group===3);
 if(!supported.length)return ranked;
 const promoted=new Map(),rest=[];
 for(const item of ranked.slice(supported.length)){
  if(!item.usableComparison||item.group!==2){rest.push(item);continue;}
  // Keep the established order stable. A smaller sample has to clear every
  // established pick it passes rather than skipping a better measured pick.
  let position=supported.length,edge=null;
  while(position>0){
   const next=smallerSampleEdge(item,supported[position-1]);
   if(!next)break;
   edge=next;
   position--;
  }
  if(!edge){rest.push(item);continue;}
  if(!promoted.has(position))promoted.set(position,[]);
  promoted.get(position).push({...item,smallerSample:edge});
 }
 return supported.flatMap((item,index)=>[...(promoted.get(index)||[]),item]).concat(rest);
}
function supportPeerOrder(assessment){
 const metrics=assessment.rankingScore??0;
 // Breadth rewards distinct strengths, capped so a small change in a
 // stat's verdict cannot outweigh a substantial difference in peer impact.
 const breadth=Math.max(-1,Math.min(1,.5*(assessment.areaBalance??0)));
 return {metrics,breadth,total:metrics+breadth};
}
function competitiveRankingPoints(parts,role,group){
 if(group!==3)return 0;
 const points=parts.competitive?.points??0;
 if(points<=0)return points;
 const {assessment}=parts,primary=role==='support'?'healing':'damage';
 const severeGap=assessment.rows?.some(row=>(row.key==='deaths'||row.key===primary)
  &&row.n>=10&&row.effect<=-.75&&meaningfulMetric(row));
 return assessment.state==='below'||severeGap?0:points;
}
function roleRanking(role){
 const pool=candidates(role).filter(item=>!ignoredHeroes.has(item.hero.key)).map(item=>{
  const {level,early,usableComparison}=adviceEvidence(item.hero),parts=level==='unassessed'?null:scoreParts(item);
  const balance=level==='supported'?(parts.assessment.areaBalance||0):0;
  const group=early||level==='unassessed'?0:!item.fit.eligible?1:level==='limited'?2:3;
  // Compare provisional heroes by evidence in coarse bands. A small peer
  // sample may hide a weakness, so zero measured points is not a clean record.
  const evidenceBand=level==='supported'?4:level==='limited'?Math.min(3,Math.floor(10*(parts.assessment.confidence??0))):0;
  const experience=early?1:played(item.stats)?2:0;
  // Keep the neutral band exclusive to a balanced result. A small net
  // shortfall must still rank below a genuinely neutral comparison.
  const band=Math.abs(balance)<1e-8?0:Math.sign(balance)*Math.max(1,Math.round(4*Math.abs(balance)));
  const competitivePoints=competitiveRankingPoints(parts,role,group);
  const peerOrder=role==='support'&&level==='supported'?supportPeerOrder(parts.assessment).total+competitivePoints:band;
  // DPS and Tank still need to reach the same peer band and Tank core
  // tiebreak tier before the bounded Competitive adjustment can decide.
  const closeIndex=(parts?.total??0)+(role==='support'?0:competitivePoints);
  const aimFit=lessAimRanking(parts,group,peerOrder,evidenceBand,role);
  const tankCore=role==='tank'&&group>=2?tankTiebreak(parts.assessment):null;
  return {...item,level,early,usableComparison,group,experience,evidenceBand,band,peerOrder,closeIndex,competitivePoints,parts,tankCore,aimFit};
 });
 const ranked=pool.sort((a,b)=>
  b.group-a.group
  ||(a.group>0&&(compareLessAim(a.aimFit,b.aimFit)||b.evidenceBand-a.evidenceBand||b.peerOrder-a.peerOrder||compareTankTiebreak(a.tankCore,b.tankCore)||b.closeIndex-a.closeIndex))
  ||(a.group===0&&b.experience-a.experience)
  ||a.hero.name.localeCompare(b.hero.name));
 return compareSmallerSamples(ranked);
}
function eligiblePicks(role){
 return roleRanking(role).filter(item=>item.fit.eligible&&played(item.stats));
}
function closePickGap(role,lead,other){
 if(lead?.level!=='supported'||other?.level!=='supported'||(role!=='support'&&other.band!==lead.band)
   ||compareLessAim(lead.aimFit,other.aimFit)||compareTankTiebreak(lead.tankCore,other.tankCore))return null;
 const gap=role==='support'?lead.peerOrder-other.peerOrder:lead.closeIndex-other.closeIndex;
 return gap<=.5?gap:null;
}
function recommendations(role){
 const ranked=eligiblePicks(role);
 const picks=ranked.slice(0,3), third=picks[2], runnerUp=ranked[3];
 const gap=closePickGap(role,third,runnerUp);
 if(gap!==null)picks[2]={...picks[2],closeAlternative:{name:runnerUp.hero.name,gap}};
 return picks.map((item,index)=>{
  const {level}=item;
  return {...item,provisional:level!=='supported',label:(index+1)+'. '+(level==='unassessed'?'Unassessed option':level==='limited'?'Provisional option':index===0?'Main candidate':'Alternative main')};
 });
}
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
function recentSignal(hero){
  const history=progressHistory[accountKey()]||[],last=history.at(-1);if(!last||Date.now()-last.at>14*86400000)return {n:0,w:0};
  let n=0,w=0;for(const [mode,latest] of Object.entries(last.modes)){const end=latest.heroes[hero];if(!end)continue;
    let baseline=end;
    for(let i=history.length-2;i>=0;i--){const entry=history[i];if(entry.at<Date.now()-14*86400000)break;const segment=entry.modes[mode],start=segment?.heroes[hero];
      if(!start||segment.source!==latest.source||(segment.season??null)!==(latest.season??null)||start.n>baseline.n||start.w>baseline.w||start.t>baseline.t||baseline.w-start.w>baseline.n-start.n)break;baseline=start;}
    const dn=end.n-baseline.n,dw=end.w-baseline.w;if(dn>0&&dw>=0&&dw<=dn){n+=dn;w+=dw;}}
  return {n,w};
}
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
function renderAimHeroList() {
  const list=byId('aimHeroTiers');
  if(!list?.parentElement?.open)return;
  const rows=[];
  for(const [role,label] of [['support','Support'],['damage','DPS'],['tank','Tank']]){
    const heroes=catalog.filter(hero=>hero.role===role).map(hero=>({name:hero.name,aim:kitAssessment(hero.key).aim}))
      .sort((a,b)=>b.aim-a.aim||a.name.localeCompare(b.name));
    const row=node('div');
    row.append(node('strong',label));
    for(const [label,min,max] of [['Most forgiving',5,6],['Forgiving',3,4],['Some leeway',2,2]]){
      const names=heroes.filter(hero=>hero.aim>=min&&hero.aim<=max).map(hero=>hero.name);
      if(names.length)row.append(node('p',label+' · '+names.join(', ')));
    }
    rows.push(row);
  }
  list.replaceChildren(...rows);
}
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
function rankControls(role) {
  const block = node("div","","rank-flow");
  const current = node("div");
  current.className="current-rank";current.append(node("small","ROLE RANK"),node("strong",roleRankLabel(role)));
  const currentRank = profile?.competitive?.[account.platform]?.[role];
  if (currentRank?.rank_icon?.startsWith("https://")) {
    const icon = portrait({portrait:currentRank.rank_icon});
    icon.className = "rank-icon";
    current.prepend(icon);
  }
  const target = node("label");
  target.append(node("small","TARGET"));
  const select = node("select");
  select.setAttribute("aria-label","Target rank " + role);
  for (const [key,label] of Object.entries({auto:goalRanks[role]==="auto"?"Auto · "+ranks[goalFor(role)]:"Automatic",...ranks})) if (key !== "all") {
    const option = node("option",label);
    option.value = key;
    select.append(option);
  }
  select.value = goalRanks[role];
  select.onchange = () => {goalRanks[role] = select.value;persist();render();loadAllMeta();queueReferences();};
  target.append(select);
  const settings=node("details","","goal-settings");
  const b=benchmarkRank(profile,account.platform,role);
  const division=b.division==='champion'?'Champion':ranks[b.division];
  const comparison=b.source==='role'?'Compared with '+division+' players on the same hero.':'Platinum baseline until this role has a Competitive rank.';
  const menu=node('div','','rank-menu');menu.append(target,node('small',comparison),node('small',metaDisclosure(role)));
  settings.append(node("summary","Rank & source"),menu);block.context=menu;
  block.append(current,settings);
  return block;
}
function pickReadiness(){
  const key=[account.player.toLowerCase(),account.platform].join('|'),batch=referenceBatch[key];
  const hasProfile=Object.keys(data).length>0;
  if(busy&&!hasProfile)return {hold:true,text:'Loading the profile for '+displayTag()+'…'};
  if(!hasProfile)return {hold:true,text:Object.keys(errors).length?'Picks unavailable · See Data and connection for the profile error.':'Load a public profile to see your hero picks.'};
  if(referencePending.has(key)||batch?.state==='loading'||batch?.partial)
    return {hold:true,text:'Profile loaded · Comparing your heroes with peers before ranking your picks…'};
  if(busy||['support','damage','tank'].some(role=>pendingMeta.has(metaKey(active,roleRank(role)))))
    return {hold:true,text:'Updating profile and rank stats before ranking your picks…'};
  if(Object.keys(modes).every(mode=>errors[mode]))return {text:'Saved profile · The refresh failed. Picks use the last available stats.'};
  if(batch?.state!=='ready')return {text:'Peer check unavailable · Picks use the data on hand. Refresh to retry.'};
  if(kitsLoading)return {text:personal?'Peer check complete · Less Aim picks may change as hero abilities update.':'Top three ready · Checking hero abilities for trial picks.'};
  return {text:''};
}
function pickSampleNotice(evidence,smallerSample=false,lead=false){
  if(smallerSample)return 'Smaller sample · '+fmt(evidence.games)+' games';
  if(evidence.early){
    const games=evidence.games;
    return 'Early sample'+(games>0?' · '+fmt(games)+(games===1?' game':' games'):'');
  }
  if(evidence.level==='limited')return lead?'Tentative main':'Limited data';
  return evidence.label==='Personal signal only'?'Career record only':'';
}
function trialExclusion({item,reason,metric}){
  if(reason==='ignored')return 'Hidden for this profile. Use Restore all suggestions to include this hero.';
  if(reason==='kit')return 'Ability data is missing. Refresh later to check for a playstyle match.';
  if(reason==='practice')return item.fit.risk?.kind==='combat'?'More deaths than eliminations in your recorded DPS games.':'Several important stats are below the same-hero benchmarks.';
  if(reason==='metric')return (metric.label||metricName(metric.key,item.hero))+' per 10 min: '+fmt(metric.value)+' for you, '+fmt(metric.baseline)+' for peers.';
  if(reason==='performance')return 'Your overall performance is below the same-hero benchmark.';
  const stats=item.stats,hero=item.hero;
  const early=earlySample(stats);
  if(early)return early.action;
  if(!stats?.games_played)return 'No recorded games. Quick Play or Competitive can establish a personal sample.';
  const a=performanceAssessment(hero),values=personalRates(hero);
  if(!Number.isFinite(values.deaths)||!Number.isFinite(values[hero.role==='support'?'healing':'damage']))
    return 'The profile is missing core hero stats. Refresh when the source updates.';
  if(a.state==='unavailable')return /personal stats|personal hero sample/.test(a.reason)?'Detailed personal stats are missing or out of date. Refresh the profile later.':'Too few compatible peer measurements. Check again after the public comparisons update.';
  if(a.areas?.length&&a.effect>0&&a.confidence<.25)return 'A strength is emerging. '+adviceEvidence(hero).action;
  return 'The available comparisons do not show a clear overall strength yet.';
}
function emptyTrialPanel(trial){
  const panel=node('div','','trial-empty'),excluded=trial.excluded;
  if(!excluded.length){panel.append(node('p','Every available hero in this role is already a main pick.'));return panel;}
  if(excluded.every(x=>x.reason==='ignored')){panel.append(node('p','You hid every remaining hero in this role. Use Restore all suggestions to see them again.'));return panel;}
  panel.append(node('p','No trial pick yet.'));
  const more=node('details'),list=node('ul');
  more.append(node('summary','Why heroes were passed over ('+excluded.length+')'));
  for(const entry of excluded){
    const line=node('li');line.append(node('strong',entry.item.hero.name+' · '),document.createTextNode(trialExclusion(entry)));list.append(line);
  }
  more.append(list);panel.append(more);
  return panel;
}
function fullRoleRanking(role,label){
 const disclosure=node('details','','full-role-ranking');
 disclosure.id='full-ranking-'+role;
 disclosure.open=byId(disclosure.id)?.open??false;
 disclosure.append(node('summary','Full '+label+' ranking'));
 const pool=roleRanking(role),ranked=pool.filter(item=>item.group>0);
 if(ranked.length){
  const list=node('ol');
  for(const item of ranked){
   const {hero,level,fit,parts}=item;
   const {areas,shortfalls}=parts.assessment;
   const status=!fit.eligible?'Practice first':level==='limited'?'Provisional':null;
   const balance=areas.length||shortfalls.length?[areas.length+' ahead',shortfalls.length+' behind'].join(' · ')
    :!parts.assessment.rows.some(row=>row.n>=10)?'Peer sample too small':'No clear difference in compared stats';
   const line=node('li');
   line.append(node('strong',hero.name),node('small',' · '+[balance,status].filter(Boolean).join(' · ')));
   if(!fit.eligible)line.title=fit.reason;
   list.append(line);
  }
  disclosure.append(list);
 }else disclosure.append(node('p','No heroes have enough data for a peer comparison.'));
 const early=pool.filter(item=>item.early).map(item=>item.hero.name);
 if(early.length)disclosure.append(node('p','Early stats · Peer ranking pending · '+early.join(', ')));
 const unassessed=pool.filter(item=>item.level==='unassessed').map(item=>item.hero.name);
 if(unassessed.length)disclosure.append(node('small','Unranked · '+unassessed.join(', ')));
 const ignored=catalog.filter(hero=>hero.role===role&&ignoredHeroes.has(hero.key));
 if(ignored.length)disclosure.append(node('p','Ignored: '+ignored.map(hero=>hero.name).join(', ')+'. Use Restore all suggestions to bring them back.'));
 return disclosure;
}
function profileRoleAdvice(roles){
 const bestFirst=(a,b)=>b.score-a.score;
 const survivesPeerCheck=({rows})=>{
  const deaths=rows.find(row=>row.key==='deaths');
  return !(deaths?.effect<=-.75&&meaningfulMetric(deaths));
 };
 const isStandout=assessment=>assessment.state==='above'&&assessment.areas?.length>=2
  &&assessment.areaBalance>0&&survivesPeerCheck(assessment);
 const summaries=roles.map(({role,label,picks})=>{
  const played=roleRanking(role).filter(item=>item.stats?.time_played>0||item.stats?.games_played>0);
  const comparable=played.filter(item=>(item.level==='supported'||item.usableComparison)&&Number.isFinite(item.parts?.assessment.effect))
    .map(item=>{
     const a=item.parts.assessment;
     return {item,score:a.effect-.15*(1-a.confidence)};
    }).sort(bestFirst);
  const established=comparable.filter(({item})=>item.level==='supported');
  const eligible=established.filter(({item})=>item.fit.eligible);
  const ready=eligible.find(({item})=>item.parts.assessment.state!=='below'&&survivesPeerCheck(item.parts.assessment));
  const standoutEffects=eligible.map(({item})=>item.parts.assessment).filter(isStandout).map(a=>a.effect);
  // Hiding a pick is a preference. It does not erase the results on that hero.
  for(const hero of catalog){
   if(hero.role!==role||!ignoredHeroes.has(hero.key))continue;
   const assessment=performanceAssessment(hero);
   if(isStandout(assessment)&&adviceEvidence(hero).level==='supported'&&suitability(hero,combinedHero(hero.key)).eligible)
    standoutEffects.push(assessment.effect);
  }
  const standoutCount=standoutEffects.length;
  const standoutMean=standoutCount?standoutEffects.reduce((sum,effect)=>sum+effect,0)/standoutCount:0;
  const repeatedGaps=!ready&&established.filter(({item})=>item.parts.assessment.state==='below'||!item.fit.eligible).length>=2;
  const mostPlayed=played.sort((a,b)=>(b.stats.time_played||0)-(a.stats.time_played||0))[0];
  return {role,label,lead:picks?.[0],ready,starting:eligible[0],comparison:comparable[0],
   mostPlayed,repeatedGaps,hasEstablished:established.length>0,standoutCount,standoutMean};
 });
 // Count different heroes first. A single main or a near-tie is too little
 // evidence to distinguish a whole role.
 const [leader,runnerUp]=summaries.filter(role=>role.standoutCount>=2).sort((a,b)=>
  b.standoutCount-a.standoutCount||b.standoutMean-a.standoutMean);
 const strongest=leader&&(!runnerUp||leader.standoutCount>runnerUp.standoutCount
  ||leader.standoutMean-runnerUp.standoutMean>=.08)?leader:null;
 // A role can be a good queue choice on the strength of a single reliable main.
 // Practice advice uses wider evidence before suggesting an entire role needs work.
 const ready=summaries.filter(role=>role.ready).sort((a,b)=>bestFirst(a.ready,b.ready))[0];
 const starting=summaries.filter(role=>role.starting).sort((a,b)=>bestFirst(a.starting,b.starting))[0];
 const queue=ready||starting;
 const playedRoles=summaries.filter(role=>role.mostPlayed);
 const otherRoles=playedRoles.filter(role=>role!==queue);
 const practicePriority=role=>role.repeatedGaps?3:role.comparison?.item.parts.assessment.state==='below'?2:role.comparison?1:0;
 const practice=(otherRoles.length?otherRoles:playedRoles).sort((a,b)=>
  practicePriority(b)-practicePriority(a)
  ||(a.comparison?.score??0)-(b.comparison?.score??0)
  ||(b.mostPlayed.stats.time_played||0)-(a.mostPlayed.stats.time_played||0))[0];
 return {queue,practice,strongest,ready:Boolean(ready),hasEstablished:summaries.some(role=>role.hasEstablished)};
}
function renderProfileRoleAdvice(advice){
 for(const button of document.querySelectorAll('[data-pick-role]')){
  const strongest=button.dataset.pickRole===advice?.strongest?.role;
  button.classList.toggle('is-strongest',strongest);
  if(strongest)button.setAttribute('aria-label',advice.strongest.label+', strongest role');
  else button.removeAttribute('aria-label');
 }
 const panel=byId('roleAdvice');
 if(!panel)return;
 panel.hidden=!advice;
 if(!advice){panel.replaceChildren();return;}
 const {queue,practice,strongest,ready,hasEstablished}=advice;
 const cell=(label,role,detail,fallback)=>{
  const box=node('div','','role-advice-cell '+(role?.role||''));
  box.append(node('span',label,'role-advice-label'),node('strong',role?.label||fallback));
  if(detail)box.append(node('small',detail,'role-advice-note'));
  return box;
 };
 let practiceNote='';
 if(practice?.lead){
  const {hero,level,stats,early}=practice.lead;
  const {focus}=coachingReport(hero);
  practiceNote=hero.name+' · '+(early?'Early sample':focus.label);
  if(early&&stats.games_played>0)practiceNote+=' · '+fmt(stats.games_played)+(stats.games_played===1?' game':' games');
  else if(level==='limited')practiceNote+=' · Tentative';
 }else if(practice){
  practiceNote='See Hero stats for this role.';
 }
 const strongestNote=strongest
  ?strongest.label+' has '+strongest.standoutCount+' heroes ahead in multiple areas against their same-hero benchmarks.'
  :'The strongest-role badge appears when a role has at least two standout heroes and a clear lead.';
 panel.replaceChildren(cell('Queue',queue,queue&&!ready?'Best starting point':'',hasEstablished?'Practice first':'Need more data'),
  cell('Practice',practice,practiceNote,'Start in Quick Play'),node('p',strongestNote));
}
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
  if(readiness.hold){renderProfileRoleAdvice(null);board.replaceChildren();return;}
  const roles=Object.entries({support:"Support",damage:"DPS",tank:"Tank"})
    .map(([role,label])=>({role,label,picks:recommendations(role)}));
  const roleAdvice=profileRoleAdvice(roles);
  renderProfileRoleAdvice(roleAdvice);
  const sharedPicks=Math.min(...roles.map(({picks})=>picks.length));
  board.style.setProperty('--shared-rows',String(sharedPicks+2));
  board.classList.add('aligned-picks');
  board.replaceChildren(...roles.map(({role,label,picks}) => {
    const card = node("article","",role);
    const tail = node("div","","role-tail");
    const heading = node("h3","","role-heading");
    const mark = node("span",{support:"+",damage:"⚔",tank:"⬡"}[role],"role-mark");
    mark.setAttribute("aria-hidden","true");
    heading.append(mark,node("span",label));
    const roleHeader = node("div", "", "role-header");
    if(role===roleAdvice.strongest?.role){
      roleHeader.classList.add('is-strongest');
      const badge=node('span','Strongest','strongest-role-badge');
      badge.title=roleAdvice.strongest.standoutCount+' heroes ahead in multiple stat areas';
      heading.append(badge);
    }
    roleHeader.append(heading);
    const intro=node("div","","role-intro");
    const rankBlock=rankControls(role);intro.append(rankBlock);
    const context=rankBlock.context;
    const history=roleHistory(role);
    if(history.favorite)context.append(node('small',"Most experience: "+history.favorite.hero.name+' · '+duration(history.favorite.seconds)+' · '+percent(history.favorite.seconds/history.total*100)+" of your role playtime"));

    if (profileError && profile) context.append(node("small","Rank from saved profile data."));
    const roleEntry = metaEntry(role);
    if (!metaEntry(role)) context.append(node("small","No recent rank win-rate data (maximum age: 72 hours); refresh to calculate recommendations."));
    else if(Date.now()-metaEntry(role).at>86400000) context.append(node("small","Saved rank win-rate data is over 24 hours old; refreshing is recommended."));
    if (!usableMeta(metaCache[metaKey("competitive",goalFor(role))])) context.append(node("small","Target-rank win-rate data is missing; using your current rank as the baseline."));
    if (metaErrors[metaKey("competitive",roleRank(role))]) context.append(node("small","Population stats refresh failed; saved stats remain visible."));
    roleHeader.append(intro);
    card.append(roleHeader);
    for (const [index,item] of picks.entries()) {
      const {hero} = item;
      const row = node("div","","pick" + (index === 0 ? " is-first" : ""));
      const confidence=adviceEvidence(hero);row.className+=" evidence-"+confidence.level;
      row.id='pick-'+role+'-'+hero.key;
      row.tabIndex=-1;
      row.setAttribute("role","group");
      row.setAttribute("aria-label",hero.name);
      const dismiss=node('button','×','dismiss-pick');dismiss.type='button';
      dismiss.setAttribute('aria-label',"Ignore "+hero.name);dismiss.title="Not for me · ignore";
      dismiss.onclick=()=>{setIgnored(hero.key,true);document.querySelector?.('#recommendations .'+role+' .hero-stats-entry>summary')?.focus({preventScroll:true});};
      row.append(dismiss);
      const info=node("div","","pick-info");
      const belowBenchmark=index===0&&confidence.level==='supported'&&item.parts?.assessment.state==='below';
      row.append(infoPopover(hero.name+' · Full stats',pickExplanation(item),hero,{name:(index+1)+'. '+hero.name}));
      info.append(coachingSignals(hero,false));
      const badgeText=belowBenchmark?'Below benchmark':pickSampleNotice(confidence,Boolean(item.smallerSample),index===0);
      if(badgeText){
        const footer=node('div','','pick-footer');
        footer.append(node('span',badgeText,'advice-confidence'));
        info.append(footer);
      }
      row.append(info);
      (index<sharedPicks?card:tail).append(row);
    }

    const trial=trialSelection(role),flex=trial.pick,flexPanel=node('aside','','flex-choice');
    flexPanel.append(node('small',"TRY FOR FUN",'flex-label'));
    if(flex){
      const top=node('div','','trial-heading');
      const dismiss=node('button','×','flex-dismiss');dismiss.type='button';dismiss.setAttribute('aria-label',"Ignore flex "+flex.hero.name);dismiss.onclick=()=>setIgnored(flex.hero.key,true);
      const e=adviceEvidence(flex.hero);flexPanel.className+=' evidence-'+e.level;
      flexPanel.append(top,coachingSignals(flex.hero,false));
      const badgeText=pickSampleNotice(e);
      if(badgeText)flexPanel.append(node('small',badgeText,'advice-confidence'));
      const explanation=flex.reason==='transfer'?'Shares '+flex.similarity.shared.map(x=>x.label).join(' and ')+' with your '+flex.source.hero.name+'.':flex.reason==='comfort'?'Fits your Less Aim setting.':'You already outperform peers in '+performanceAssessment(flex.hero).areas.join(', ').toLowerCase()+'.';

      const details=node('div');
      details.append(comparisonTable(flex.hero),coachingSignals(flex.hero),node('strong','Why this trial'),node('p',explanation),evidencePanel(flex.hero));
      details.append(node('p',"Rank win rate "+(flex.meta?percent(flex.meta.winrate):"unavailable")+'. '+flex.assessment.note));
      if(flex.source){const sourceAssessment=performanceAssessment(flex.source.hero);details.append(node('p','Source assessment: '+sourceAssessment.reason+'. '+(sourceAssessment.strengths[0]?'Measured strength: '+sourceAssessment.strengths[0].label+'.':'Transfer is based on shared mechanics only; no measured strength is established.')));}
      if(flex.source)details.append(node('p',"Source hero "+flex.source.hero.name+': '+percent(winrate(flex.source.stats))+" wins over "+fmt(flex.source.stats.games_played)+" games. Shared traits suggest a learning opportunity, not proven transferable aim or a guarantee."+(flex.source.hero.role!==role?" Different role: transfer weight is halved.":'')));
      top.append(infoPopover(flex.hero.name+' · Full stats',details,flex.hero,{name:flex.hero.name}),dismiss);
    }else flexPanel.append(emptyTrialPanel(trial));
    tail.append(flexPanel);
    tail.append(fullRoleRanking(role,label));

    const advanced = node("div","","rank-override");
    const override = node("select");
    override.setAttribute("aria-label","Comparison rank " + role);
    for (const [key,label] of Object.entries({auto:"Automatic from profile",...ranks})) {
      const option = node("option",label);option.value=key;override.append(option);
    }
    override.value = rankOverrides[role];
    override.onchange = () => {rankOverrides[role]=override.value;persist();render();loadAllMeta();queueReferences();};
    const comparisonLabel = node("label", "Comparison rank");
    comparisonLabel.append(override);
    advanced.append(comparisonLabel,node("p","Profile rank refers to the latest visible season. Profile fetched " + date(profile?._fetchedAt) + ". Meta fetched " + date(roleEntry?.at) + "."));
    const source = node("a","Open role win-rate data");source.href=metaURL("competitive",roleRank(role));source.target="_blank";source.rel="noopener";advanced.append(source);
    context.append(advanced);
    if(!picks.length)tail.append(node("p","No main pick yet.","role-empty"));
    card.append(tail);
    return card;
  }));
  byId("recommendations").scrollLeft = recommendationScroll;

}
