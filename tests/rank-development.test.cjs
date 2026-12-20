const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function dashboard() {
  const context = vm.createContext({localStorage:{getItem:()=>null}, URLSearchParams, AbortController});
  const dir = path.join(__dirname, '../assets/js');
  for (const file of fs.readdirSync(dir).filter(name=>/^0[0-6]-/.test(name)).sort()) {
    vm.runInContext(fs.readFileSync(path.join(dir,file),'utf8'),context);
  }
  return code=>vm.runInContext(code,context);
}

test('automatic profile selection tolerates small playtime differences when the game count advances', () => {
  const run=dashboard();
  run(`const advances=(games,seconds)=>advancesProfileCounters(
    {games_played:100,time_played:60000},{games_played:games,time_played:seconds}
  )`);
  assert.equal(run('advances(101,59998)'),true);
  assert.equal(run('advances(101,59995)'),true);
  assert.equal(run('advances(101,59994)'),false);
  assert.equal(run('advances(100,60001)'),true);
  assert.equal(run('advances(100,60000)'),false);
  assert.equal(run('advances(100,59998)'),false);
  assert.equal(run('advances(99,60600)'),false);
  assert.equal(run('advances(101,null)'),false);
});

test('refresh keeps the displayed totals until both profile sources have been compared', async () => {
  const run=dashboard();
  run(`
    const stats=(games,seconds)=>({general:{games_played:games,time_played:seconds},heroes:{}});
    data={
      competitive:{stats:stats(17,11541),source:'OverFast'},
      quickplay:{stats:stats(4013,1913900),source:'OverFast'}
    };
    const payload={modes:{competitive:stats(16,11541),quickplay:stats(4012,1913902)},career:{},profile:{username:'Necoy'}};
    let comparingQuickPlay, finishQuickPlay;
    const comparisonStarted=new Promise(resolve=>{comparingQuickPlay=resolve});
    const quickPlayResponse=new Promise(resolve=>{finishQuickPlay=resolve});
    adaptEU=()=>payload;
    notice=()=>{};
    request=async url=>{
      if(url===euURL())return payload;
      if(url.endsWith('/summary'))return payload.profile;
      if(url===endpoint('competitive'))return stats(17,11541);
      comparingQuickPlay();
      return quickPlayResponse;
    };
    const completed=loadPersonal(generation);
  `);
  await run('comparisonStarted');
  assert.equal(run('combinedGeneral().games_played'),4030);
  run('finishQuickPlay(stats(4014,1914500))');
  await run('completed');
  assert.equal(run('combinedGeneral().games_played'),4031);
  assert.equal(run('data.quickplay.source'),'OverFast');
});

test('switching profiles cancels startup and ignores a late response from the previous profile', async () => {
  const run=dashboard();
  run(`
    const controls=new Map(), pending=new Map();
    globalThis.document={getElementById(id){
      if(!controls.has(id))controls.set(id,{});
      return controls.get(id);
    }};
    globalThis.setAccount=next=>{generation++;account=next;data={};career={};errors={};profile=null;};
    globalThis.render=()=>{};
    notice=renderAdvice=captureProgress=persist=queueReferences=()=>{};
    loadCatalog=loadAllMeta=loadKits=async()=>{};
    profileProvider='eu';
    const payload=(name,games_played)=>({
      modes:{quickplay:{general:{games_played},heroes:{}}},
      career:{},profile:{username:name}
    });
    adaptEU=value=>value;
    request=(url,signal)=>new Promise(resolve=>pending.set(account.player,{resolve,signal}));
    const first=refresh();
    const second=refresh({nextAccount:{player:'Myaaw-2156',platform:'pc',region:'europe'}});
  `);
  assert.equal(run("pending.get('Necoy-2548').signal.aborted"),true);
  assert.equal(run("pending.get('Myaaw-2156').signal.aborted"),false);
  run("pending.get('Necoy-2548').resolve(payload('Necoy',4030))");
  await run('first');
  assert.equal(run('busy'),true);
  assert.equal(run('combinedGeneral()'),null);
  assert.equal(run("byId('profileProvider').disabled"),true);
  run("pending.get('Myaaw-2156').resolve(payload('Myaaw',821))");
  await run('second');
  assert.equal(run('busy'),false);
  assert.equal(run('profile.username'),'Myaaw');
  assert.equal(run('combinedGeneral().games_played'),821);
});

test('unknown roles use Platinum comparisons and Masters practice regardless of Open Queue and other role ranks', () => {
  const run=dashboard();
  run("profile={competitive:{pc:{damage:{division:'gold',tier:2},open:{division:'diamond',tier:3}},console:{tank:{division:'silver',tier:1}}}}");
  assert.equal(run("developmentDivision('damage')"), 'platinum');
  assert.equal(run("developmentDivision('support')"), 'master');
  for(const role of ['support','tank']){
    assert.equal(run(`benchmarkRank(profile,'pc','${role}').division`), 'platinum');
    assert.equal(run(`benchmarkRank(profile,'pc','${role}').source`), 'default');
    assert.equal(run(`roleRank('${role}')`), 'platinum');
    assert.equal(run(`roleRankLabel('${role}')`), 'Rank unknown');
  }
  assert.equal(run("benchmarkRank(profile,'pc','damage').division"), 'gold');
  assert.equal(run("benchmarkRank(profile,'console','tank').division"), 'silver');
  run("profile.competitive.pc.tank={division:'emerald',tier:4}");
  assert.equal(run("benchmarkRank(profile,'pc','tank').division"), 'emerald');
  assert.equal(run("developmentDivision('tank')"), 'diamond');
  run("profile.competitive.pc.damage.division='grandmaster'");
  assert.equal(run("developmentDivision('damage')"), 'champion');
  assert.equal(run("goalFor('damage')"), 'grandmaster');
});

test('missing placements can be merged within a season and never carried into the next', () => {
  const run=dashboard();
  run("const old={competitive:{pc:{season:25,roles:{damage:{division:'gold'}}}}}; const next=season=>({competitive:{pc:{season,support:{division:'silver'}}}})");
  assert.equal(run("competitiveRankSet(mergeRankSummary(old,next(25),'pc'),'pc').roles.damage.division"), 'gold');
  assert.equal(run("competitiveRankSet(mergeRankSummary(old,next(26),'pc'),'pc').roles.damage"),undefined);
  assert.equal(run("competitiveRankSet(mergeRankSummary(next(26),old,'pc'),'pc').season"),26);
});

test('the practice view checks the hero target, season, personal value and metric sample', () => {
  const run=dashboard();
  run(`node=(tag,text='')=>({tag,text,children:[],append(...items){this.children.push(...items)},setAttribute(){}});
    infoPopover=(label,content)=>JSON.stringify(content);const h={key:'moira',role:'support',name:'Moira'};
    profile={competitive:{pc:{season:25,support:{division:'gold'}}}};
    const r={own:{season:25},target:{division:'platinum',metrics:{healing:{n:5,median:8123},deaths:{n:4,median:99},damage:{n:20,median:4321}}}};
    referenceResult=()=>r; personalRates=()=>({healing:0,deaths:3});`);
  let result=run('developmentPanel(h)');
  assert.match(result,/8,123/);
  assert.doesNotMatch(result,/4,321|Deaths/);
  run('r.own.season=24');
  assert.match(run('developmentPanel(h)'),/No matching Platinum benchmark/);
  run("r.own.season=25;goalRanks.support='diamond'");
  assert.match(run('developmentPanel(h)'),/No matching Diamond benchmark/);
});

test('every measured core stat is present in the explanation for its role', () => {
  const run=dashboard();
  run(`personalSamples=()=>[{mode:'quickplay',seconds:1200,summary:{average:{eliminations:14}}}];
    const a={rows:[{key:'elims',baseline:12,n:9,points:0.2}]};`);
  for (const role of ['support','damage','tank']) assert.ok(run("comparisonRows({role:'"+role+"'},a).some(r=>r.key==='elims'&&r.scored)"));
});

test('real elimination rates reach the comparison table for all roles', () => {
  const run=dashboard();
  run(`
    const heroStats=Object.fromEntries(['mizuki','reinhardt','torbjorn','mercy','sigma'].map(key=>[key,{time_played:1200}]));
    data={quickplay:{source:'OWAPI.EU',stats:{heroes:heroStats}}};
    career={quickplay:{source:'OWAPI.EU',stats:{
      mizuki:{game:{time_played:1200},average:{eliminations_avg_per_10_min:11.08}},
      reinhardt:{game:{time_played:1200},combat:{eliminations:28}},
      torbjorn:{game:{time_played:1200},combat:{eliminations:32}},
      mercy:{game:{time_played:1200},combat:{eliminations:0}}
    }}};
    const eliminations=(key,role)=>comparisonRows({key,role},{
      rows:[],group:{metrics:{elims:{n:17111,average:10.3,source:'counterwatch'}}}
    }).find(row=>row.key==='elims');
  `);
  assert.equal(run("eliminations('mizuki','support').value"),11.08);
  assert.equal(run("eliminations('reinhardt','tank').value"),14);
  assert.equal(run("eliminations('torbjorn','damage').value"),16);
  assert.equal(run("eliminations('mercy','support').value"),0);
  assert.equal(run("eliminations('sigma','tank').value"),null);
  assert.equal(run("eliminations('mizuki','support').baseline"),null,'a ranked average cannot grade Quick Play');
});

