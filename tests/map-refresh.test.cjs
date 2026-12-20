const {test}=require('node:test');
const assert=require('node:assert/strict');
const {engine}=require('../scripts/map-runtime.cjs');
const {patches,guidePicks,applyPatches,changes}=require('../scripts/refresh-map-picks.cjs');

test('same-day updates exclude technical tests, retain both retail posts and do not reopen reviewed changes',()=>{
  const header='<div id="patch-2026-12-17">';
  const input=header+'Technical Test Notes - no balance changes'+header+'Retail Patch Notes - Ana changed'+header+'Retail Patch Notes - Busan changed';
  const parsed=patches(input);
  assert.equal(parsed.length,1);
  assert.doesNotMatch(parsed[0].text,/Technical/);
  const state={latest:'2026-12-11',patches:{},pending:[],checked:'2026-12-18'};
  const scan=()=>applyPatches(state,parsed,[{name:'Ana',key:'ana'}],[{name:'Busan',key:'busan'}]);
  scan();
  assert.deepEqual(state.pending.map(r=>r.key),['all','ana','busan']);
  state.pending=[];scan();
  assert.deepEqual(state.pending,[]);
});
test('editorial changes trigger scoped reviews independently from moving population rates',()=>{
  const html='<h3>Our picks for Example</h3>'+['dva','tracer','juno'].map(k=>
    '<li><img src="/heroes/'+k+'.webp"><p>'+k+'</p><p>Why '+k+'</p><p>55%</p></li>').join('')+'</section>';
  const before=guidePicks(html);
  assert.deepEqual(changes(before,guidePicks(html.replace('55%','53%'))),[]);
  assert.deepEqual(changes(before,guidePicks(html.replace('Why juno','Revised'))),['juno']);
  assert.equal(guidePicks('Unavailable'),null);
});
test('patch review pauses only affected advice, changed kits stay out of fit and lineup scoring',()=>{
  const run=engine();
  run("const pending=[{kind:'hero',key:'illari'}];applyMapUpdates({...mapUpdates,pending,changedKits:['juno'],newMaps:[],newHeroes:[]})");
  assert.equal(run("mapEvidence('circuit-royal','illari').value"),0);
  assert.ok(run("mapEvidence('circuit-royal','illari').pending>0"));
  assert.equal(run("fitFor('juno','speed move').reviewed"),false);
  assert.equal(run("squad(['juno']).length"),0);
  assert.ok(run("mapEvidence('midtown','illari').pending>0"));
  run("pending.length=0;pending.push({kind:'guide',key:'antarctic-peninsula/illari'})");
  assert.equal(run("mapEvidence('antarctic-peninsula','illari').pending"),1);
  assert.ok(run("mapEvidence('antarctic-peninsula','illari',{section:'Icebreaker'}).value>0"));
  assert.ok(run("mapEvidence('midtown','illari').value>0"));
});
test('new standard maps use mode priorities, unknown heroes receive no invented strengths',()=>{
  const run=engine();
  run("const news={...mapUpdates,newHeroes:[{name:'New',role:'tank',key:'new-hero'}],newMaps:[{key:'test-map',name:'Test',location:'',mode:'hybrid'}]};applyMapUpdates(news);applyMapUpdates(news)");
  assert.equal(run("mapSearch('Test').filter(m=>m.key==='test-map').length"),1);
  assert.equal(run("catalog.filter(h=>h.key==='new-hero').length"),1);
  assert.equal(run("fitFor('new-hero','hold high').reviewed"),false);
  assert.equal(run("roundPlan(mapGuide.at(-1),'hybrid','','').needs"),'hold high');
  assert.equal(run("parseSetup('#map=test-map&side=defense').side"),'defense');
});
test('point and defense notes stay on the reviewed parts of the route',()=>{
  const run=engine();
  assert.equal(run("mapEvidence('blizzard-world','illari').value"),0);
  assert.ok(run("mapEvidence('blizzard-world','illari',{section:'Second stretch'}).value>0"));
  assert.equal(run("mapEvidence('blizzard-world','illari',{section:'Final stretch'}).value"),0);
  assert.ok(run("mapEvidence('kings-row','illari',{side:'defense'}).value>0"));
  assert.equal(run("mapEvidence('kings-row','illari',{side:'attack'}).value"),0);
});
test('team plans require a recognizable pair and distinguish a tank partner and overlapping strengths',()=>{
  const run=engine();
  assert.equal(run("teamPlan(['winston'],'move high range').style"),'');
  assert.equal(run("teamPlan(['winston','tracer'],'move high range').style"),'Dive');
  assert.equal(run("teamPlan(['sigma','ashe'],'range high hold').style"),'Poke');
  assert.equal(run("teamPlan(['reinhardt','mei'],'speed hold close').style"),'Brawl');
  assert.match(run("teamPlan(['reinhardt','mei'],'speed hold close').summary"),/already covered/);
  assert.match(run("teamPlan(['reinhardt'],'speed hold close','6v6','tank').tip"),/Reinhardt/);
  assert.doesNotMatch(run("teamPlan(['reinhardt'],'speed hold close','5v5','tank').tip"),/Reinhardt/);
});
test('opponents are optional, mirror picks are valid and responses share the ability budget',()=>{
  const run=engine();
  run("const e=['tracer','genji','pharah','sigma','ana','ashe'];const url=setupFragment(null,'push','support','','',['tracer'],false,'6v6',e);const match=parseSetup(url)");
  assert.equal(run('match.enemies.join()'),run('e.join()'));
  assert.equal(run("parseSetup('#mode=push&enemies=tracer,tracer,bad,genji,pharah,sigma,ana,ashe').enemies.length"),5);
  assert.equal(run("enemyFit('brigitte',['tracer']).value"),1);
  assert.equal(run("enemyFit('zenyatta',['tracer']).value"),0);
  assert.equal(run("enemyFit('ana',[])"),null);
  assert.ok(run("generalPicks('support','range hold',[],'',null,{enemies:['ana']}).some(p=>p.hero.key==='ana')"));
  assert.ok(run(`catalog.every(hero=>{
    const needs='range high hold';
    const a=mapAdjustment({hero,match:fitFor(hero.key,needs)},'circuit-royal',needs,{enemies:e,side:'defense'});
    return a.components.enemy>=0&&a.components.enemy<=.25&&Math.abs(a.components.strategy)<=1.25+1e-8&&Math.abs(a.points)<=3;
  })`));
});
test('the verdict compares the first slot and keeps the original scores and personal limits',()=>{
  const run=engine();
  run(`const candidate=(key,total)=>({hero:catalog.find(h=>h.key===key),level:'supported',parts:{total},peerOrder:total});
    const table={at:Date.now(),rows:['moira','juno'].map(hero=>({hero,winrate:50,pickrate:3}))};
    const pick=(gap,pair={all:table,map:table})=>mapOrder([candidate('moira',55),candidate('juno',55-gap)],'support','speed move',pair,[],'',{enemies:['tracer']});`);
  assert.equal(run('pick(.2).decision.label'),'Clear favourite');
  assert.equal(run('pick(.2).picks[0].parts.total'),54.8);
  assert.match(run('pick(.2).decision.text'),/Juno moves ahead of Moira/);
  for(const gap of [.2,1.5,3.1]){
    assert.doesNotMatch(run('pick('+gap+').decision.text'),/points?|personal gap|switch limit|performance band|\d+\.\d+/i);
  }
  assert.equal(run('pick(.2,null).decision.label'),'Situational');
  assert.equal(run('pick(3.1).changed'),false);
  assert.ok(run(`const near=mapOrder([candidate('juno',55),candidate('lucio',54.9)],'support','speed move',
    {all:{...table,rows:[...table.rows,{hero:'lucio',winrate:50,pickrate:3}]},map:{...table,rows:[...table.rows,{hero:'lucio',winrate:50,pickrate:3}]}});
    near.decision.label==='Close call'`));
});
