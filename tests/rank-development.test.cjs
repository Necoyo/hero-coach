const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function dashboard() {
  const context = vm.createContext({localStorage:{getItem:()=>null}, URLSearchParams});
  const dir = path.join(__dirname, '../assets/js');
  for (const file of fs.readdirSync(dir).filter(name=>/^0[0-5]-/.test(name)).sort()) {
    vm.runInContext(fs.readFileSync(path.join(dir,file),'utf8'),context);
  }
  return code=>vm.runInContext(code,context);
}

test('unknown role uses Masters for practice and keeps a separate comparison rank', () => {
  const run=dashboard();
  run("profile={competitive:{pc:{damage:{division:'gold'}}}}");
  assert.equal(run("developmentDivision('damage')"), 'platinum');
  assert.equal(run("developmentDivision('support')"), 'master');
  assert.equal(run("benchmarkRank(profile,'pc','support').division"), 'gold');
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
  run("personalRates=()=>({elims:14}); const a={rows:[{key:'elims',baseline:12,n:9,points:0.2}]}");
  for (const role of ['support','damage','tank']) assert.ok(run("comparisonRows({role:'"+role+"'},a).some(r=>r.key==='elims'&&r.scored)"));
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
    const items=heroes.map(hero=>({hero,stats}));
    recommendationQueue=()=>[...items];adviceEvidence=()=>({level:'supported'});
    scoreParts=i=>({total:50+performanceAssessment(i.hero).score,peerAdjustment:performanceAssessment(i.hero).score});
    return {order:recommendations('support').map(i=>i.hero.key),counts:heroes.map(h=>performanceAssessment(h).areas.length)};
  })()`);
  assert.deepEqual([...result.counts],[2,4,0,0]);
  assert.deepEqual([...result.order],['four','two','neutral']);
});

test('correlated counters share an area and low contribution prevents survival credit', () => {
  const run=dashboard();
  const areas=run(`strengthAreas(['finals','elims','utility:a','utility:b','deaths'].map(key=>({key,n:25,weight:.1,effect:.6,difference:3,baseline:9})),{survivalFactor:0,canPraiseSurvival:false})`);
  assert.deepEqual([...areas],['Finishing','Hero utility']);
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