test('missing Competitive details do not erase a substantial Quick Play record', () => {
  const run=dashboard();
  run(`
    const hero={key:'moira',role:'support',name:'Moira'};
    const at=Date.now();
    const source=(games_played,time_played)=>({source:'OverFast',at,stats:{heroes:{
      moira:{games_played,games_won:Math.floor(games_played/2),time_played}
    }}});
    data={quickplay:source(500,250000),competitive:source(12,7000)};
    const details=(time_played)=>({source:'OverFast',at,stats:{moira:{
      game:{time_played,knockback_kills_avg_per_10_min:4},
      average:{healing_done_avg_per_10_min:8100,hero_damage_done_avg_per_10_min:7000,
        deaths_avg_per_10_min:5,eliminations_avg_per_10_min:18,assists_avg_per_10_min:11,final_blows_avg_per_10_min:6}
    }}});
    career={quickplay:details(250000),competitive:details(7000)};
    const benchmark=(average)=>({average,n:17000,source:'counterwatch'});
    referenceCache[referenceKey(hero.key)]={version:2,state:'ready',at,own:{},current:{
      division:'platinum',scope:'target-rank',source:'counterwatch',matches:17000,
      careerMetrics:Object.fromEntries(Object.entries({healing:8000,damage:6500,deaths:6,elims:15,assists:10})
        .map(([k,median])=>[k,{median,n:100,q25:.8*median,q75:1.2*median}])),
      metrics:{healing:benchmark(8000),damage:benchmark(6500),deaths:benchmark(6),
        elims:benchmark(15),assists:benchmark(10),'utility:knockback_kills_avg_per_10_min':benchmark(2)}
    }};
    const full=performanceAssessment(hero).confidence;
    delete career.competitive;
    careerErrors.competitive='Source unavailable';
    const partial=performanceAssessment(hero);
  `);
  assert.equal(run("adviceEvidence(hero).level"),'supported');
  assert.ok(run('partial.confidence > 0 && partial.confidence < full'));
  assert.match(run('partial.reason'),/97% of playtime has matching profile details/);
  assert.equal(run("comparisonRows(hero,partial).find(row=>row.key==='utility:knockback_kills_avg_per_10_min').value"),4);
  assert.equal(run("partial.rows.some(row=>row.key==='utility:knockback_kills_avg_per_10_min')"),false);
  run('delete career.quickplay');
  assert.equal(run("performanceAssessment(hero).state"),'unavailable');
});

test('one Quick Play game shows real hero rates and specific guidance without settling the pick', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const hero={key:'reinhardt',name:'Reinhardt',role:'tank'};
    recentMetricTrend=()=>({score:0});
    node=(tag,text='',cls='')=>({tag,text,className:cls,children:[],append(...items){this.children.push(...items)},setAttribute(){}});
    profile={competitive:{pc:{season:25,tank:{division:'diamond'}}}};
    const counters=(n,w,t)=>({games_played:n,games_won:w,time_played:t});
    const setSample=(n,w,t,damage,deaths)=>{
      data={quickplay:{at:Date.now(),source:'OWAPI.EU',stats:{heroes:{reinhardt:counters(n,w,t)}}}};
      career.quickplay={source:'OWAPI.EU',stats:{reinhardt:{game:{time_played:t},combat:{hero_damage_done:damage,deaths}}}};
    };
    const peers={n:40,median:9000,q25:6000,q75:11000},deaths={n:40,median:6,q25:3,q75:8};
    referenceCache[referenceKey(hero.key)]={state:'ready',version:2,at:Date.now(),benchmark:{division:'diamond'},own:{division:'diamond',season:25},
      current:{scope:'same-rank',division:'diamond',n:40,metrics:{damage:peers,deaths}}};
    setSample(0,0,45,300,0);
    const swap={assessment:performanceAssessment(hero),damage:comparisonRows(hero).find(row=>row.key==='damage')};
    setSample(1,1,480,4050,3);
    candidates=()=>[{hero,stats:combinedHero(hero.key),fit:{eligible:true}}];
    const first={evidence:adviceEvidence(hero),rows:comparisonRows(hero),rank:roleRanking('tank')[0],focus:coachingReport(hero).focus.label,table:JSON.stringify(comparisonTable(hero))};
    setSample(2,1,960,9250,7);
    const second={evidence:adviceEvidence(hero),rows:comparisonRows(hero)};
    return {swap,first,second};
  })()`);
  assert.equal(result.swap.damage.value,4000);
  assert.equal(result.swap.damage.baseline,9000);
  assert.equal(result.swap.damage.scored,false);
  assert.equal(result.swap.assessment.confidence,0);
  assert.equal(result.first.evidence.label,'Early sample');
  assert.match(result.first.evidence.action,/4 more games and 22 more minutes/);
  assert.equal(result.first.rows.find(row=>row.key==='damage').value,5062.5);
  assert.equal(result.first.rows.find(row=>row.key==='damage').baseline,9000);
  assert.equal(result.first.rank.group,0);
  assert.equal(result.first.rank.parts.peerAdjustment,0);
  assert.equal(result.first.focus,'Build a steadier sample');
  assert.match(result.first.table,/Early sample · Observed gaps are tentative/);
  assert.match(result.first.table,/metric-tentative/);
  assert.match(result.first.table,/Below peer median/);
  assert.match(result.first.table,/Fewer deaths/);
  assert.doesNotMatch(result.first.table,/metric-lower|metric-favourable/);
  assert.match(result.second.evidence.action,/3 more games and 14 more minutes/);
  assert.equal(result.second.rows.find(row=>row.key==='damage').value,5781.25);
});

test('missing win counters preserve hero playtime and do not become losses', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const partial=sourceSummary({game:{games_played:1,time_played:55},combat:{hero_damage_done:600}},{},true);
    return {
      partial, combined:combineStats([partial,{games_played:2,games_won:1,time_played:850}]),
      display:heroPlaytime(partial.time_played), guidance:earlySample(partial).action
    };
  })()`);
  assert.equal(result.partial.games_played,1);
  assert.equal(result.partial.games_won,null);
  assert.equal(result.partial.total.damage,600);
  assert.equal(result.combined.games_played,3);
  assert.equal(result.combined.winrate,null);
  assert.equal(result.display,'55 sec');
  assert.match(result.guidance,/4 more games/);
});

test('a rank change during reference loading schedules a fresh comparison immediately', async () => {
  const run=dashboard();
  run(`globalThis.location={};let finish;let calls=0;
    render=()=>{};referenceSubject=()=>null;
    browserReferences.collect=async()=>{calls++;if(calls===1)await new Promise(r=>finish=r);return {state:'ready',at:Date.now(),heroes:{}}};
    profile={competitive:{pc:{season:25,support:{division:'gold'}}}};`);
  const first=run('loadReference()');
  run("profile.competitive.pc.support.division='platinum'");
  await run('loadReference()');
  run('finish()');await first;
  assert.equal(run('calls'),2);
  await run('loadReference()');
  assert.equal(run('calls'),2);
});

test('four independent strengths outrank two comparable strengths in the actual top three', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const heroes=['two','four','neutral','weak'].map(key=>({key,name:key,role:'support'}));
    profile={competitive:{pc:{season:25,support:{division:'gold'}}}};
    const metrics=Object.fromEntries(['healing','damage','assists','deaths','finals','elims'].map(k=>[k,{n:40,median:10,q25:6,q75:14}]));
    const group={division:'gold',scope:'same-rank',metrics,n:40};
    for(const h of heroes)referenceCache[referenceKey(h.key)]={version:2,state:'ready',at:Date.now(),own:{division:'gold',season:25},benchmark:{division:'gold'},current:group};
    const stats={games_played:100,time_played:90000,games_won:50};combinedHero=()=>stats;
    personalRates=h=>({healing:10,damage:10,deaths:10,assists:10,finals:10,elims:10,...({
     four:{healing:14,damage:14,assists:14,deaths:6},two:{healing:16.125,deaths:3.875},weak:{healing:6,deaths:14}
    }[h.key]||{})});
    candidates=()=>heroes.map(hero=>({hero,stats,fit:{eligible:true}}));
    adviceEvidence=()=>({level:'supported'});
    scoreParts=i=>{
      const assessment=performanceAssessment(i.hero);
      return {assessment,total:i.hero.key==='four'?48:52,peerAdjustment:assessment.score};
    };
    return {order:recommendations('support').map(i=>i.hero.key),counts:heroes.map(h=>performanceAssessment(h).areas.length)};
  })()`);
  assert.deepEqual([...result.counts],[2,4,0,0]);
  assert.deepEqual([...result.order],['four','two','neutral']);
});

test('correlated counters share an area and low contribution prevents survival credit', () => {
  const run=dashboard();
  const areas=run(`performanceAreas(['finals','elims','utility:a','utility:b','deaths'].map(key=>({key,n:25,weight:.1,effect:.6,difference:3,baseline:9})),false).filter(area=>area.balance>0).map(area=>area.name)`);
  assert.deepEqual([...areas],['Finishing','Hero utility']);
});

test('support overlap earns one breadth bonus and light metrics have a smaller bonus', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const row=(key,weight)=>({key,weight,n:30,effect:.6,difference:3,baseline:9});
    const support=performanceAreas([
      row('healing',.25),row('damage',.15),row('finals',.065),row('elims',.065),
      row('assists',.1),row('utility:a',.075),row('utility:b',.075)
    ],true,'support');
    const tankUtility=performanceAreas([row('utility:a',.08)],true,'tank')[0];
    return {support,tankUtility};
  })()`);
  assert.deepEqual(Array.from(result.support,area=>area.name),['Healing','Offensive pressure','Team utility']);
  assert.ok(Math.abs(result.support[1].balance-1.15)<1e-10);
  assert.ok(Math.abs(result.support[2].balance-result.support[0].balance)<1e-10);
  assert.equal(result.tankUtility.balance,.4);
});

