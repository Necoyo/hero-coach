// Scheduled regression audit. Only aggregates go to the workflow log. Keep
// individual inputs ephemeral unless an explicit local replay was requested.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {engine,request,download,root,wait}=require('./map-runtime.cjs');
const names=['Necoy','Johnnei','Maeryll','Myaaw','Rheonry'];
const roles=['support','damage','tank'];
const api='https://overfast-api.tekrop.fr/';
async function loadPlayer(name){
  let player;
  const run=engine({location:{protocol:'https:'},fetch:async(url,options)=>{
    if(url.startsWith(api+'players/')&&!url.startsWith(api+'players/'+encodeURIComponent(player)+'/'))
      throw Error('Not an audit subject');
    return request(url,options);
  },name});
  run('applyMapUpdates()');
  player=run("presetPlayers.find(p=>p.split('-')[0]===name)");
  assert(player);
  run("account.player=presetPlayers.find(p=>p.split('-')[0]===name);notice=render=renderAdvice=persist=()=>{}");
  await run('loadPersonal(generation)');
  assert(run('Object.keys(data).length>0'),'Missing public profile');
  await run("Promise.all(Object.keys(data).filter(m=>data[m].source==='OverFast').map(m=>loadCareer(m,generation)))");
  await run('loadAllMeta(true)');
  await run('loadReference()');
  assert(run("referenceBatch[account.player.toLowerCase()+'|pc']?.state==='ready'"),'Missing benchmark');
  // Check every hero, including unplayed heroes outside the recommendation pool.
  const checks=run(`catalog.map(hero=>{
    const assessment=performanceAssessment(hero),evidence=adviceEvidence(hero);
    const valid=assessment.rows.every(row=>{
      if(![row.value,row.baseline,row.weight,row.effect,row.confidence].every(Number.isFinite))return false;
      const parts=row.comparison?.breakdown;
      return !parts||(Math.abs(parts.reduce((sum,p)=>sum+p.weight,0)-1)<1e-8&&
        parts.every(p=>p.benchmarkMode===p.mode||p.benchmarkMode==='career'));
    });
    return valid&&(evidence.level!=='supported'||(evidence.games>0&&!evidence.early&&Number.isFinite(assessment.rankingScore)));
  })`);
  assert(checks.length&&checks.every(Boolean),'Invalid hero assessment or mismatched mode');
  return run('('+function(){
    const roles=['support','damage','tank'].map(role=>{
      const raw=eligiblePicks(role),division=roleRank(role);
      return {role,division,actualRank:roleRankLabel(role),url:metaURL(active,division),
        coach:recommendations(role).map(h=>h.hero.key),
        pool:raw.map(h=>({key:h.hero.key,name:h.hero.name,level:h.level,early:!!h.early,
          band:h.band,peerOrder:h.peerOrder,closeIndex:h.closeIndex,tankCore:h.tankCore,
          index:h.parts?.total??null,games:h.stats.games_played,smaller:!!h.smallerSample,
          aimFit:h.aimFit,reason:adviceEvidence(h.hero).reason}))};
    });
    return {name,roles,sources:Object.keys(data),heroChecks:catalog.length,at:Date.now()};
  }.toString()+')()');
}
async function collect(){
  const run=engine();
  run('applyMapUpdates()');
  const maps=run('mapGuide.map(({name,key,mode,needs})=>({name,key,mode,needs}))');
  const profiles=[],rates={},rateMeta={};
  for(const name of names){
    let profile;
    for(let i=0;i<2;i++){
      try{profile=await loadPlayer(name);break;}catch(error){
        if(i)throw error;
        await wait(4500);
      }
    }
    profiles.push(profile);
    console.log('Public profiles loaded',profiles.length,'of',names.length);
  }
  for(const {roles:list} of profiles)for(const {division,url} of list){
    if(rates[division])continue;
    rates[division]={};rateMeta[division]={};
    for(const key of ['all',...maps.map(m=>m.key)]){
      const endpoint=key==='all'?url:url+'&map='+key;
      let rows=[];
      try{rows=await download(endpoint);}catch{}
      const valid=Array.isArray(rows)&&rows.length&&new Set(rows.map(r=>r.hero)).size===rows.length&&
        rows.every(r=>[r.winrate,r.pickrate].every(n=>Number.isFinite(n)&&n>=0&&n<=100));
      rates[division][key]=valid?rows:[];
      rateMeta[division][key]={url:endpoint,at:Date.now()};
    }
    console.log('Map tables checked for',division);
  }
  return {names,maps,profiles,rates,rateMeta};
}
function verify(src){
  const run=engine();
  run('applyMapUpdates()');
  const api=run('({mapOrder,roundPlan,mapSections,hasSides,personalGap,mapEvidence,heroGuide,reviewSources,rateConflict})');
  const count={profiles:src.profiles.length,whole:0,contexts:0,heroContexts:0,lineups:0,missingTables:0};
  count.heroChecks=src.profiles.reduce((sum,p)=>sum+(p.heroChecks||0),0);
  assert.deepEqual(Array.from(src.profiles,p=>p.name),names);
  for(const tables of Object.values(src.rates))count.missingTables+=Object.values(tables).filter(t=>!t.length).length;
  for(const m of src.maps){
    for(const section of ['',...Object.keys(api.mapSections(m))])for(const side of api.hasSides(m.mode)?['','attack','defense']:['']){
      const {needs}=api.roundPlan(m,m.mode,section,side);
      const context={side,section,mode:m.mode};
      for(const key of Object.keys(api.heroGuide)){
        const evidence=api.mapEvidence(m.key,key,context);
        assert(Math.abs(evidence.value)<=1&&(!evidence.mixed||evidence.value===0));
        for(const [id,,,scope] of evidence.opinions){
          assert(api.reviewSources[id][1].startsWith('https://'));
          if(scope)assert((!scope[0]||scope[0]===side)&&(scope.length===1||scope.slice(1).includes(section)));
        }
        count.heroContexts++;
      }
      for(const player of src.profiles)for(const role of roles){
        const row=player.roles.find(r=>r.role===role),division=row.division;
        const pool=row.pool.map(h=>({...h,hero:{key:h.key,name:h.name,role},parts:{total:h.index},smallerSample:h.smaller}));
        const table=k=>({at:src.rateMeta[division][k].at,rows:src.rates[division][k]});
        const pair={map:table(m.key),all:table('all')};
        const result=api.mapOrder(pool,role,needs,pair,[],m.key,context);
        assert(result.decision?.text&&!/undefined|NaN/.test(result.decision.text));
        assert(['Clear favourite','Close call','Situational'].includes(result.decision.label));
        if(!section&&!side){
          for(const format of ['5v5','6v6']){
            const allies=format==='5v5'?['winston','tracer']:['sigma','ashe','reinhardt'];
            const enemies=format==='5v5'?['pharah','tracer','ana']:['dva','tracer','sigma','ana','genji','pharah'];
            const options={...context,format,enemies};
            const ranked=api.mapOrder(pool,role,needs,pair,allies,m.key,options);
            const left=pool.filter(x=>!allies.includes(x.hero.key));
            assert.equal(ranked.picks.length,Math.min(3,left.length));
            assert.equal(new Set(ranked.picks.map(x=>x.hero.key)).size,ranked.picks.length);
            for(const h of ranked.picks){
              const index=left.findIndex(x=>x.hero.key===h.hero.key);
              assert(index>=0&&h.parts.total===left[index].parts.total);
              if(h.adjustment)assert(Math.abs(h.adjustment.points)<=3&&Math.abs(h.adjustment.components.enemy||0)<=.25);
              if(index){
                const leader=api.mapOrder([left[0]],role,needs,pair,allies,m.key,options).picks[0];
                const gap=api.personalGap(role,leader,h);
                assert(Number.isFinite(gap)&&gap<=3&&h.match.weight>=Math.max(4,leader.match.weight));
                assert(h.adjustment.points-leader.adjustment.points-gap>.1&&!api.rateConflict(leader.rates,h.rates));
              }
              left.splice(index,1);
            }
            count.lineups++;
          }
        }
        const remaining=pool.map(p=>p.hero.key);
        assert.deepEqual(Array.from(remaining.slice(0,3)),Array.from(row.coach));
        assert(result.picks.length===Math.min(pool.length,3)&&pool.length>0);
        for(const pick of result.picks){
          const index=remaining.indexOf(pick.hero.key);
          assert(index!==-1&&pick.parts.total===row.pool[pick.usual-1].index);
          if(pick.adjustment){
            const sum=Object.values(pick.adjustment.components).reduce((s,n)=>s+n,0);
            assert(Math.abs(pick.adjustment.points-Math.max(-3,Math.min(3,sum)))<.000051);
          }
          if(index){
            const incumbent=[...result.picks,...result.others,result.lead].find(x=>x?.hero.key===remaining[0])||
              api.mapOrder([pool.find(x=>x.hero.key===remaining[0])],role,needs,pair,[],m.key,context).picks[0];
            const gap=api.personalGap(role,incumbent,pick);
            assert(Number.isFinite(gap)&&gap<=3&&pick.match.weight>=Math.max(4,incumbent.match.weight));
            assert(pick.adjustment.points-incumbent.adjustment.points-gap>.1&&!api.rateConflict(incumbent.rates,pick.rates));
          }
          remaining.splice(index,1);
        }
        count.contexts++;
        if(!section&&!side)count.whole++;
      }
    }
  }
  assert.equal(count.whole,names.length*roles.length*src.maps.length);
  return count;
}
async function main(){
  const src=await collect();
  const out=process.env.MAP_AUDIT_CAPTURE;
  if(out&&!process.env.CI){
    assert(!path.resolve(out).startsWith(path.dirname(root)+path.sep));
    fs.writeFileSync(out,JSON.stringify(src));
  }
  const counts=verify(src);
  console.log(counts);
  if(counts.missingTables)console.log('::warning::Some population comparisons were unavailable and received zero weight.');
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '## Map Picks regression audit\n'+Object.entries(counts).map(([k,v])=>'- '+k+' '+v).join('\n')+'\n');
}
module.exports={loadPlayer,collect,verify};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
