// Hero Coach application section: 05-hero-details.js
function compareRow(label,value) {
  const row = node("div","","compare-row");
  const track = node("div","","bar-track");
  const fill = node("div","","bar-fill");
  fill.style.width = Number.isFinite(value) ? Math.max(0,Math.min(100,value)) + "%" : "0%";
  track.append(fill);
  row.append(node("span",label),track,node("strong",percent(value)));
  return row;
}
function renderRoster() {
  const heroes = catalog.filter(hero => hero.role === selectedRole);
  if (!heroes.some(hero => hero.key === selectedHero)) selectedHero = [...heroes].sort((a,b)=>(combinedHero(b.key)?.time_played||0)-(combinedHero(a.key)?.time_played||0))[0]?.key;
  byId("roster").replaceChildren(...heroes.map(hero => {
    const button = node("button","","hero-tile");
    button.type = "button";
    button.setAttribute("aria-label",hero.name);
    button.setAttribute("aria-pressed",String(hero.key === selectedHero));
    const e=adviceEvidence(hero);button.className+=' evidence-'+e.level;button.title=e.label+': '+e.reason+' '+e.action;button.setAttribute('aria-description',button.title);
    button.append(portrait(hero),node("span",hero.name),node('small',e.early?'Early sample':e.level==='supported'?'Compared':e.level==='limited'?'Limited data':'Awaiting data','roster-evidence'));
    button.onclick = () => { selectedHero = hero.key; renderRoster(); void loadReference(hero.key); };
    return button;
  }));
  const hero = heroes.find(hero => hero.key === selectedHero);
  const stats = combinedHero(selectedHero);
  const detail = byId("heroDetail");
  detail.replaceChildren();
  byId("empty").textContent = stats ? "" : "No personal stats available for " + (hero?.name || "this hero") + ".";
  if (!hero) return;
  const heading = node("div","","detail-heading");
  heading.append(portrait(hero),node("h3",hero.name));
  const assessment=kitAssessment(hero.key);heading.append(infoPopover("Playstyle and aim requirements",node('p',assessment.note+" Less Aim also considers what your stats show on this hero.")));
  detail.append(heading,evidencePanel(hero));
  const summary = node("div","","stat-strip");
  for (const [label,value] of [["Win rate",percent(winrate(stats))],["Games",fmt(stats?.games_played)],["Playtime",heroPlaytime(stats?.time_played)],["KDA",fmt(stats?.kda)]]) {
    const cell = node("div");
    cell.append(node("strong",value),node("small",label));
    summary.append(cell);
  }
  detail.append(summary);
  detail.append(renderReferences(hero));
  detail.append(developmentPanel(hero));
  const report=contribution(hero), panel=node('div','','contribution');
  panel.append(node('h4',report.title),infoPopover("Assessment criteria",node('p',report.text)));
  for(const [mode,entry]of Object.entries(data)){
    const stats=entry.stats?.heroes?.[hero.key];
    if(!(stats?.games_played>0||stats?.time_played>0))continue;
    const match=stats.games_played===1?'1 game':Number.isFinite(stats.games_played)?fmt(stats.games_played)+' games':null;
    const line=[modes[mode],match,Number.isFinite(stats.time_played)?heroPlaytime(stats.time_played):null,played(stats)?fmt(stats.games_won)+' '+(stats.games_won===1?'win':'wins'):null];
    panel.append(node('small',line.filter(Boolean).join(' · ')));
  }
  const list=node('div','','metric-grid');
  for(const m of report.metrics.filter(m=>m.core)){const cell=node('div');cell.append(node('strong',fmt(m.value)),node('small',m.label));list.append(cell);}panel.append(list);
  const utility=report.metrics.filter(m=>!m.core);
  if(utility.length){const disclosure=node('details');disclosure.append(node('summary',"Hero-specific utility ("+utility.length+')'));
    const grid=node('div','','metric-grid');for(const m of utility){const cell=node('div');cell.append(node('strong',fmt(m.value)),node('small',m.label));grid.append(cell);}disclosure.append(grid);panel.append(disclosure);
  }else panel.append(node('small',"Hero-specific utility is missing from the loaded source data."));

  const item={hero,stats,meta:metaFor(hero.key,hero.role),target:targetFor(hero.key)};
  const calculation=scoreParts(item);
  if(calculation)panel.append(infoPopover('How your recommendation index is calculated',pickExplanation(item)));

  detail.append(panel);
  const combat=combatEvidence(hero.key);
  if(combat.rows.length)detail.append(node('p','Eliminations / deaths: '+fmt(combat.eliminations)+' / '+fmt(combat.deaths)+" · ratio "+fmt(combat.ratio)+(combat.adequate?'':" · limited sample")+". Eliminations also include assists."));
  const fit = suitability(hero,stats,metaFor(hero.key));
  detail.append(node("p",fit.reason,fit.eligible ? "chart-note" : "error"));
  const hit = accuracyDetails(hero.key);
  if (hit.samples.length) detail.append(node("small",hit.samples.map(sample=>modes[sample.mode] + " " + percent(sample.value)).join(" · ") + (hit.samples.length > 1 ? " · combined and weighted by playtime" : "")));
  if (Object.keys(careerErrors).length) detail.append(node("small","Some accuracy data could not be refreshed."));

  const meta = metaFor(hero.key);
  const comparison = node("div","","comparison");
  comparison.append(node("h4","Winrate · " + metaLabel()),compareRow(displayTag(),winrate(stats)),compareRow(profile?.competitive?.[account.platform]?.[selectedRole]?.division?"Role rank":"Comparison target",meta?.winrate));
  comparison.append(compareRow(ranks[goalFor(selectedRole)],targetFor(hero.key)?.winrate));
  if (meta && played(stats)) {
    const delta = winrate(stats) - meta.winrate;
    comparison.append(node("small",(delta >= 0 ? "+" : "") + fmt(delta) + " percentage points · " + fmt(stats.games_played) + " personal games"));
  }
  comparison.append(node("small",meta ? "Pick rate " + percent(meta.pickrate) + " · Ban rate " + percent(meta.banrate) + " · population context only; win rate is the main population input" : "Population stats are missing for this hero and selection."));
  comparison.append(infoPopover("About this comparison",node("p","Career stats and meta may cover different periods and game variants. This difference does not assess your rank.")));
  detail.append(comparison);
  detail.append(infoPopover("About the measurements",node('p',"Quick Play and Competitive both count. We compare each mode separately, using career medians if matching peers are scarce. Rates reflect measured time. Established Competitive results carry extra weight in the ranking.")));
}
function developmentPanel(hero){
 const division=developmentDivision(hero.role),rank=division==='champion'?'Champion':division==='grandmaster'?'Grandmaster':ranks[division];
 const box=node('div'),reference=referenceResult(hero.key),group=reference?.target;
 const ownRank=competitiveRankSet(profile,account.platform);
 const seasonFits=!Number.isInteger(ownRank.season)||reference?.own?.season===ownRank.season;
 const own=personalRates(hero);
 const keys=hero.role==='support'?['healing','deaths','damage','assists','finals']:hero.role==='tank'?['mitigation','deaths','damage','finals']:['damage','deaths','finals','elims'];
 const rows=keys.filter(key=>seasonFits&&group?.division===division&&group.metrics?.[key]?.n>=5&&Number.isFinite(benchmarkValue(group.metrics[key]))&&Number.isFinite(own[key]));
 if(rows.length){
  const wrap=node('div','','comparison-table-wrap'),table=node('table','','reference-table impact-table'),head=node('thead'),header=node('tr'),body=node('tbody');
  table.append(node('caption',hero.name+' · per 10 minutes'));
  for(const label of ['Metric','You',rank+(group.source==='counterwatch'?' benchmark':' median'),'Sample']){const th=node('th',label);th.setAttribute('scope','col');header.append(th);}
  head.append(header);table.append(head);
  for(const key of rows){const row=node('tr'),metric=group.metrics[key],th=node('th',metricName(key,hero));th.setAttribute('scope','row');row.append(th,node('td',fmt(own[key])),node('td',fmt(benchmarkValue(metric))),node('td',benchmarkSample(metric)));body.append(row);}
  table.append(body);wrap.append(table);box.append(wrap,node('p','Use these typical values as practice benchmarks. No single stat determines promotion.'));
 }else box.append(node('p','No matching '+rank+' benchmark yet. Each row needs your own measurement and at least five players on the same hero in that division.'));
 return infoPopover('Development towards '+rank,box);
}
function meaningfulMetric(m){
 if(m?.comparison?.breakdown?.length>1&&m.effect*m.difference*(m.key==='deaths'?-1:1)<0)return false;
 const floor=(m?.key?.startsWith('utility:')||m?.protection)?.1:.5;
 return Number.isFinite(m?.difference)&&Math.abs(m.difference)>=Math.max(floor,Math.abs(m.baseline)*.05)&&Math.abs(m.effect)>=.25;
}
function benchmarkSample(metric){
 return fmt(metric.n)+(metric.source==='counterwatch'?' matches':' players');
}
function contributionContext(hero,rows){
 const primary=rows.find(r=>r.key===(hero.role==='support'?'healing':'damage'));
 const output=rows.filter(r=>r.key!=='deaths'&&r.weight>0),weight=output.reduce((n,r)=>n+r.weight,0);
 const effect=weight?output.reduce((n,r)=>n+r.effect*r.weight,0)/weight:null;
 // Limit the influence of one outlying stat on survival only. Its full
 // shortfall still counts in its own area. Idle play earns no survival bonus.
 const balanced=weight?output.reduce((sum,r)=>sum+Math.max(-.5,r.effect)*r.weight,0)/weight:0;
 const clamp=value=>Math.max(0,Math.min(1,value));
 const survivalFactor=primary?Math.min(clamp((balanced+.30)/.45),clamp((primary.effect+.65)/.55)):0;
 const canPraiseSurvival=survivalFactor>=.5&&!(primary.effect<0&&meaningfulMetric(primary));
 return {credit:survivalFactor>0,survivalFactor,canPraiseSurvival,effect,primary,outputs:output};
}
function comparisonRows(hero,a=performanceAssessment(hero)){
 const orders={support:['healing','damage','deaths','assists','finals','elims'],tank:['damage','mitigation','deaths','finals','elims'],damage:['damage','finals','deaths','elims']};
 const samples=personalSamples(hero.key);
 const measurements=HeroCoachReference.combineRates(samples,{includeContext:true});
 const {metrics:own,modeMetrics}=measurements;
 const observedKeys=Object.values(modeMetrics).flatMap(Object.keys);
 const utilities=[...new Set(observedKeys.filter(k=>k.startsWith('utility:')))];
 const context=[...new Set(observedKeys.filter(k=>k.startsWith('context:')))];
 const order=orders[hero.role];
 const mitigation=hero.role!=='tank'&&observedKeys.includes('mitigation')?['mitigation']:[];
 const abilities=abilityComparisons(hero.role,a.group,samples,measurements);
 return [...order,...mitigation,...utilities,...context].map(key=>{
  const measured=a.rows.find(r=>r.key===key);
  const observed=samples.filter(({mode})=>Number.isFinite(modeMetrics[mode]?.[key]));
  const sample=observed[0];
  const alternate=!measured?abilities.find(item=>item.key===key):null;
  const core=!measured&&a.group&&referenceLabels[key]?coreComparison(hero.role,a.group,key,samples,measurements):undefined;
  const b=core===null?null:core?.peer||alternate?.peer||a.group?.metrics?.[key];
  const singleMode=observed.length===1&&(samples.length>1||own[key]===undefined)?{mode:sample.mode,...rateSample(observed)}:null;
  const compared=measured?.comparison||measured?.abilityScope||measured?.protection||(alternate?{mode:alternate.mode,benchmarkMode:alternate.benchmarkMode,breakdown:alternate.breakdown,...alternate.sample}:null);
  const modeSample=compared?.mode&&(samples.length>1||!referenceLabels[key])?compared:singleMode;
  const value=measured?.value??core?.value??alternate?.value??own[key]??(modeSample?modeMetrics[modeSample.mode][key]:null);
  const peer=benchmarkValue(b),baseline=measured?measured.baseline:b?.n>=3&&Number.isFinite(peer)?peer:null;
  const n=measured?.n||b?.n||0;
  const difference=baseline!==null&&(compared||own[key]!==undefined)?value-baseline:null;
  return {key,label:metricName(key,hero),value,baseline,n,source:measured?measured.source:b?.source,difference,percent:difference!==null&&baseline!==0?difference/Math.abs(baseline)*100:null,scored:Number.isFinite(measured?.points),effect:measured?.effect??null,modeSample,comparison:compared,abilityScope:measured?.abilityScope||(!referenceLabels[key]?compared:null)};
 });
}
const rareRateFormat=new Intl.NumberFormat('en-GB',{maximumFractionDigits:2});
const abilityBenchmarkLabels={matched:'Mode-specific comparison',competitive:'Competitive peers',quickplay:'Quick Play peers',combined:'Competitive + Quick Play peers',career:'Career median'};
function comparisonVerdict(m,canPraiseSurvival){
 if(m.value!==null&&(m.abilityScope||m.modeSample)?.early)return {label:'Short personal sample',tone:'tentative'};
 if(m.difference===null)return null;
 if(m.comparison?.breakdown?.length>1&&m.effect*m.difference*(m.key==='deaths'?-1:1)<0)return {label:'Mixed by mode',tone:'neutral'};
 if(m.n>0&&m.n<10)return {label:'Small peer sample',tone:'tentative'};
 if(!m.scored||!Number.isFinite(m.effect))return {label:'Context only',tone:'tentative'};
 if(m.key==='deaths'&&m.difference<0&&!canPraiseSurvival)return {label:'Fewer deaths',tone:'neutral'};
 const direction=peerMetricDirection(m,canPraiseSurvival);
 if(!direction)return {label:Math.abs(m.percent??0)<5?(m.source==='counterwatch'?'Near average':'Near median'):'No clear edge',tone:'neutral'};
 return direction>0?{label:'Advantage',tone:'favourable'}:{label:'Behind peers',tone:'lower'};
}
function comparisonTable(hero,a=performanceAssessment(hero)){
 const wrap=node('div','','comparison-table-wrap'),table=node('table','','reference-table impact-table peer-comparison');
 const early=earlySample(combinedHero(hero.key));
 const division=a.group?.division,rankLabel=division==='champion'?'Champion':ranks[division];
 const cohort=a.scope==='mixed-rank'?'Mixed ranks':rankLabel?rankLabel+(a.scope==='target-rank'?' baseline':' peers'):null;
 const caption=node('caption',['Per 10 minutes',hero.name,cohort].filter(Boolean).join(' · '));table.append(caption);
 if(early)caption.append(node('span','Early sample · Observed gaps are tentative','comparison-observation'));
 const community=a.group?.source==='counterwatch';
 const head=node('thead'),headers=node('tr');for(const label of ['Metric','You',community?'Benchmark':'Peer median','Difference']){const th=node('th',label);th.setAttribute('scope','col');headers.append(th);}head.append(headers);table.append(head);
 const body=node('tbody');
 const canPraiseSurvival=contributionContext(hero,a.rows).canPraiseSurvival;
 for(const m of comparisonRows(hero,a)){
  const tr=node('tr'),label=node('th',m.label+(m.key==='deaths'?' ↓':''));label.setAttribute('scope','row');
  const minimum=abilityReferenceMinimum(a.group),ability=m.key.startsWith('utility:'),abilityContext=m.key.startsWith('context:');
  const thinAbility=ability&&!m.abilityScope&&m.n>0&&m.n<minimum;
  const missingMitigation=m.key==='mitigation'&&m.value===null;
  const allDamage=m.key==='context:all_damage_done_avg_per_10_min';
  const partialAssists=/^context:(?:offensive|defensive)_assists_avg_per_10_min$/.test(m.key);
  const context=allDamage?'Includes non-hero targets · context only':partialAssists?'Partial assist count · context only'
    :abilityContext?'Public profile · ability stat'
    :(ability||m.key==='mitigation')&&m.n===0&&m.value!==null?'Your stat only · peer benchmark pending':'No usable references';
  const breakdown=m.comparison?.breakdown;
  const sample=m.source==='counterwatch'?'Counterwatch 5v5 Ranked avg · '+benchmarkSample(m)
    :m.comparison?abilityBenchmarkLabels[m.comparison.benchmarkMode]+' · '+benchmarkSample(m)
    :(community?'Career median · ':'')+benchmarkSample(m);
  if(breakdown?.length>1){
   for(const part of breakdown){
    const target=part.source==='counterwatch'?'Ranked avg':part.benchmarkMode==='career'?'career median':'peer median';
    label.append(node('small',modes[part.mode]+' · '+target+' · '+benchmarkSample(part)));
   }
  }else label.append(node('small',thinAbility?m.n+' of '+minimum+' peers needed to score':m.n>=3?sample+(m.scored||missingMitigation?'':' · context only'):m.n?'Only '+m.n+' references':context));
  if(missingMitigation)label.append(node('small',m.baseline!==null?'Benchmark only. Your public profile doesn’t report MIT.':'Your public profile doesn’t report MIT.'));
  const rare=(ability||abilityContext)&&[m.value,m.baseline].some(v=>v>0&&v<1);
  const needsDetail=m.difference!==null&&m.difference!==0&&fmt(m.value)===fmt(m.baseline);
  const format=rare||needsDetail?rareRateFormat.format:fmt;
  const you=node('td',m.value===null?(missingMitigation?'—':'Missing'):format(m.value),m.value===null?'missing-value':'your-value'),peer=node('td',m.baseline===null?'—':format(m.baseline),m.baseline===null?'missing-value':'peer-value'),gap=node('td','','metric-gap');
  if(breakdown?.length>1){
   for(const part of breakdown){
    you.append(node('small',format(part.value)));
    peer.append(node('small',format(part.baseline)));
   }
  }else if(m.modeSample){
   const {mode,games,seconds}=m.modeSample;
   const count=games>0?fmt(games)+(games===1?' game':' games'):null;
   you.append(node('small',[modes[mode]+' only',count,heroPlaytime(seconds)].filter(Boolean).join(' · ')));
  }
  const verdict=comparisonVerdict(m,canPraiseSurvival);
  if(m.difference===null){
   gap.append(node('span',verdict?.label??(m.modeSample&&m.baseline!==null?'Not scored':'—')));
   if(verdict)gap.className+=' metric-'+verdict.tone;
  }else{
   const roundedEqual=format(m.value)===format(m.baseline);
   gap.append(node('strong',roundedEqual&&m.difference!==0?'≈ 0':(m.difference>0?'+':'')+format(m.difference)));
   if(!early&&!ability&&!abilityContext&&verdict?.tone!=='tentative'&&m.percent!==null&&Math.abs(m.percent)>=.5)gap.append(node('small',fmt(Math.abs(m.percent))+'% '+(m.difference>0?'more':'less')));
   const baselineKind=m.source==='counterwatch'?'ranked average':'peer median';
   const relation=roundedEqual?'Near '+baselineKind:m.key==='deaths'
    ?(m.difference>0?'More deaths':'Fewer deaths')
    :(m.difference>0?'Above ':'Below ')+baselineKind;
   const displayed=early&&verdict?.label!=='Short personal sample'?{label:relation,tone:'tentative'}:verdict;
   gap.className+=' metric-'+displayed.tone;
   gap.append(node('span',displayed.label,'metric-verdict'));
  }
  tr.append(label,you,peer,gap);body.append(tr);
 }
 table.append(body);wrap.append(table);return wrap;
}
function nextRankGuidance(hero){
 const details=node('details','','rankup-guidance');details.append(node('summary','What would change at the next rank?'));
 const body=node('div','','rankup-body'),result=referenceResult(hero.key),group=result?.target,values=personalRates(hero);
 if(!group){body.append(node('p','No usable next-rank comparison is available yet. The dashboard will not invent a target.'));details.append(body);return details;}
 const ownIndex=rankOrder.indexOf(result.own?.division),targetIndex=rankOrder.indexOf(group.division);
 if(ownIndex>=0&&targetIndex<=ownIndex){body.append(node('p','A higher-rank same-hero cohort is not available for this role rank.'));details.append(body);return details;}
 const keys=hero.role==='support'?['healing','damage','deaths']:hero.role==='tank'?['damage','mitigation','deaths']:['damage','finals','deaths'];
 const rows=keys.map(key=>{const b=group.metrics?.[key],value=values[key],baseline=benchmarkValue(b);return {key,b,value,baseline,ready:Number.isFinite(value)&&Number.isFinite(baseline)&&b.n>=10};});
 const required=hero.role==='support'?['healing','deaths']:['damage','deaths'];
 if(required.some(key=>!rows.some(r=>r.key===key&&r.ready))){
  const missing=required.filter(key=>!rows.some(r=>r.key===key&&r.ready)).map(metricName);
  body.append(node('p','Not enough next-rank references yet for '+missing.join(' and ')+'. Each core comparison needs at least 10 same-hero players.'));
  details.append(body);return details;
 }
 const targetName=group.division==='champion'?'Champion':ranks[group.division]||group.division||'the next rank';
 body.append(node('p','Same hero · '+targetName+' benchmark. Compare your current numbers per 10 minutes.'));
 for(const row of rows.filter(r=>r.ready)){
  const lower=row.key==='deaths',gap=lower?row.value-row.baseline:row.baseline-row.value,label=metricName(row.key),direction=lower?'fewer':'more';
  const source=row.b.source==='counterwatch'?'Counterwatch average':'Career median';
  body.append(node('p',label+' · '+(gap>.05?'About '+fmt(gap)+' '+direction+' per 10 min to match the benchmark':'Meeting the benchmark')+' ('+source+' '+fmt(row.baseline)+' · '+benchmarkSample(row.b)+').'));
 }
 const missing=rows.filter(r=>!r.ready).map(r=>metricName(r.key));
 if(missing.length)body.append(node('small','No reliable next-rank reference yet for '+missing.join(', ')+'.'));
 if(Number.isFinite(group.mixGap)&&group.mixGap>.25)body.append(node('small','Caution: your Quick Play share differs from this cohort by '+fmt(group.mixGap*100)+' percentage points, so the per-10 comparison may reflect a different mode mix.'));
 body.append(node('small','These benchmarks give you a practice target. Promotion depends on match results.'));
 details.append(body);return details;
}
function personalOutcomeStrength(hero){
 const stats=combinedHero(hero.key),n=stats?.games_played||0,seconds=stats?.time_played||0,rate=winrate(stats);
 const values=personalRates(hero),primary=hero.role==='support'?'healing':'damage';
 if(!Number.isFinite(rate)||n<20||seconds<3600||!Number.isFinite(values.deaths)||!Number.isFinite(values[primary]))return null;
 // Require a conservative positive outcome signal; wins remain outcomes, not a skill or rank benchmark.
 const p=rate/100,z=(p-.5)/Math.sqrt(.25/n);
 if(p<=.5||z<1.28)return null;
 const modeRows=Object.entries(data).filter(([,entry])=>entry.stats?.heroes?.[hero.key]?.games_played>0);
 const modeNames=[...new Set(modeRows.map(([mode])=>modes[mode]||mode))].join(' + ')||'available modes';
 return {label:'Winning record',detail:fmt(rate)+'% wins in '+fmt(n)+' games ('+modeNames+').',metric:null,kind:'personal'};
}
function coachingReport(hero){
 const a=performanceAssessment(hero),e=adviceEvidence(hero);
 const signal=(label,detail,metric=null)=>({label,detail,metric});
 if(e.early)return {evidence:e,strength:signal('Still assessing',e.reason),focus:signal('Build a steadier sample',e.action)};
 if(e.level==='unassessed'){
  const personal=personalOutcomeStrength(hero),waiting=/same-hero|reference|comparison/i.test(e.reason);
  return {evidence:e,strength:personal||signal('Too early to tell','There isn’t enough data to identify a strength on this hero.'),focus:signal(personal&&waiting?'Peer comparison pending':/more game|more minute/.test(e.reason)?'Play a few more games':'Check the missing stats',e.reason)};
 }
 const context=contributionContext(hero,a.rows),weak=a.weaknesses.find(meaningfulMetric);
 const strong=a.strengths.find(m=>meaningfulMetric(m)&&(m.key!=='deaths'||context.canPraiseSurvival));
 const personal=personalOutcomeStrength(hero);
 const deaths=a.rows.find(r=>r.key==='deaths');
 const paired=context.canPraiseSurvival&&deaths?.effect>0&&meaningfulMetric(deaths)&&context.primary.effect>0&&meaningfulMetric(context.primary)&&(strong===deaths||strong===context.primary);
 const detail=m=>{
  if(paired&&m===strong){
   const output=context.primary;
   return '+'+fmt(output.difference)+' '+metricName(output.key).toLowerCase()+' and '+fmt(-deaths.difference)+' fewer deaths per 10 min than peers'+(e.level==='limited'?' · tentative':'')+'.';
  }
  const benchmark=m.abilityScope?abilityBenchmarkLabels[m.abilityScope.benchmarkMode]:'peers';
  let text=m.label+' per 10 min · '+fmt(m.value)+' vs '+fmt(m.baseline)+' ('+benchmark+')';
  if(m.key==='deaths'&&context.canPraiseSurvival&&context.primary){text+=' · '+metricName(context.primary.key)+' '+fmt(context.primary.value)+' vs '+fmt(context.primary.baseline)+' benchmark';const mitigation=context.outputs.find(x=>x.key==='mitigation');if(hero.role==='tank'&&mitigation)text+=' · mitigation '+fmt(mitigation.value)+' vs '+fmt(mitigation.baseline)+' benchmark';}
  return text+(e.level==='limited'?' · tentative':'');
 };
 const strongLabels={deaths:'Fewer deaths, output on track',healing:'Healing above median',damage:'Damage above median',finals:'Final blows above median',elims:'Eliminations above median',mitigation:'Mitigation above median',assists:'Assists above median','utility:damage_amplified_avg_per_10_min':'More damage amplified','utility:players_saved_avg_per_10_min':'More allies saved','utility:enemies_slept_avg_per_10_min':'More enemies slept','utility:negative_effects_cleansed_avg_per_10_min':'More effects cleansed'};
 const weakLabels={deaths:'Reduce deaths',healing:'Heal more',damage:'Deal more damage',finals:'Secure more final blows',elims:'Secure more eliminations',mitigation:'Mitigate more damage',assists:'Get more assists','utility:damage_amplified_avg_per_10_min':'Amplify more damage','utility:players_saved_avg_per_10_min':'Save more allies','utility:enemies_slept_avg_per_10_min':'Land more sleeps','utility:negative_effects_cleansed_avg_per_10_min':'Cleanse more effects'};
 const survivalOnly=a.strengths.some(m=>m.key==='deaths'&&meaningfulMetric(m))&&!context.canPraiseSurvival;
 if(hero.key==='zenyatta'){
  strongLabels['utility:damage_amplified_avg_per_10_min']='More damage amplified by Discord';
  weakLabels['utility:damage_amplified_avg_per_10_min']='Use Discord on the target your team is attacking';
 }
 const survivalLabel=hero.role==='support'?'Fewer deaths, healing on track':hero.role==='tank'&&context.outputs.some(m=>m.key==='mitigation')?'Fewer deaths, damage & mitigation on track':'Fewer deaths, damage on track';
 const survivalBlock=!context.primary?'No reliable role-output comparison is available.':context.primary.effect<0&&meaningfulMetric(context.primary)?metricName(context.primary.key)+' is below the benchmark, so fewer deaths do not offset it.':'Combined role output is below the level needed to credit lower deaths.';
 const strengthLabel=strong&&(strongLabels[strong.key]||metricName(strong.key));
 const strength=strong?signal(paired?(hero.role==='support'?'Higher healing and fewer deaths':'Higher damage and fewer deaths'):strong.key==='deaths'&&context.canPraiseSurvival?survivalLabel:strong.source==='counterwatch'?strengthLabel.replace(/above median$/,'above ranked average'):strengthLabel,detail(strong),strong):personal||signal('No clear strength yet',survivalOnly?survivalBlock:'None of the measured stats clearly outperform the comparison group.');
 const balancedFocus=a.wellRounded&&e.level==='supported'
  ?signal('Keep this up','You beat peers in '+a.areas.length+' areas, with no clear weakness in the measured stats.')
  :a.state==='above'
  ?signal('Keep this up','Across the stats we can compare, you’re ahead of typical performance on this hero.'+(e.level==='limited'?' Treat this as tentative.':''))
  :a.state==='below'
   ?signal('Build consistency','Several stats trail the group. Open the comparison to see where you lose ground.'+(e.level==='limited'?' This result is tentative.':''))
   :e.level==='limited'
    ?signal(a.state==='unavailable'?'Peer comparison pending':'Need more comparison data',a.state==='unavailable'?a.reason:'The comparison is too uncertain to judge the overall balance.')
    :signal('Keep your current pace','Your measured stats show no clear gap to work on.');
 const focus=weak?signal(weakLabels[weak.key]||'Review '+metricName(weak.key),detail(weak),weak):balancedFocus;
 return {evidence:e,strength,focus};
}
function coachingSignals(hero,showDetails=true){
 const report=coachingReport(hero),pair=node('div','','coach-pair');
 for(const type of ['strength','focus']){
  const signal=report[type],emphasized=Boolean(signal.metric)||signal.kind==='personal',cell=node('div','','coach-signal '+type+(emphasized?'':' neutral')+(signal.kind?' '+signal.kind:''));
  cell.append(node('span',type==='strength'?'Strength':'Focus','coach-label'),node('strong',signal.label));
  if(showDetails)cell.append(node('small',signal.detail));
  pair.append(cell);
 }
 return pair;
}
function pickExplanation(item){
 const box=node('div','','pick-explanation'),w=scoreParts(item),a=w.assessment;
 const {level,early}=adviceEvidence(item.hero);
 const role=item.hero.role,ranked=w.competitive,format=rareRateFormat.format;
 const competitivePoints=item.competitivePoints??(ranked?.points&&level==='supported'&&suitability(item.hero,item.stats,item.meta).eligible
  ?competitiveRankingPoints(w,role,3):0);
 const signed=value=>(value>0?'+':'')+format(value);
 box.append(comparisonTable(item.hero,a),coachingSignals(item.hero));
 const close=item.closeAlternative||recommendations(item.hero.role).find(pick=>pick.hero.key===item.hero.key)?.closeAlternative;
 if(close)box.append(node('p',close.name+' is close to third place, within '+(item.hero.role==='support'?rareRateFormat.format(close.gap)+' support ranking points':fmt(close.gap)+' index points')+'.','comparison-scope'));
 const cohort=a.scope==='same-rank'?'Same hero · same role rank':a.scope==='target-rank'?'Same hero · Platinum baseline for an unranked role':a.scope==='mixed-rank'?'Same hero · mixed ranks (limited comparison)':'Compatible comparison pending';
 box.append(node('p',cohort,'comparison-scope'));
 if(a.rows.some(r=>r.comparison?.breakdown.length>1))box.append(node('small','Totals reflect time played. Each mode is compared separately. Established Competitive performance counts more in your ranking.','comparison-note'));
 box.append(nextRankGuidance(item.hero));
 box.append(node('small','Higher output and fewer deaths are signals, not proof of fight impact. Low deaths only receive positive scoring credit when measured contribution holds up.','comparison-note'));
 if(a.state==='unavailable')box.append(node('p',a.reason));
 const evidenceDetails=node('details');evidenceDetails.append(node('summary','Data behind this advice'),evidencePanel(item.hero));
 if(item.meta)evidenceDetails.append(node('p','Competitive at the comparison rank · Pick rate '+percent(item.meta.pickrate)+' · Ban rate '+percent(item.meta.banrate)+'.'));
 box.append(evidenceDetails);
 box.append(node('strong','Why this position'));
 if(level==='supported'){
  if(item.hero.role==='support'){
   const {metrics,breadth,total}=supportPeerOrder(a);
   const adjustment=competitivePoints?' · '+signed(competitivePoints)+' from your Competitive record':'';
   box.append(node('p',a.reason+'. Support ranking score '+format(total+competitivePoints)+' points · '+format(metrics)+' from weighted peer gaps · '+signed(breadth)+' for balance across areas'+adjustment+'.'));
  }else box.append(node('p',a.reason+'. Same-hero metrics contribute '+fmt(w.peerAdjustment)+' index points.'));
  if(a.state==='below')box.append(node('p','Your measured performance trails the benchmark overall.'));
  const roleStats={
   support:'Healing and rescue stats share one ally-care score. Better evidence gives saves, protects and revives more of that weight.',
   damage:'Damage, finishing and survival carry the most weight for this role.',
   tank:'Survival and damage lead the score. Mitigation and the best-supported protection ability share one defensive score.'
  };
  box.append(node('p','Your role ranking rewards distinct strengths and penalizes shortfalls, especially large gaps in core stats. '+roleStats[item.hero.role]));
  if(a.areas?.length)box.append(node('p','Ahead of peers in '+a.areas.join(', ')+'.'));
  if(a.shortfalls?.length)box.append(node('p','Behind peers in '+a.shortfalls.join(', ')+'.'));
 }else if(early)box.append(node('p','Peer ranking is pending while your personal sample builds. The table shows what happened during the time played so far.'));
 else if(item.smallerSample){
  const {hero,key,difference}=item.smallerSample;
  box.append(node('p','This pick moves ahead of '+hero+' on shared role stats. '+metricName(key,item.hero)+' is '+fmt(100*difference)+' percentage points stronger versus each hero’s benchmark. Your smaller sample makes the placement tentative.'));
 }
 else if(level==='limited')box.append(node('p','This pick is provisional. Heroes backed by more playtime and better peer coverage tend to place higher among provisional picks. Tentative peer differences guide practice. The index uses your match record, current meta and Less Aim setting.'));
 else box.append(node('p','A usable same-hero comparison is still pending. Any visible winning record comes from your own matches.'));
 if(item.hero.role==='tank'&&w.assessment.rows.length)box.append(node('small','Close Tank picks favor fewer clear gaps in survival and damage, followed by the measured strength of those stats and mitigation where available.'));
 if(item.aimFit){
  const {shortfall,credit}=item.aimFit;
  const note=credit<0?'This kit requires more precision and receives a Less Aim penalty. '+kitAssessment(item.hero.key).note
   :shortfall?(item.smallerSample?'This placement comes from your measured edge. A remaining performance gap blocks the separate kit bonus.':'Your peer comparison shows a clear performance gap, so this hero gets no Less Aim boost.')
   :credit>0?'Forgiving mechanics move this hero up among comparable picks. '+kitAssessment(item.hero.key).note
   :w.aim<0?'Your strong results on this hero offset the precision usually required.'
   :'This hero gets no Less Aim adjustment.';
  box.append(node('p','Less Aim · '+note));
 }
 if(w.trend.ready)box.append(node('p','Recent direction: '+w.trend.reason));
 box.append(node('small','Career data combine modes and periods. These measurements cannot establish positioning, fight timing or promotion readiness.'));
 const calculation=node('details');calculation.append(node('summary','See scoring breakdown'));
 for(const [label,value]of [['Same-hero performance',level==='supported'?w.peerAdjustment:null],['Meta evidence confidence (%)',w.metaConfidence*100],['Population context',w.base-50],['Personal outcomes',w.results],['Recent direction',w.recentAdjustment],['Uncertainty',-w.uncertainty]]){const row=node('div','','score-line');row.append(node('span',label),node('strong',value===null?'Pending':(value>=0?'+':'')+fmt(value)));calculation.append(row);}
 if(ranked){
  const reason=competitivePoints?signed(competitivePoints)+' points in the '+(role==='support'?'support ranking score':'close-pick index')+'.'
   :ranked.sample<=20?'The extra adjustment grows after 20 games and 2 h 40 min of Competitive playtime on this hero.'
   :level!=='supported'?'The extra adjustment needs a supported peer comparison.'
   :ranked.points?'The peer assessment limits the extra adjustment.'
   :'The available record is too close to even to adjust the ranking.';
  calculation.append(node('p','Competitive record · '+percent(ranked.rate)+' in '+fmt(ranked.games)+' '+(ranked.games===1?'game':'games')+'. '+reason));
 }
 if(level==='supported'){
  calculation.append(node('strong','Points from each measured stat'));
  for(const metric of a.rows.filter(row=>Number.isFinite(row.rankingPoints))){
   const row=node('div','','score-line');
   row.append(node('span',metric.label),node('strong',(metric.rankingPoints>0?'+':'')+fmt(metric.rankingPoints)));
   calculation.append(row);
  }
 }
 calculation.append(node('p','The index starts at 50 and '+(role==='support'?'breaks ties after the support ranking score':'settles close positions after comparing the evidence and role performance')+'. Lower confidence reduces the index. Index '+fmt(w.total+(role==='support'?0:competitivePoints))+'.'));box.append(calculation);return box;
}

function infoPopover(label,content,hero=null,heading=null){
  const info=node('details','',hero?'info-popover hero-stats-entry':'info-popover');
  const trigger=node('summary',hero?'':'ⓘ '+label);
  if(hero){
    trigger.id='stats-portrait-'+hero.key;
    trigger.setAttribute('aria-label',label);
    trigger.setAttribute('aria-haspopup','dialog');
    const copy=node('span','','hero-stats-title');
    copy.append(node('span',heading?.name||hero.name,'pick-name'),node('span','Full stats','hero-stats-action'));
    const art=node('span','','hero-stats-art');art.setAttribute('aria-hidden','true');art.append(portrait(hero));
    trigger.append(copy,art);
  }
  const body=node('div','','info-content');body.append(content);
  info.append(trigger,body);

  return info;
}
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