test('close Tank picks use comparable survival and damage before the general index', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const row=(key,effect,points,n=30)=>({key,effect,points,n,baseline:8,difference:effect*8});
    const assessment=(damage,deaths,mitigation,scope='same-rank')=>({
      scope,areaBalance:.3,confidence:.6,rows:[damage,deaths,mitigation].filter(Boolean)
    });
    const stats={games_played:50,games_won:25,time_played:30000};
    const entries={
      steady:{total:50,assessment:assessment(row('damage',.1,.2),row('deaths',.1,.2))},
      protected:{total:49,assessment:assessment(row('damage',.1,.2),row('deaths',.1,.2),row('mitigation',.5,.7))},
      exposed:{total:60,assessment:assessment(row('damage',.5,1.3),row('deaths',-.7,-1))},
      stalled:{total:59,assessment:assessment(row('damage',-.7,-1),row('deaths',.5,0))},
      thin:{total:65,assessment:assessment(row('damage',1,1.5,3),row('deaths',1,1.5,3))},
      broad:{total:64,assessment:assessment(row('damage',1,1.5),row('deaths',1,1.5),null,'mixed-rank')}
    };
    candidates=()=>Object.keys(entries).map(key=>({hero:{key,name:key,role:'tank'},stats,fit:{eligible:true}}));
    adviceEvidence=()=>({level:'supported'});
    scoreParts=item=>entries[item.hero.key];
    const order=roleRanking('tank').map(item=>item.hero.key);
    const top=recommendations('tank');
    return {order,close:top[2].closeAlternative};
  })()`);
  assert.deepEqual([...result.order],['protected','steady','stalled','exposed','thin','broad']);
  assert.equal(result.close,undefined);
});

test('Less Aim changes main order across roles without overriding strong results or boosting a clear gap', () => {
  for (const [role,primary] of [['support','healing'],['damage','damage'],['tank','damage']]) {
    const run=dashboard();
    const result=run(`(()=>{
      const sample={games_played:50,games_won:25,time_played:30000};
      const gap={key:'${primary}',weight:.24,n:50,effect:-.85,difference:-3000,baseline:8000};
      const entry=(aim,areaBalance,effect,level='supported',rows=[],confidence=.6)=>({
        aim,level,total:50,assessment:{areaBalance,effect,rankingScore:12*effect,rows,confidence,scope:'same-rank'}
      });
      const entries={
        exceptional:entry(-3,3.5,.65),
        precise:entry(-2,1.5,.25),
        forgiving:entry(6,.25,.08),
        weak:entry(6,-1.25,-.45,'supported',[gap]),
        provisionalGap:entry(6,0,-.8,'limited',[gap],.15),
        provisionalFit:entry(4,0,.2,'limited',[],.15),
        early:{...entry(6,1,.7,'limited'),early:true},
        blocked:{...entry(6,1,.7),blocked:true},
        unplayed:entry(6,0,0,'unassessed')
      };
      candidates=()=>Object.entries(entries).map(([key,{blocked}])=>({
        hero:{key,name:key,role:'${role}'},stats:key==='unplayed'?null:key==='early'?{games_played:1,games_won:1,time_played:600}:sample,
        fit:{eligible:!blocked}
      }));
      adviceEvidence=hero=>entries[hero.key];
      scoreParts=item=>entries[item.hero.key];
      const take=()=>recommendations('${role}').map(item=>item.hero.key);
      const off=take();
      personal=true;
      const on=take(), list=roleRanking('${role}');
      personal=false;
      return {off,on,reset:take(),guards:Object.fromEntries(list.map(i=>[i.hero.key,i.aimFit]))};
    })()`);
    assert.deepEqual([...result.off],['exceptional','precise','forgiving']);
    assert.deepEqual([...result.on],['exceptional','forgiving','precise']);
    assert.deepEqual([...result.reset],[...result.off]);
    assert.equal(result.guards.weak.shortfall,true);
    assert.equal(result.guards.provisionalGap.shortfall,true);
    assert.equal(result.guards.provisionalGap.credit,0);
    assert.equal(result.guards.provisionalFit.credit,4);
    assert.equal(result.guards.early,null);
    assert.equal(result.guards.blocked,null);
    assert.equal(result.guards.unplayed,null);
  }
});

test('smaller usable samples can earn tentative placements across roles in both aim modes', () => {
  for(const [role,primary] of [['support','healing'],['damage','damage'],['tank','damage']]){
    const run=dashboard();
    const result=run(`(()=>{
      const weights=performanceWeights({role:'${role}'});
      const sample=(level,aim,confidence,primaryGap,deathGap,options={})=>{
        const row=(key,baseline,gap,weight,n=50)=>({key,baseline,difference:baseline*gap,weight,n,effect:gap*(key==='deaths'?-2.5:2.5)});
        const rows=[row('${primary}',options.baseline||9000,primaryGap,weights['${primary}'],options.peers),
          row('deaths',6,deathGap,weights.deaths),row('finals',8,-.15,weights.finishing)];
        return {level,aim,total:50,usableComparison:level==='limited',assessment:{scope:'same-rank',state:'below',confidence,
          effect:-.4,areaBalance:-2,rows},...options};
      };
      const established=sample('supported',-1,.60,-.39,.12);
      const promising=sample('limited',3,.23,-.27,.09,{baseline:7000});
      const risky=sample('limited',6,.23,-.25,.04);
      const pool={
        strong:{...established,assessment:{...established.assessment,state:'above',areaBalance:2}},
        established,promising,
        equal:sample('limited',6,.22,-.39,.12),
        insufficientPeers:sample('limited',6,.22,-.05,.05,{peers:3}),
        unusable:sample('limited',6,.22,-.05,.05,{usableComparison:false}),
        early:{...promising,early:true},
        blocked:{...promising,blocked:true},
        demanding:sample('limited',-3,.22,-.05,.05),
        risky:{...risky,assessment:{...risky.assessment,severeCore:2}}
      };
      candidates=()=>Object.entries(pool).map(([key,{level,early,blocked}])=>({
        hero:{key,name:key,role:'${role}'},stats:{games_played:early?1:level==='limited'?10:150,
          games_won:1,time_played:early?600:level==='limited'?4800:72000},fit:{eligible:!blocked}
      }));
      adviceEvidence=hero=>pool[hero.key];
      scoreParts=item=>pool[item.hero.key];
      const order=()=>roleRanking('${role}');
      const off=order();
      const pickedOff=recommendations('${role}').find(i=>i.hero.key==='promising');
      personal=true;
      const on=order();
      const pickedOn=recommendations('${role}').find(i=>i.hero.key==='promising');
      const keys=items=>items.map(item=>item.hero.key);
      const moved=items=>items.filter(item=>item.smallerSample).map(item=>[item.hero.key,item.smallerSample.hero,item.smallerSample.key]);
      personal=false;
      return {off:keys(off),on:keys(on),reset:keys(order()),provisional:[pickedOff.provisional,pickedOn.provisional],
        movedOff:moved(off),movedOn:moved(on)};
    })()`);
    assert.deepEqual([...result.off.slice(0,4)],['strong','demanding','promising','established']);
    assert.deepEqual([...result.on.slice(0,3)],['strong','promising','established']);
    assert.deepEqual([...result.provisional],[true,true]);
    assert.deepEqual(Array.from(result.movedOff,row=>Array.from(row)),[['demanding','established',primary],['promising','established',primary]]);
    assert.deepEqual(Array.from(result.movedOn,row=>Array.from(row)),[['promising','established',primary]]);
    assert.deepEqual([...result.reset],[...result.off]);
  }
});

test('one proven main keeps a role viable and repeated gaps guide practice in another role', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const roles=[{role:'support',label:'Support'},{role:'damage',label:'DPS'},{role:'tank',label:'Tank'}];
    const make=(key,role,effect,level='supported',options={})=>({
      hero:{key,role},level,stats:{games_played:options.games||40,time_played:options.time||24000},
      fit:{eligible:!options.risk},usableComparison:options.usable||false,
      parts:{assessment:{effect,confidence:.65,state:effect>.12?'above':effect<-.12?'below':'similar',
        rows:[{key:'deaths',effect:options.deaths||0,baseline:6,difference:options.deaths?-1.5*options.deaths:0}]}}
    });
    const picks={
      support:[make('steady-support','support',.27)],
      damage:[make('usual-dps','damage',-.45),make('strong-dps','damage',.42),make('other-dps','damage',-.5)],
      tank:[make('tank-main','tank',-.31),make('tank-alt','tank',-.56)]
    };
    roles.find(role=>role.role==='tank').picks=[picks.tank[1],picks.tank[0]];
    roleRanking=role=>picks[role];
    const before=profileRoleAdvice(roles);
    picks.damage[1].parts.assessment.rows[0]={key:'deaths',effect:-1,baseline:6,difference:2.4};
    const withHighDeaths=profileRoleAdvice(roles);
    picks.tank=[];
    const practiceDps=profileRoleAdvice(roles);
    picks.support[0]=make('steady-support','support',-.24);
    picks.damage[1]=make('strong-dps','damage',-.4);
    const allBehind=profileRoleAdvice(roles);
    return {
      queue:before.queue.ready.item.hero.key,practice:before.practice.lead.hero.key,
      underPressure:withHighDeaths.queue.role,practiceDps:practiceDps.practice.role,start:allBehind.queue.starting.item.hero.key,
      allBehindReady:allBehind.ready
    };
  })()`);
  assert.equal(result.queue,'strong-dps');
  assert.equal(result.practice,'tank-alt');
  assert.equal(result.underPressure,'support');
  assert.equal(result.practiceDps,'damage');
  assert.equal(result.start,'steady-support');
  assert.equal(result.allBehindReady,false);
});

