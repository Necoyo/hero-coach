const test = require('node:test');
const assert = require('node:assert/strict');
const {combineRates,extract,abilityPeerKey} = require('../assets/js/00-peer-profiles.js');

test('ability protection counters remain separate from scoreboard mitigation and rankings', () => {
  const raw={hero_specific:{overhealth_created_avg_per_10_min:900,damage_blocked:1500,sound_barrier_damage_mitigated:6000}};
  const played=sample('quickplay',1200,raw);
  assert.deepEqual(combineRates([played]).metrics,{});
  assert.deepEqual(combineRates([played],{includeContext:true}).metrics,{
    'context:overhealth_created_avg_per_10_min':900,
    'context:damage_blocked_avg_per_10_min':750,
    'context:sound_barrier_damage_mitigated_avg_per_10_min':3000,
  });
});

function sample(mode, seconds, raw, summary) {
  return {mode, seconds, raw: {game: {time_played: seconds}, ...raw}, summary};
}

test('the collector publishes ability benchmark inputs only in the observed modes', () => {
  const hero='sigma';
  const block=(seconds,values)=>[{category:'game',stats:[{key:'time_played',value:seconds},{key:'games_played',value:6}]},
    {category:'hero_specific',stats:Object.entries(values).map(([key,value])=>({key,value}))}];
  const payload={
    summary:{competitive:{pc:{season:25,tank:{division:'platinum'}}}},
    stats:{pc:{
      quickplay:{career_stats:{[hero]:block(2000,{overhealth_created_avg_per_10_min:900})}},
      competitive:{career_stats:{[hero]:block(2800,{players_protected_avg_per_10_min:0})}}
    }}
  };
  for(const [mode,value] of [['quickplay',0],['competitive',7]]){
    payload.stats.pc[mode].career_stats[hero].push({category:'average',stats:[{key:'deaths_avg_per_10_min',value}]});
  }
  const tank=extract(payload,'Peer-1234','pc',hero,'tank');
  assert.equal(tank.metrics['core:quickplay:deaths'],0);
  assert.equal(tank.metrics['core:competitive:deaths'],7);
  assert.equal(tank.metrics['core:competitive:damage'],undefined);
  const protection='utility:players_protected_avg_per_10_min';
  assert.equal(tank.metrics[abilityPeerKey({key:protection,mode:'competitive'},'tank')],0);
  assert.equal(tank.metrics[abilityPeerKey({key:protection,mode:'quickplay'},'tank')],undefined);
  assert.equal(tank.metrics[abilityPeerKey({key:protection,mode:null},'tank')],undefined);
  const dps=extract(payload,'Peer-1234','pc',hero,'damage');
  assert.ok(Object.keys(dps.metrics).every(key=>!key.startsWith('tank-protection:')));
  const support=extract(payload,'Peer-1234','pc',hero,'support');
  assert.equal(support.metrics[abilityPeerKey({key:protection,mode:'competitive'},'support')],0);
  assert.equal(support.metrics[abilityPeerKey({key:protection,mode:null},'support')],undefined);
  const overhealth='context:overhealth_created_avg_per_10_min';
  assert.equal(support.metrics[abilityPeerKey({key:overhealth,mode:'quickplay'},'support')],900);
});

test('a short observed mode cannot stand in for the whole career', () => {
  const comp = sample('competitive', 600, {average: {healing_done_avg_per_10_min: 9000}});
  const qp = sample('quickplay', 5400, {});
  const sparse = combineRates([comp, qp]);
  assert.equal(sparse.metrics.healing, undefined);
  assert.equal(sparse.modeMetrics.competitive.healing, 9000);
  const covered = combineRates([comp, {...qp, summary: {average: {healing: 6000}}}]);
  assert.equal(covered.metrics.healing, 6300);
});

test('real alternate fields are available as context without replacing missing core metrics', () => {
  const raw={average:{all_damage_done_avg_per_10_min:5401},assists:{offensive_assists:12},
    hero_specific:{damage_deflected:1500,damage_reflected_avg_per_10_min:800}};
  const played=sample('quickplay',1200,raw);
  assert.deepEqual(combineRates([played]).metrics,{});
  assert.deepEqual(combineRates([played],{includeContext:true}).metrics,{
    'context:all_damage_done_avg_per_10_min':5401,
    'context:offensive_assists_avg_per_10_min':6,
    'context:damage_deflected_avg_per_10_min':800
  });
});

test('matching rates and totals produce the same per-ten result, including zero', () => {
  const reported = sample('quickplay', 1200, {average: {hero_damage_done_avg_per_10_min: 5000, deaths_avg_per_10_min: 0}});
  const totals = sample('quickplay', 1200, {combat: {hero_damage_done: 10000, deaths: 0}});
  assert.deepEqual(combineRates([reported]).metrics, combineRates([totals]).metrics);
  const allDamage = sample('quickplay', 1200, {combat: {all_damage_done: 18000}}, {average: {damage: 9000}});
  assert.equal(combineRates([allDamage]).metrics.damage, undefined);
});

test('hero abilities keep one canonical value and their own reporting coverage', () => {
  const sampleA=sample('quickplay', 600, {hero_specific: {players_resurrected_avg_per_10_min: 2, resurrects_avg_per_10_min: 3}});
  const sampleB=sample('competitive', 600, {hero_specific: {successful_resurrections_avg_per_10_min: 0, ultimates_negated_avg_per_10_min: 1}});
  const {metrics}=combineRates([sampleA,sampleB]);
  assert.equal(metrics['utility:players_resurrected_avg_per_10_min'],1);
  assert.equal(metrics['utility:ultimates_negated_avg_per_10_min'],1);
  assert.equal(Object.keys(metrics).length,2);
});