test('role advice uses thin samples for practice and waits for dependable queue evidence', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const roles=[{role:'support',label:'Support'},{role:'damage',label:'DPS'},{role:'tank',label:'Tank'}];
    const row=(role,games,time,usableComparison=false)=>({hero:{key:role,role},level:'limited',
      early:games<5,usableComparison,stats:{games_played:games,time_played:time},fit:{eligible:true},
      parts:{assessment:{effect:.9,confidence:.12,state:'limited',rows:[]}}});
    const samples={support:[row('support',1,620)],damage:[row('damage',2,1250)],tank:[]};
    roleRanking=role=>samples[role];
    const early=profileRoleAdvice(roles);
    samples.damage=[row('damage',12,6000,true)];
    const tentative=profileRoleAdvice(roles);
    samples.damage=[];
    samples.support=[row('support',150,80000)];
    const pending=profileRoleAdvice(roles);
    return [early,tentative,pending].map(advice=>({queue:advice.queue?.role??null,
      practice:advice.practice.role,hasEstablished:advice.hasEstablished}));
  })()`);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),[
    {queue:null,practice:'damage',hasEstablished:false},
    {queue:null,practice:'damage',hasEstablished:false},
    {queue:null,practice:'support',hasEstablished:false}
  ]);
});

test('strongest role rewards several supported standouts and leaves near ties undecided', () => {
  const run=dashboard();
  const outcomes=run(`(()=>{
    const roles=[{role:'support',label:'Support'},{role:'damage',label:'DPS'},{role:'tank',label:'Tank'}];
    const hero=(key,role,effect,{level='supported',areas=['Output','Survival'],deaths=0}={})=>({
      hero:{key,role},level,stats:{games_played:70,time_played:42000},fit:{eligible:true},usableComparison:true,
      parts:{assessment:{effect,confidence:.6,state:'above',areas,areaBalance:1.1,
        rows:[{key:'deaths',effect:deaths,baseline:5,difference:-2*deaths}]}}
    });
    const samples={
      support:[hero('a','support',.27),hero('b','support',.30)],
      damage:[hero('c','damage',.52),hero('d','damage',.5,{areas:['Output']}),hero('e','damage',.8,{deaths:-1})],
      tank:[hero('f','tank',.72,{level:'limited'}),hero('g','tank',.62,{level:'limited'})]
    };
    roleRanking=role=>samples[role].filter(item=>!ignoredHeroes.has(item.hero.key));
    const marked=()=>profileRoleAdvice(roles).strongest?.role??null;
    const byDepth=marked();
    catalog=samples.support.map(item=>item.hero);
    performanceAssessment=hero=>samples.support.find(item=>item.hero===hero).parts.assessment;
    adviceEvidence=()=>({level:'supported'});
    suitability=()=>({eligible:true});
    ignoredHeroes.add('a');
    const withIgnored=marked();
    ignoredHeroes.clear();
    samples.damage=[hero('c','damage',.28),hero('d','damage',.31)];
    const nearTie=marked();
    samples.damage=[hero('c','damage',.51),hero('d','damage',.49)];
    const clearTieBreaker=marked();
    samples.support.length=1;
    samples.damage.length=1;
    return [byDepth,withIgnored,nearTie,clearTieBreaker,marked()];
  })()`);
  assert.deepEqual(Array.from(outcomes),['support','support',null,'damage',null]);
});

test('support rescue evidence shares credit with healing and preserves the role weight budget', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const saved='utility:players_saved_avg_per_10_min',revived='utility:players_resurrected_avg_per_10_min';
    const boost='utility:damage_amplified_avg_per_10_min';
    const base=performanceWeights({role:'support'});
    const sum=weights=>Object.values(weights).reduce((a,b)=>a+b,0);
    const thin=supportOutputWeights(base,[saved],{[saved]:{n:10}});
    const ample=supportOutputWeights(base,[saved],{[saved]:{n:100}});
    const missing=supportOutputWeights(base,[boost],{[boost]:{n:100}});
    const mercy=performanceWeights({key:'mercy',role:'support'});
    const both=supportOutputWeights(mercy,[saved,revived,boost],{[saved]:{n:120},[revived]:{n:20},[boost]:{n:30}});
    const row=(key,weight)=>({key,weight,n:50,effect:.6,difference:3,baseline:8});
    const areas=performanceAreas([row('healing',both.healing),row(saved,both[saved]),row(revived,both[revived]),row(boost,both[boost])],true,'support');
    return {
      thin:thin[saved],ample:ample[saved],healing:ample.healing,base:base.healing,
      missing,budget:sum(both),previousBudget:mercy.healing+mercy.utility,
      hasBoost:both[boost]>0,confidenceShares:both[saved]>both[revived],
      areas:areas.map(a=>a.name)
    };
  })()`);
  assert.ok(result.thin<result.ample&&result.ample>result.healing&&result.healing>=result.base*.65);
  assert.equal(result.missing.healing,result.base);
  assert.equal(result.missing['utility:damage_amplified_avg_per_10_min'],.15);
  assert.ok(Math.abs(result.budget-result.previousBudget)<1e-8);
  assert.ok(result.hasBoost&&result.confidenceShares);
  assert.deepEqual(Array.from(result.areas),['Ally care','Team utility']);
});

test('the verified roster distinguishes forgiving core mechanics from occasional forgiving abilities', () => {
  const run=dashboard();
  const keys=run("Object.keys(reviewedKits)");
  assert.equal(keys.length,new Set(keys).size);
  for(const key of keys)assert.equal(run(`kitAssessment('${key}').reviewed`),true,key);
  for(const key of ['reinhardt','winston','moira','brigitte','vendetta','mercy'])assert.ok(run(`kitAssessment('${key}').aim`)>=5,key);
  for(const key of ['lucio','sigma','hazard','dmon','symmetra','torbjorn','venture','mei'])assert.ok(run(`kitAssessment('${key}').aim`)>=3,key);
  assert.ok(run("kitAssessment('moira').aim > kitAssessment('lucio').aim"));
  for(const key of ['ramattra','domina','orisa','roadhog','hudson','soldier-76'])assert.ok(run(`kitAssessment('${key}').aim`)<=0,key);
  run("heroKits.mei.abilities[0].description=heroKits.mei.abilities[0].description.replace(/-/g,' ').replace(/\\./g,'!')");
  assert.equal(run("kitAssessment('mei').reviewed"),true);
  run("heroKits.mei.abilities[0].description='Precision sniper rifle.'");
  assert.equal(run("kitAssessment('mei').reviewed"),false);
  assert.equal(run("kitAssessment('mei').aim"),-2);
  run("heroKits.mei.abilities[0].description='Sweeping melee weapon.'");
  assert.equal(run("kitAssessment('mei').aim"),0);
});

test('Less Aim does not reorder zero-credit heroes based on the boost safeguard', () => {
  const run=dashboard();
  const result=run(`(()=>{
    personal=true;
    const gap={key:'damage',weight:.24,n:50,effect:-.85,difference:-3000,baseline:8000};
    const assessment={scope:'target-rank',effect:-.1,confidence:.2,rows:[gap]};
    const sigma=lessAimRanking({assessment,aim:3},2,0,2);
    const mixed=lessAimRanking({assessment:{...assessment,rows:[]},aim:0},2,0,2);
    const ramattra=lessAimRanking({assessment:{...assessment,rows:[]},aim:kitAssessment('ramattra').aim},2,0,2);
    return {sigma,ramattra,tie:compareLessAim(sigma,mixed),sigmaFirst:compareLessAim(sigma,ramattra)<0};
  })()`);
  assert.equal(result.sigma.shortfall,true);
  assert.equal(result.sigma.credit,0);
  assert.ok(result.ramattra.credit<=0);
  assert.equal(result.tie,0);
  assert.equal(result.sigmaFirst,true);
});

test('role priorities and the balance of green, neutral and red areas decide supported picks', () => {
  const run=dashboard();
  for(const [role,heavier,lighter] of [
    ['support','healing','assists'],['damage','damage','utility:example'],['tank','mitigation','utility:example']
  ]){
    const result=run(`(()=>{
      const role='${role}', weights=performanceWeights({role});
      const supported={key:'role strengths',role},extra={key:'extra strength',role};
      const single={key:'one strength',role},mixed={key:'strength and shortfall',role};
      const thin={key:'thin sample',role};
      const row=(key,effect,n=25)=>({key,effect,n,weight:weights[key]??weights.utility,difference:effect*8,baseline:10});
      const stats={
        [supported.key]:[row('${heavier}',.5),row('deaths',.5)],
        [extra.key]:[row('${lighter}',.5),row('deaths',.5)],
        [single.key]:[row('${lighter}',.5),row('deaths',0)],
        [mixed.key]:[row('${lighter}',.5),row('deaths',-.5)],
        [thin.key]:[row('${heavier}',1,5),row('deaths',1,5)]
      };
      const sample={games_played:50,games_won:25,time_played:25000};
      candidates=()=>[mixed,single,extra,supported,thin].map(hero=>({hero:{...hero,name:hero.key},stats:sample,fit:{eligible:true}}));
      adviceEvidence=h=>({level:h.key===thin.key?'limited':'supported'});
      scoreParts=i=>({total:i.hero.key===thin.key?99:50,peerAdjustment:0,
       assessment:{areaBalance:performanceAreas(stats[i.hero.key],true).reduce((sum,area)=>sum+area.balance,0)}});
      const picks=recommendations(role).map(i=>i.hero.key);
      const tied=performanceAreas([row('utility:a',.6),row('utility:b',-.6)],true)[0].balance;
      return {picks,tied};
    })()`);
    assert.deepEqual([...result.picks],['role strengths','extra strength','one strength']);
    assert.equal(result.tied,0);
  }
});

test('support order gives measured gaps priority over breadth while still rewarding distinct strengths', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const sample={games_played:50,games_won:25,time_played:30000};
    const data={
      'broad':{rankingScore:2,areaBalance:3},
      'decisive':{rankingScore:4,areaBalance:.75},
      'balanced':{rankingScore:1.75,areaBalance:1.50},
      'one edge':{rankingScore:1.75,areaBalance:.75},
      'early star':{rankingScore:11,areaBalance:4}
    };
    candidates=()=>Object.keys(data).map(key=>({hero:{key,name:key,role:'support'},stats:sample,fit:{eligible:true}}));
    adviceEvidence=hero=>hero.key==='early star'?{level:'limited',early:true}:{level:'supported'};
    scoreParts=item=>({total:80-data[item.hero.key].rankingScore,assessment:data[item.hero.key]});
    return {
      order:roleRanking('support').map(item=>item.hero.key),
      close:recommendations('support')[2].closeAlternative,
      breadth:supportPeerOrder(data.broad).breadth
    };
  })()`);
  assert.deepEqual(Array.from(result.order),['decisive','broad','balanced','one edge','early star']);
  assert.equal(result.close.name,'one edge');
  assert.equal(result.close.gap,.375);
  assert.equal(result.breadth,1);
});

test('Competitive win rate needs substantial hero playtime and gives bounded, symmetric credit', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const record=(games,wins,seconds=games*600)=>competitiveWinRateEvidence({
      games_played:games,games_won:wins,time_played:seconds
    });
    const assessment={state:'similar',rows:[]},competitive=record(100,60);
    const shortfall={state:'similar',rows:[{key:'deaths',n:30,value:8,baseline:6,difference:2,effect:-.85}]};
    return {
      short:record(10,10).points,swaps:record(100,70,4800).points,even:record(100,50).points,
      good:competitive.points,bad:record(100,40).points,ceiling:record(100,80).points,
      smallEdge:record(40,24).points,
      unconfirmed:competitiveRankingPoints({competitive,assessment},'support',2),
      severe:competitiveRankingPoints({competitive,assessment:shortfall},'support',3),
      below:competitiveRankingPoints({competitive,assessment:{state:'below',rows:[]}},'support',3)
    };
  })()`);
  assert.equal(result.short,0);
  assert.equal(result.swaps,0);
  assert.equal(result.even,0);
  assert.ok(result.good>.15&&result.good<result.ceiling);
  assert.ok(Math.abs(result.good+result.bad)<1e-8);
  assert.equal(result.ceiling,.25);
  assert.ok(result.smallEdge>=0&&result.smallEdge<result.good);
  assert.equal(result.unconfirmed,0);
  assert.equal(result.severe,0);
  assert.equal(result.below,0);
});

test('a substantial Competitive record breaks close peer positions in all roles and both aim modes', () => {
  for(const role of ['support','damage','tank']){
    const run=dashboard();
    const positions=run(`(()=>{
      const sample=(games,wins)=>({games_played:games,games_won:wins,time_played:games*600});
      const inputs={
        decisive:{peer:3.85,modes:[['quickplay',sample(500,250)]]},
        steady:{peer:3,modes:[['quickplay',sample(1000,500)]]},
        ranked:{peer:2.86,modes:[['quickplay',sample(1500,750)],['competitive',sample(100,60)]]},
        'small sample':{peer:2.8,modes:[['quickplay',sample(1500,750)],['competitive',sample(10,10)]]},
        'quick play':{peer:2.2,modes:[['quickplay',sample(120,100)]]}
      };
      catalog=Object.keys(inputs).map(key=>({key,name:key,role:'${role}'}));
      combinedHero=key=>sample(inputs[key].modes.reduce((n,[,stats])=>n+stats.games_played,0),
        inputs[key].modes.reduce((n,[,stats])=>n+stats.games_won,0));
      candidates=()=>catalog.map(hero=>({hero,stats:combinedHero(hero.key),fit:{eligible:true}}));
      adviceEvidence=()=>({level:'supported'});
      const rows=['deaths','damage'].map(key=>({key,n:50,effect:0,weight:.25,points:0,baseline:6,difference:0}));
      performanceAssessment=hero=>({rankingScore:inputs[hero.key].peer,areaBalance:1.2,confidence:.85,scope:'same-rank',state:'similar',effect:.1,rows});
      evidence=key=>inputs[key].modes.map(([mode,stats])=>({mode,stats}));
      metaScoreDetail=()=>({score:50,confidence:.4});
      recentMetricTrend=()=>({score:0});
      kitAssessment=()=>({aim:0});
      const calculate=scoreParts;
      const picks=()=>recommendations('${role}').map(item=>item.hero.key);
      scoreParts=item=>({...calculate(item),competitive:null});
      const before=picks();
      scoreParts=calculate;
      const off=picks(),adjustments=Object.fromEntries(roleRanking('${role}').map(item=>[item.hero.key,item.competitivePoints]));
      personal=true;
      return {before,off,on:picks(),adjustments};
    })()`);
    assert.deepEqual(Array.from(positions.before),['decisive','steady','ranked'],role);
    assert.deepEqual(Array.from(positions.off),['decisive','ranked','steady'],role);
    assert.deepEqual(Array.from(positions.on),Array.from(positions.off),role);
    assert.ok(positions.adjustments.ranked>0,role);
    assert.equal(positions.adjustments['small sample'],0,role);
    assert.equal(positions.adjustments['quick play'],0,role);
  }
});

test('the full role list places neutral above a small red, and serious role deficits lower a pick', () => {
  const run=dashboard();
  for(const [role,primary] of [['support','healing'],['damage','damage'],['tank','damage']]){
    const result=run(`(()=>{
      const role='${role}',primary='${primary}',weights=performanceWeights({role});
      const sample={games_played:60,games_won:30,time_played:36000};
      const names=['strong','steady','tiny red','utility and deaths','deaths only','needs practice','provisional','unranked','hidden'];
      const row=(key,effect,weight=weights[key])=>({key,effect,n:30,weight,difference:effect*8,baseline:10});
      const rates={
        strong:[row(primary,.5),row('deaths',.5)],
        steady:[row(primary,0),row('deaths',0)],
        'tiny red':Array.from({length:10},(_,i)=>row('utility:'+i,i===0?-.3:0,weights.utility/10)),
        'utility and deaths':[row('utility:a',.8,weights.utility),row('deaths',-1)],
        'deaths only':[row('deaths',-1)],
        'needs practice':[row('deaths',-1),row(primary,-1)],
        provisional:[row(primary,1)],
        unranked:[],hidden:[row(primary,1)]
      };
      ignoredHeroes=new Set(['hidden']);
      candidates=()=>names.map(key=>({hero:{key,name:key,role},stats:sample,fit:{eligible:key!=='needs practice'}}));
      adviceEvidence=h=>({level:h.key==='unranked'?'unassessed':h.key==='provisional'?'limited':'supported'});
      scoreParts=i=>{
        const areaBalance=performanceAreas(rates[i.hero.key],true).reduce((sum,area)=>sum+area.balance,0);
        return {total:i.hero.key==='steady'?10:90,assessment:{areaBalance}};
      };
      return {order:roleRanking(role).map(i=>i.hero.key),picks:recommendations(role).map(i=>i.hero.key)};
    })()`);
    assert.deepEqual([...result.order],['strong','steady','tiny red','utility and deaths','deaths only','provisional','needs practice','unranked']);
    assert.deepEqual([...result.picks],['strong','steady','tiny red']);
  }
});