test('knockback kills use the reported rate in the game section', () => {
  const quickplay=sample('quickplay',1200,{game:{time_played:1200,knockback_kills:20,knockback_kills_avg_per_10_min:4}});
  const competitive=sample('competitive',600,{game:{time_played:600,knockback_kills_avg_per_10_min:1}});
  assert.equal(combineRates([quickplay,competitive]).metrics['utility:knockback_kills_avg_per_10_min'],3);
});
test('tank collection uses sparse exact cohorts and leaves room for broad discovery', () => {
  const {tankQueue}=require('../scripts/collect-references.cjs');
  const now=Date.now();
  const candidate=(id,hero,division,season,platform='pc',at=now)=>({id,tankHints:{first:{platform,hero,division,season,at}}});
  const eligible=[
    candidate('well-covered','reinhardt','diamond',25),
    candidate('different-season','reinhardt','diamond',26),
    candidate('sparse','ramattra','diamond',25),
    candidate('console','reinhardt','diamond',25,'console'),
    candidate('old','orisa','gold',25,'pc',now-30*86400000),
    {id:'broad'}
  ];
  const counts={pc:[{role:'tank',hero:'reinhardt',division:'diamond',season:25,core:27},{role:'tank',hero:'ramattra',division:'diamond',season:25,core:4}],console:[]};
  const {queue,targeted}=tankQueue(eligible,counts,5,now);
  assert.equal(targeted,3);
  assert.deepEqual(queue.slice(0,3).map(e=>e.id),['different-season','console','sparse']);
  assert.ok(queue.slice(3).some(e=>e.id==='well-covered'));
  counts.pc[0].core=1000;
  assert.equal(tankQueue([eligible[0]],counts,5,now).targeted,1,'a large cohort can still grow');
  assert.equal(tankQueue([eligible[0]],counts,5,now,()=>true).targeted,0,'fresh retained measurements defer rechecks to the general queue');
  const differentHero={...eligible[0],tankHints:{first:eligible[0].tankHints.first,second:eligible[2].tankHints.first}};
  assert.equal(tankQueue([differentHero],counts,5,now,(_entry,hint)=>hint.hero==='reinhardt').targeted,1,'an existing sample on one hero does not block a gap on another');
});

test('public Tank name lookups prefer unresolved leads from sparse hero and rank cohorts', () => {
  const {targetedTankNames}=require('../scripts/collect-references.cjs');
  const now=Date.now();
  const hint=(hero,division)=>({platform:'pc',hero,division,at:now});
  const names=[
    ['covered',{atlasHints:{a:{one:hint('reinhardt','diamond')}}}],
    ['resolved',{atlasHints:{a:{one:hint('ramattra','diamond')}},matchedAvatars:{a:now}}],
    ['sparse',{atlasHints:{a:{one:hint('ramattra','diamond')}}}],
    ['adjacent',{atlasHints:{a:{one:hint('ramattra','emerald')}}}]
  ];
  const counts={pc:[
    {role:'tank',hero:'reinhardt',division:'diamond',season:25,core:27},
    {role:'tank',hero:'ramattra',division:'diamond',season:25,core:4},
    {role:'tank',hero:'ramattra',division:'emerald',season:25,core:14}
  ],console:[]};
  assert.deepEqual(targetedTankNames(names,counts,now,2).map(([name])=>name),['sparse','adjacent']);
});

test('rolling measurements preserve peer exclusion and drop expired rows', () => {
  const {capRows,cacheRows,groupSummary,replaceMeasurements}=require('../scripts/collect-references.cjs');
  const {peerGroup}=require('../assets/js/00-peer-profiles.js');
  const now=Date.now();
  const name='TankSample';
  const row={tag:name+'-1234',displayName:name,platform:'pc',hero:'reinhardt',role:'tank',division:'diamond',season:25,n:20,time:14000,at:now,metrics:{damage:9500,deaths:5,mitigation:10000}};
  const others=['PublicOne','PublicTwo','PublicThree','PublicFour','PublicFive']
    .map(displayName=>({...row,tag:displayName+'-1234',displayName}))
    .filter(r=>peerGroup(r.displayName)!==peerGroup(name));
  const first=capRows([row,...others],now),restored=cacheRows(first);
  assert.equal(restored.length,first.length);
  assert.ok(restored.every(r=>!('tag' in r)&&!('displayName' in r)));
  const partition=peerGroup(name);
  assert.deepEqual(groupSummary(restored,'pc',partition).groups,groupSummary(first,'pc',partition).groups);
  assert.equal(groupSummary(restored,'pc',partition).groups['reinhardt|diamond|25'].n,others.length);
  assert.equal(capRows([...restored,row],now).length,restored.length);
  assert.equal(capRows(restored,now+8*86400000).length,restored.length);
  assert.equal(capRows(restored,now+22*86400000).length,0);
  const stored=cacheRows([row]);
  const next={...row,season:26};
  const updated=replaceMeasurements(stored,[next],stored[0].playerHash);
  assert.deepEqual(capRows(updated,now).map(r=>r.season),[25,26]);
  const sameSeason={...row,division:'master',at:now+1};
  const revised=replaceMeasurements(updated,[sameSeason],stored[0].playerHash);
  assert.deepEqual(capRows(revised,now+1).map(r=>[r.season,r.division]),[[26,'diamond'],[25,'master']]);
  assert.deepEqual(replaceMeasurements(revised,[],stored[0].playerHash),[]);
  const large=Array.from({length:1650},(_,i)=>({...row,tag:'Independent-'+(10000+i),displayName:'Independent'+i}));
  assert.equal(capRows(large,now).length,1650);
});