test('fewer games or peers cannot improve otherwise identical rankings in any role', () => {
  const run=dashboard();
  for(const [role,primary] of [['support','healing'],['damage','damage'],['tank','damage']]){
    const result=run(`(()=>{
      const role='${role}',primary='${primary}';
      const keys=['mature','fewer games','fewer peers','provisional veteran','provisional newcomer'];
      const careers=[150,45,150,151,9],references=[40,40,15,8,5];
      const stats=Object.fromEntries(keys.map((key,i)=>[key,{games_played:careers[i],games_won:careers[i]*.4,time_played:careers[i]*500}]));
      profile={competitive:{pc:{[role]:{division:'gold'}}}};
      data={quickplay:{at:Date.now(),source:'OWAPI.EU',stats:{heroes:stats}}};
      const heroes=keys.map((key,i)=>{
        const n=references[i],metrics=Object.fromEntries([primary,'deaths','finals'].map(k=>[k,{n,median:10,q25:6,q75:14}]));
        referenceCache[referenceKey(key)]={version:2,state:'ready',at:Date.now(),own:{division:'gold'},benchmark:{division:'gold'},current:{scope:'same-rank',division:'gold',n,metrics}};
        return {key,name:key,role};
      });
      combinedHero=key=>stats[key];
      personalRates=()=>({[primary]:6,deaths:12,finals:7});
      candidates=()=>heroes.map(hero=>({hero,stats:stats[hero.key],fit:{eligible:true}}));
      evidence=key=>[{mode:'quickplay',stats:stats[key]}];metaScoreDetail=()=>({score:55,confidence:1});
      preference=()=>null;recentMetricTrend=()=>({score:0});
      return roleRanking(role).map(i=>[i.hero.key,i.level,i.parts.peerAdjustment,i.parts.total]);
    })()`);
    const rows=Object.fromEntries([...result].map(([key,...values])=>[key,values]));
    assert.equal(rows.mature[0],'supported');
    assert.ok(rows.mature[1]<0);
    for(const key of ['fewer games','fewer peers']){
      assert.equal(rows[key][1],rows.mature[1]);
      assert.ok(rows[key][2]<rows.mature[2]);
    }
    assert.deepEqual(rows['provisional veteran'].slice(0,2),['limited',0]);
    assert.deepEqual(rows['provisional newcomer'].slice(0,2),['limited',0]);
    assert.ok(result.findIndex(r=>r[0]==='provisional veteran')<result.findIndex(r=>r[0]==='provisional newcomer'));
  }
});

test('proven all-round performance wins a main slot over a higher index with a clear weakness', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const keys=['rounded','uneven','missing','average'];
    const heroes=keys.map(key=>({key,name:key,role:'damage'}));
    const stats={games_played:100,games_won:50,time_played:90000};
    profile={competitive:{pc:{season:25,damage:{division:'gold'}}}};
    data={quickplay:{at:Date.now(),source:'OWAPI.EU',stats:{heroes:Object.fromEntries(keys.map(k=>[k,stats]))}}};
    const own={
      rounded:{damage:13,finals:13,deaths:7},uneven:{damage:20,finals:20,deaths:13},
      missing:{damage:20,deaths:1},average:{damage:10,finals:10,deaths:10}
    };
    const group={scope:'same-rank',division:'gold',n:40,metrics:Object.fromEntries(
      ['damage','finals','deaths'].map(k=>[k,{n:40,median:10,q25:6,q75:14}]))};
    for(const key of keys)referenceCache[referenceKey(key)]={version:2,state:'ready',at:Date.now(),own:{division:'gold',season:25},benchmark:{division:'gold'},current:group};
    combinedHero=()=>stats;personalRates=h=>own[h.key];
    candidates=()=>heroes.map(hero=>({hero,stats,fit:{eligible:true}}));
    metaScoreDetail=()=>({score:50,confidence:1});preference=()=>null;
    recentMetricTrend=()=>({score:0});hoursSignal=()=>({});recentSignal=()=>({});evidence=()=>[];
    const ranking=()=>recommendations('damage').map(p=>p.hero.key);
    const flags=heroes.map(h=>performanceAssessment(h).wellRounded);
    const scores=heroes.map(hero=>mainScore({hero,stats}));
    const initial=ranking();
    const focus=coachingReport(heroes[0]).focus.detail;
    const weak=coachingReport(heroes[1]).focus.label;
    own.uneven.deaths=6;
    const recovered=ranking();
    own.uneven.deaths=13;group.scope='mixed-rank';
    for(const key of keys)referenceCache[referenceKey(key)].broader=group;
    return {flags,scores,initial,recovered,focus,weak,mixed:performanceAssessment(heroes[0]).wellRounded};
  })()`);
  assert.deepEqual([...result.flags],[true,false,false,false]);
  assert.ok(result.scores[1]>result.scores[0]);
  assert.equal(result.initial[0],'rounded');
  assert.equal(result.recovered[0],'uneven');
  assert.match(result.focus,/3 areas/);
  assert.equal(result.weak,'Reduce deaths');
  assert.equal(result.mixed,false);
});

test('missing role output, a thin peer sample or an ability shortfall cannot earn all-round priority', () => {
  const run=dashboard();
  for(const [role,required] of [['support','healing'],['damage','finals'],['tank','mitigation']]){
    const checks=run(`(()=>{
      const weights=performanceWeights({key:'example',role:'${role}'});
      const rows=Object.keys(weights).filter(k=>k!=='utility').map(k=>({key:k==='finishing'?'finals':k,n:15}));
      const strengths=['one','two','three','four'];
      const weak={key:'utility:ability',difference:-4,baseline:8,effect:-.5};
      const evaluate=(set,gaps=[])=>wellRoundedPerformance(weights,set,strengths,gaps);
      return [evaluate(rows),evaluate(rows.filter(r=>r.key!=='${required}')),
        evaluate(rows.map(r=>r.key==='${required}'?{...r,n:4}:r)),evaluate(rows,[weak])];
    })()`);
    assert.deepEqual([...checks],[true,false,false,false]);
  }
});

test('clear above-median damage and survival appear together on the card', () => {
  const run=dashboard();
  const result=run(`(()=>{
   const row=(key,label,value,baseline,effect,weight)=>({key,label,value,baseline,effect,weight,n:35,difference:value-baseline});
   const damage=row('damage','Hero damage',9405.9,7800,.7,.28),deaths=row('deaths','Deaths',5.6,7.5,.9,.32);
   performanceAssessment=()=>({rows:[damage,deaths],strengths:[deaths,damage],weaknesses:[],state:'above'});
   adviceEvidence=()=>({level:'supported'});personalOutcomeStrength=()=>null;
   const hero={key:'symmetra',role:'damage'};
   const clear=coachingReport(hero).strength;
   damage.value=7850;damage.effect=.03;damage.difference=50;
   return [clear,coachingReport(hero).strength];
  })()`);
  assert.equal(result[0].label,'Higher damage and fewer deaths');
  assert.match(result[0].detail,/1,605.9 hero damage and 1.9 fewer deaths/);
  assert.equal(result[1].label,'Fewer deaths, damage on track');
});

test('a major damage shortfall rules out a trial through every selection path', () => {
  const run=dashboard();
  const result=run(`(()=>{
    const hero=key=>({key,role:'damage',name:key});
    const options=['cassidy','ashe'].map(key=>({hero:hero(key),stats:{games_played:40,time_played:18000,games_won:21},fit:{eligible:true}}));
    const source={hero:hero('soldier-76'),strength:4};
    let active=options,hasSource=true;
    candidates=()=>active;recommendations=()=>[];transferSources=()=>hasSource?[source]:[];
    kitSimilarity=()=>({shared:[{label:'aim'},{label:'poke'}],weight:5,value:.8});
    kitAssessment=()=>({aim:3});hoursSignal=()=>({novelty:1});
    const row={key:'damage',effect:-1,value:5200,baseline:10000,difference:-4800,n:24};
    scoreParts=item=>({assessment:{effect:.4,confidence:.6,areas:['Finishing'],rows:item===options[0]?[row]:[]},
     peerAdjustment:item===options[0]?10:0,base:50,comfort:0,uncertainty:0});
    const pick=()=>flexChoice('damage')?.hero.key??null;
    const transfer=pick();hasSource=false;const own=pick();
    active=[options[0]];personal=true;const noForcedPick=pick();
    row.difference=-300;row.effect=-.02;const improved=pick();
    return [transfer,own,noForcedPick,improved];
  })()`);
  assert.deepEqual([...result],['ashe','ashe',null,'cassidy']);
});

test('withholds rankings until the active profile and its complete comparison have settled',()=>{
  const run=dashboard();
  run("const k=[account.player.toLowerCase(),account.platform].join('|');busy=true");
  assert.equal(run('pickReadiness().hold'),true);
  run("data.quickplay={};referenceBatch[k]={state:'ready',partial:true};referencePending.add(k);busy=false");
  assert.equal(run('pickReadiness().hold'),true);
  run("referenceBatch[k].partial=false");
  assert.equal(run('pickReadiness().hold'),true);
  run("referencePending.delete(k);referencePending.add('another-player|pc')");
  assert.equal(run('pickReadiness().text'),'');
  run("referenceBatch[k]={state:'error'}");
  assert.match(run('pickReadiness().text'),/unavailable/);
  run("errors.quickplay=errors.competitive='offline'");
  assert.match(run('pickReadiness().text'),/Saved profile/);
});

test('empty trials explain the actual exclusions and keep top three out of the list',()=>{
  const run=dashboard();
  run(`const hero=key=>({hero:{key,role:'damage',name:key},stats:{games_played:22,time_played:9000},fit:{eligible:true}});
    const main=hero('soldier-76'),low=hero('cassidy'),hidden=hero('ashe'),newHero=hero('genji');
    newHero.stats={games_played:3,time_played:1800};
    recommendations=()=>[main];candidates=()=>[main,low,hidden,newHero];transferSources=()=>[];
    ignoredHeroes.add('ashe');hoursSignal=()=>({novelty:1});
    const metric={key:'damage',label:'Hero damage',value:5200,baseline:10000,difference:-4800,effect:-1,n:20};
    scoreParts=i=>({assessment:{effect:0,areas:[],confidence:.5,rows:i===low?[metric]:[]}});
    const result=trialSelection('damage');
  `);
  assert.equal(run('result.pick'),null);
  assert.deepEqual([...run('result.excluded.map(x=>x.reason)')],['metric','ignored','noMatch']);
  assert.match(run('trialExclusion(result.excluded[0])'),/5,200.*10,000/);
  assert.match(run('trialExclusion(result.excluded[1])'),/Restore all/);
  assert.match(run('trialExclusion(result.excluded[2])'),/2 more games/);
});

test('stat-table verdicts follow metric direction and sample quality',()=>{
  const run=dashboard();
  run("const good={key:'damage',scored:true,n:15,effect:.6,difference:1000,baseline:4500}");
  assert.equal(run("comparisonVerdict(good,true).label"),'Advantage');
  assert.equal(run("comparisonVerdict({...good,key:'deaths',difference:-2,baseline:6},true).label"),'Advantage');
  assert.equal(run("comparisonVerdict({...good,key:'deaths',difference:-2,baseline:6},false).tone"),'neutral');
  assert.equal(run("comparisonVerdict({...good,key:'deaths',effect:-.6,difference:2,baseline:6},true).label"),'Behind peers');
  assert.equal(run("comparisonVerdict({...good,n:4},true).label"),'Small peer sample');
  assert.equal(run("comparisonVerdict({...good,n:4},true).tone"),'tentative');
  assert.equal(run("comparisonVerdict({...good,scored:false},true).label"),'Context only');
  assert.equal(run("comparisonVerdict({...good,difference:null},true)"),null);
});

test('Scoreboard MIT preserves the benchmark and distinguishes a missing personal value from a measured zero', () => {
  const run = dashboard();
  const cells = run(`(() => {
    const hero = {key:'sigma', name:'Sigma', role:'tank'};
    const assessment = {rows:[], group:{source:'counterwatch',metrics:{mitigation:{average:14000,n:25000,source:'counterwatch'}}}};
    node = (tag, text='') => ({tag, text, children:[], append(...items){this.children.push(...items)}, setAttribute(){}});
    combinedHero = () => ({games_played:50, time_played:36000});
    const row = (comparison=assessment) => comparisonTable(hero,comparison).children[0].children[2].children
      .find(row => row.children[0].text === 'Damage Mitigated (MIT)').children;
    personalSamples = () => [{mode:'quickplay',seconds:600,raw:{hero_specific:{overhealth_created_avg_per_10_min:500}}}];
    const missing = row();
    const noBenchmark = row({rows:[],group:{metrics:{}}});
    personalSamples = () => [{mode:'quickplay',seconds:600,raw:{average:{damage_mitigated_avg_per_10_min:0}}}];
    const zero = row();
    return [missing[0].children.map(note=>note.text).join(' | '), missing[1].text, missing[2].text, missing[3].children[0].text,
      zero[1].text, zero[0].children.length, noBenchmark[0].children.length];
  })()`);
  assert.deepEqual([...cells], ['Counterwatch 5v5 Ranked avg · 25,000 matches | Benchmark only. Your public profile doesn’t report MIT.',
    '—','14,000','—','0',1,2]);
});

test('one-mode measurements remain visible with coverage and without a combined difference', () => {
  const run = dashboard();
  const result = run(`(() => {
    const hero={key:'reinhardt',name:'Reinhardt',role:'tank'};
    const key='utility:players_protected_avg_per_10_min';
    const assessment={rows:[],group:{metrics:{[key]:{median:19,n:20}}}};
    personalSamples=()=>[
      {mode:'quickplay',seconds:2000,raw:{hero_specific:{overhealth_created_avg_per_10_min:1000}}},
      {mode:'competitive',seconds:400,raw:{hero_specific:{players_protected_avg_per_10_min:22}}},
    ];
    node=(tag,text='')=>({tag,text,children:[],append(...items){this.children.push(...items)},setAttribute(){}});
    const rows=comparisonTable(hero,assessment).children[0].children[2].children;
    const find=label=>rows.find(row=>row.children[0].text===label).children;
    const protection=find('Players protected'),overhealth=find('Overhealth created');
    return [protection[1].text,protection[1].children[0].text,protection[2].text,protection[3].children[0].text,
      overhealth[1].text,overhealth[1].children[0].text,overhealth[3].children[0].text];
  })()`);
  assert.deepEqual([...result],['22','Competitive only · 6 min','19','Short personal sample','1,000','Quick Play only · 33 min','—']);
});

test('one Competitive game stays tentative when a tank has extensive Quick Play history', () => {
  const run=dashboard();
  const result=run(`(() => {
    const hero={key:'reinhardt',name:'Reinhardt',role:'tank'};
    profile={competitive:{pc:{season:25,tank:{division:'platinum'}}}};
    combinedHero=()=>({games_played:151,time_played:70654});
    personalSamples=()=>[
      {mode:'quickplay',seconds:70196,games:150,raw:{average:{hero_damage_done_avg_per_10_min:6500,deaths_avg_per_10_min:6}}},
      {mode:'competitive',seconds:458,games:1,raw:{hero_specific:{players_protected_avg_per_10_min:22.29}}}
    ];
    const key='utility:players_protected_avg_per_10_min';
    const group={scope:'same-rank',division:'platinum',metrics:{
      damage:{median:6400,n:40,q25:5000,q75:8000},deaths:{median:6,n:40,q25:5,q75:8},
      [key]:{median:7,n:90},
      [abilityPeerKey({key,mode:'competitive'},'tank')]:{median:11,n:30}
    }};
    referenceResult=()=>({own:{division:'platinum',season:25},current:group});
    const a=performanceAssessment(hero), row=comparisonRows(hero,a).find(m=>m.key===key);
    return {row,verdict:comparisonVerdict(row,true),scored:a.rows.some(m=>m.key===key)};
  })()`);
  assert.equal(result.row.baseline,11);
  assert.equal(result.row.modeSample.games,1);
  assert.equal(result.row.modeSample.seconds,458);
  assert.equal(result.verdict.label,'Short personal sample');
  assert.equal(result.verdict.tone,'tentative');
  assert.equal(result.scored,false);
});

test('tank protection adds one measured contribution with matched peers and a shared mitigation budget', () => {
  const run = dashboard();
  const result = run(`(() => {
    const hero={key:'sigma',name:'Sigma',role:'tank'};
    profile={competitive:{pc:{season:25,tank:{division:'diamond'}}}};
    combinedHero=()=>({games_played:100,time_played:27000});
    const makeRate=(median,n=30)=>({median,n,q25:median*.75,q75:median*1.25});
    const players='utility:players_protected_avg_per_10_min',health='context:overhealth_created_avg_per_10_min';
    const index=(key,mode)=>abilityPeerKey({key,mode},'tank');
    const group={division:'diamond',scope:'same-rank',n:40,metrics:{
      damage:makeRate(10000),deaths:makeRate(5),mitigation:makeRate(8000),
      [players]:makeRate(2,39),[index(players,'quickplay')]:makeRate(1,39),
      [index(health,'quickplay')]:makeRate(800,10),[index(players,'competitive')]:makeRate(12,40)
    }};
    referenceResult=()=>({own:{division:'diamond',season:25},current:group});
    const makeSamples=playersProtected=>[
      {mode:'quickplay',seconds:21600,raw:{average:{hero_damage_done_avg_per_10_min:10000,deaths_avg_per_10_min:5,damage_mitigated_avg_per_10_min:8000},hero_specific:{overhealth_created_avg_per_10_min:1500}}},
      {mode:'competitive',seconds:5400,raw:{average:{hero_damage_done_avg_per_10_min:10000,deaths_avg_per_10_min:5,damage_mitigated_avg_per_10_min:8000},hero_specific:{players_protected_avg_per_10_min:playersProtected}}}
    ];
    personalSamples=()=>makeSamples(21);
    const up=performanceAssessment(hero), row=up.rows.find(m=>m.protection);
    const visible=comparisonRows(hero,up).find(m=>m.key===players);
    personalSamples=()=>makeSamples(0);
    const down=performanceAssessment(hero);
    const weaker=down.rows.find(m=>m.protection);
    delete group.metrics[index(players,'competitive')];
    delete group.metrics[index(health,'quickplay')];
    const fallback=performanceAssessment(hero).rows.find(row=>row.protection);
    delete group.metrics[players];
    delete group.metrics[index(players,'quickplay')];
    const unmatched=performanceAssessment(hero);
    return {row,visible,weaker,upScore:up.rankingScore,downScore:down.rankingScore,
      budget:row.weight+up.rows.find(m=>m.key==='mitigation').weight,
      selected:up.rows.filter(m=>m.protection).length,area:up.areas.includes('Protection'),
      fallback,unmatched:unmatched.rows.some(r=>r.key===players||r.key===health)};
  })()`);
  assert.equal(result.row.baseline,12);
  assert.equal(result.row.protection.mode,'competitive');
  assert.equal(result.visible.value,21);
  assert.equal(result.visible.difference,9);
  assert.equal(result.visible.scored,true);
  assert.equal(result.selected,1);
  assert.ok(result.area);
  assert.equal(result.budget,.20);
  assert.ok(result.upScore>0&&result.downScore<0);
  assert.equal(result.weaker.key,result.row.key,'selection must ignore the direction of the player’s result');
  assert.equal(result.fallback.abilityScope.benchmarkMode,'career');
  assert.equal(result.unmatched,false);
});

test('all roles compare abilities in the measured mode before combining results', () => {
  const run=dashboard();
  for(const [role,key,field] of [
    ['support','lifeweaver','players_saved'],['damage','mei','enemies_frozen'],['tank','reinhardt','earthshatter_stuns']
  ]) {
    const result=run(`(() => {
      const hero={key:${JSON.stringify(key)},role:${JSON.stringify(role)}};
      const field=${JSON.stringify(field)}+'_avg_per_10_min', metric='utility:'+field;
      const peer=(median,n=40)=>({n,median,q25:median*.75,q75:median*1.25});
      const rosterAverage={hero_damage_done_avg_per_10_min:5000,healing_done_avg_per_10_min:8000,deaths_avg_per_10_min:5};
      const context='context:life_grip_deaths_prevented_avg_per_10_min';
      profile={competitive:{pc:{season:25,[hero.role]:{division:'platinum'}}}};
      combinedHero=()=>({games_played:40,time_played:14000});
      let competitiveMeasurement={};
      personalSamples=()=>[
        {mode:'quickplay',seconds:12000,games:30,raw:{average:rosterAverage,hero_specific:{[field]:7,life_grip_deaths_prevented_avg_per_10_min:2}}},
        {mode:'competitive',seconds:2000,games:10,raw:{average:rosterAverage,hero_specific:competitiveMeasurement}}
      ];
      const group={scope:'same-rank',division:'platinum',metrics:{
        damage:peer(5000),healing:peer(8000),deaths:peer(5),[metric]:peer(9),
        [abilityPeerKey({key:metric,mode:'competitive'},hero.role)]:peer(20),
        [abilityPeerKey({key:context,mode:'quickplay'},hero.role)]:peer(1.5)
      }};
      referenceResult=()=>({own:{division:'platinum',season:25},current:group});
      const ranked=performanceAssessment(hero), initial=comparisonRows(hero,ranked).find(r=>r.key===metric);
      group.metrics[abilityPeerKey({key:metric,mode:'quickplay'},hero.role)]=peer(6);
      competitiveMeasurement={[field]:3};
      const after=performanceAssessment(hero),rows=comparisonRows(hero,after);
      group.metrics[abilityPeerKey({key:metric,mode:'competitive'},hero.role)]=peer(20,4);
      const fallback=performanceAssessment(hero).rows.find(r=>r.key===metric);
      return {initial,scored:after.rows.find(r=>r.key===metric),shown:rows.find(r=>r.key===metric),context:rows.find(r=>r.key===context),fallback};
    })()`);
    assert.equal(result.initial.value,7);
    assert.equal(result.initial.baseline,9);
    assert.equal(result.initial.scored,true);
    assert.equal(result.initial.modeSample.mode,'quickplay');
    assert.equal(result.initial.abilityScope.benchmarkMode,'career');
    assert.equal(result.scored.baseline,8);
    assert.ok(result.scored.effect>0,'the Quick Play gain outweighs the short ranked shortfall');
    assert.equal(result.shown.value,(7*12000+3*2000)/14000);
    assert.equal(result.shown.abilityScope.mode,null);
    assert.equal(result.shown.abilityScope.benchmarkMode,'matched');
    assert.deepEqual(Array.from(result.shown.abilityScope.breakdown,p=>p.baseline),[6,20]);
    assert.equal(result.context.baseline,1.5);
    assert.equal(result.context.scored,false);
    assert.ok(Math.abs(result.fallback.baseline-45/7)<1e-8);
    assert.deepEqual(Array.from(result.fallback.abilityScope.breakdown,p=>p.benchmarkMode),['quickplay','career']);
  }
});

test('every hero uses separate peer gaps, a bounded ranked emphasis and measured playtime',()=>{
  const run=dashboard();
  const results=run(`catalog.map(hero=>{
    const key=hero.role==='support'?'healing':'damage';
    const peer=median=>({median,n:50,q25:median*.8,q75:median*1.2});
    const group={metrics:{[key]:peer(90),['core:quickplay:'+key]:peer(100),['core:competitive:'+key]:peer(200)}};
    function compare(games,seconds,ranked){
      const samples=[{mode:'quickplay',seconds:12000,games:25,value:100},{mode:'competitive',seconds,games,value:ranked}];
      return matchedMetric(hero.role,group,key,samples,samples);
    }
    const strong=compare(25,12000,240),poor=compare(25,12000,160);
    const brief=compare(1,600,1000),swaps=compare(25,1200,1000);
    group.metrics[key]={source:'counterwatch',average:180,n:2000};
    const mixed=compare(25,12000,180);
    return {strong,poor,brief,swaps,mixed};
  })`);
  assert.ok(results.length>0);
  for(const {strong,poor,brief,swaps,mixed} of results){
    assert.equal(strong.value,170);
    assert.equal(strong.peer.median,150);
    assert.equal(strong.breakdown[1].weight,.75);
    assert.ok(strong.effect>.25&&poor.effect<-.25);
    for(const early of [brief,swaps]){
      assert.equal(early.mode,'quickplay');
      assert.equal(early.effect,0);
    }
    assert.equal(mixed.effect,0);
    assert.deepEqual(Array.from(mixed.breakdown,p=>p.baseline),[100,180]);
  }
});

test('one secondary weakness can coexist with useful survival, but passive play cannot',()=>{
  const run=dashboard();
  for(const role of ['support','damage','tank']){
    const result=run(`(()=>{
      const hero={role:'${role}'};
      const primary=hero.role==='support'?'healing':'damage';
      const score=(main,other)=>contributionContext(hero,[
        {key:primary,effect:main,weight:.3},
        {key:'elims',effect:other,weight:.15},
        {key:'deaths',effect:.9,weight:.3}
      ]).survivalFactor;
      return [score(.4,-1),score(-1,1),score(-1,-1),score(.4,1)];
    })()`);
    assert.ok(result[0]>.65&&result[0]<=result[3]);
    assert.equal(result[1],0);
    assert.equal(result[2],0);
  }
});

test('more evidence strengthens positive gaps without awarding playtime alone',()=>{
  const run=dashboard();
  for(const role of ['support','damage','tank']){
    const result=run(`(()=>{
      const hero={key:'example',role:'${role}'},key=hero.role==='support'?'healing':'damage';
      const peer={n:60,median:10,q25:8,q75:12};
      referenceResult=()=>({own:{},current:{scope:'same-rank',metrics:{[key]:peer,deaths:peer}}});
      function assess(games,value){
        combinedHero=()=>({games_played:games,time_played:games*600});
        personalRates=()=>({[key]:value,deaths:10});
        return performanceAssessment(hero).rankingScore;
      }
      return [assess(15,13),assess(100,13),assess(100,10),assess(15,7),assess(100,7)];
    })()`);
    assert.ok(result[0]>0&&result[1]>result[0]);
    assert.equal(result[2],0);
    assert.equal(result[3],result[4]);
  }
});

test('Counterwatch takes precedence for matched scores and retains career-only metrics', () => {
  const run = dashboard();
  const result = run(`(() => {
    const hero={key:'sigma',name:'Sigma',role:'tank'};
    const stats={games_played:100,time_played:60000};
    profile={competitive:{pc:{season:25,tank:{division:'diamond'}}}};
    data={quickplay:{at:Date.now(),source:'OWAPI.EU',stats:{heroes:{sigma:stats}}}};
    combinedHero=()=>stats;
    personalRates=()=>({damage:11000,deaths:5,finals:7});
    const median=(value)=>({median:value,q25:value*.8,q75:value*1.2,n:20});
    const old={scope:'same-rank',division:'diamond',n:20,metrics:{damage:median(9000),deaths:median(7),finals:median(5)}};
    const entry={matches:2000,stats:{damage:11500,deaths:5.5,mitigation:14000}};
    const snapshot={divisions:{diamond:{date:Date.now(),heroes:{sigma:entry}}}};
    const current=mergeCounterwatch(old,snapshot,hero,'diamond');
    referenceCache[referenceKey(hero.key)]={state:'ready',version:2,at:Date.now(),benchmark:{division:'diamond'},own:{season:25,division:'diamond'},current};
    const assessment=performanceAssessment(hero);
    const rows=comparisonRows(hero,assessment);
    const damage=rows.find(row=>row.key==='damage');
    const mitigation=rows.find(row=>row.key==='mitigation');
    const finals=rows.find(row=>row.key==='finals');
    entry.matches=3;
    return {damage,mitigation,finals,reason:assessment.reason,thin:mergeCounterwatch(old,snapshot,hero,'diamond')===old,
      wrongDivision:mergeCounterwatch(old,snapshot,hero,'platinum')===old};
  })()`);
  assert.equal(result.damage.baseline,11500);
  assert.equal(result.damage.source,'counterwatch');
  assert.ok(result.damage.scored);
  assert.equal(result.mitigation.baseline,14000);
  assert.equal(result.mitigation.value,null);
  assert.equal(result.mitigation.scored,false);
  assert.equal(result.finals.baseline,5);
  assert.equal(result.finals.source,undefined);
  assert.equal(result.thin,true);
  assert.equal(result.wrongDivision,true);
  assert.match(result.reason,/2,000 tracked 5v5 Ranked matches/);
});
