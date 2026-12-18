const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..');

function app(extra={}){
  const c=vm.createContext({localStorage:{getItem:()=>null},URLSearchParams,AbortController,...extra});
  const run=s=>vm.runInContext(s,c);
  const html=fs.readFileSync(path.join(root,'map-picks/index.html'),'utf8');
  for(const [,file] of html.matchAll(/<script defer src="([^"?]+)/g)){
    if(file!=='page.js')run(fs.readFileSync(path.join(root,'map-picks',file),'utf8'));
  }
  run(`
    const candidate=(key,n,props={})=>({hero:catalog.find(h=>h.key===key),level:'supported',peerOrder:n,closeIndex:n,
      band:3,stats:{games_played:100,games_won:54},fit:{eligible:true},parts:{total:50+n},...props});
    const moira=candidate('moira',5),juno=candidate('juno',4.7);
    const flash=modeGuide.flashpoint[2];
    const order=(pool,needs=flash,pair)=>mapOrder(pool,'support',needs,pair).picks.map(p=>p.hero.key).join(',');
    const entry=(winrate,more={})=>({at:Date.now(),rows:[{hero:'moira',winrate:50,pickrate:3},{hero:'juno',winrate,pickrate:10,...more}]});
  `);
  return run;
}

test('picks wait for the current profile, comparisons and rates, then release on success or failure',()=>{
  const run=app();
  run(`
    const check=state=>pickLoadingMessage(false,state);
    const currentProfile=[account.player.toLowerCase(),account.platform].join('|');
    const currentRank=metaKey(active,roleRank(selectedRole));
  `);
  assert.ok(run('pickLoadingMessage(true,"idle")'));
  assert.ok(run('busy=true;check("ready")'));
  assert.ok(run('busy=false;referencePending.add(currentProfile);check("ready")'));
  assert.ok(run('referencePending.delete(currentProfile);pendingMeta.set(currentRank,{});check("idle")'));
  assert.ok(run('pendingMeta.clear();kitsLoading=true;check("missing")'));
  assert.ok(run('kitsLoading=false;catalogRequest=Promise.resolve();check("idle")'));
  assert.ok(run('catalogRequest=undefined;check("loading")'));
  run('referencePending.add("other|pc")');
  for(const state of ['idle','ready','missing'])assert.equal(run('check("'+state+'")'),'');
});

test('Map Picks shows the Hero Coach privacy steps outside the settings dialog',()=>{
  const html=fs.readFileSync(path.join(root,'map-picks/index.html'),'utf8');
  const coach=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const steps=coach.match(/id="privacyHelp"[^>]*>.*?<br>([^<]+)<\/p>/)[1];
  assert.equal(html.match(/id="privacyHelp"/g).length,1);
  const notice=html.slice(html.indexOf('id="headerNotice"'),html.indexOf('id="browse"'));
  assert.ok(notice.includes('id="privacyHelp"')&&notice.includes(steps));
  assert.ok(notice.includes('Check that your profile is public'));
});
test('a provider privacy report survives a fallback failure, while outages have separate guidance',()=>{
  const run=app();
  run(`
    const failed=message=>({ok:false,name:'OverFast · Competitive',message});
    const unavailable=failed('HTTP 503 · The source is temporarily unavailable.');
    const missingRanks={name:'OverFast · role ranks',ok:false,message:'Role ranks could not be refreshed.'};
    let privacy;
    try{adaptEU({private:true});}catch(e){privacy={name:'OWAPI.EU',ok:false,message:e.message};}
  `);
  assert.match(run('profileFailureMessage([privacy,unavailable,missingRanks])'),/reports a private profile/);
  assert.match(run('profileFailureMessage([failed("HTTP 404 · Profile not found."),missingRanks])'),/Profile not found/);
  assert.match(run('profileFailureMessage([unavailable,failed("Could not reach owapi.eu."),missingRanks])'),/services are unavailable/);
  assert.doesNotMatch(run('profileFailureMessage([failed("HTTP 403 · The source refused the request.")])'),/reports a private profile/);
});
test('standard map catalogue, search aliases, aliases without accents and reviewed hero coverage',()=>{
  const run=app();
  assert.equal(run('new Set(mapGuide.map(m=>m.key)).size'),31);
  assert.ok(run('mapGuide.every(m=>modeGuide[m.mode]&&m.needs.split(" ").every(t=>fitNames[t]))'));
  assert.ok(run('catalog.every(h=>heroGuide[h.key]&&fitFor(h.key,flash).reviewed&&heroGuide[h.key][0].split(" ").every(t=>fitNames[t]))'));
  assert.equal(run('mapSearch("kings row")[0].key'),'kings-row');
  assert.equal(run('mapSearch("esperanca")[0].name'),'Esperança');
  assert.equal(run('Array.from(new Set(mapSearch("payload").map(m=>m.mode))).sort().join()'),'escort,hybrid');
  assert.ok(run('["control","flashpoint"].every(k=>mapSearch("point").some(m=>m.mode===k))'));
  assert.ok(run('Object.values(modeGuide).every(([,tip,needs])=>["tank","support","damage"].every(r=>generalPicks(r,needs).length===3))'));
});
test('Flashpoint breaks a close tie without changing the pool or the index',()=>{
  const run=app();
  assert.equal(run('const pool=[moira,juno];order(pool)'),'juno,moira');
  assert.equal(run('mapOrder(pool,"support",flash).picks[0].usual'),2);
  assert.equal(run('mapOrder(pool,"support",flash).picks[0].parts.total'),54.7);
  assert.equal(run('order(pool,"")'),'moira,juno');
  assert.equal(run('order([moira,candidate("juno",4.49)])'),'juno,moira');
  assert.equal(run('order([moira,candidate("juno",2.5)])'),'juno,moira');
  assert.equal(run('order([moira,candidate("juno",2)])'),'juno,moira');
  assert.equal(run('order([moira,candidate("juno",1.99)])'),'moira,juno');
  assert.equal(run('order([moira,{...juno,level:"limited"}])'),'moira,juno');
  assert.equal(run('order([moira,{...juno,level:"unassessed"}])'),'moira,juno');
  assert.equal(run('order([moira])'),'moira');
  assert.equal(run('order([])'),'');
  assert.equal(run('heroKits.juno={abilities:[]};order(pool)'),'moira,juno');
});
test('two Escort maps can choose different heroes',()=>{
  const run=app();
  run('const pool=[candidate("ana",3),candidate("lifeweaver",2.8)];');
  assert.equal(run('order(pool,mapSearch("dorado")[0].needs)'),'lifeweaver,ana');
  assert.equal(run('order(pool,mapSearch("havana")[0].needs)'),'ana,lifeweaver');
});
test('compare every candidate with the original leader without overriding aim or changing Coach',()=>{
  const run=app();
  assert.equal(run('order([moira,candidate("ana",4.9),candidate("brigitte",4.8),juno])'),'juno,moira,ana');
  assert.equal(run('order([moira,candidate("ana",4.7),candidate("juno",4.4)])'),'juno,moira,ana');
  assert.equal(run('order([moira,candidate("ana",4.7),candidate("juno",1.8)])'),'moira,juno,ana');
  assert.equal(run('closePickGap("support",moira,candidate("juno",4.4))'),null);
  assert.equal(run('order([{...moira,aimFit:{order:8}},{...juno,aimFit:{order:7}}])'),'moira,juno');
  assert.equal(run('closePickGap("damage",moira,{...juno,band:2})'),null);
  assert.equal(run('closePickGap("tank",{...moira,tankCore:{gaps:0}},{...juno,tankCore:{gaps:1}})'),null);
  run('roleRanking=()=>[moira,{...juno,fit:{eligible:false}},candidate("ana",4.6,{stats:null})]');
  assert.equal(run('order(eligiblePicks("support"))'),'moira');
});
test('extra suggestions are supported, available and separate from the personal three',()=>{
  const run=app();
  run(`
    const far=candidate('juno',-1);
    const four=[moira,candidate('ana',4),candidate('brigitte',3),far];
    const read=(pool,needs=flash,allies=[])=>mapOrder(pool,'support',needs,null,allies).bestFit?.hero.key;
  `);
  assert.equal(run('read(four)'),'juno');
  assert.equal(run('mapOrder(four,"support",flash).bestFit.usual'),4);
  assert.equal(run('order(four)'),'moira,ana,brigitte');
  assert.equal(run('mapOrder(four,"support",flash).others.map(x=>x.hero.key).join()'),'juno');
  assert.equal(run('mapOrder(four,"support",flash,null,["juno"]).others.length'),0);
  assert.equal(run('read(four,"")'),undefined);
  assert.equal(run('read(four,flash,["juno"])'),undefined);
  assert.equal(run('read([moira,{...juno,level:"limited"}])'),undefined);
  assert.equal(run('read([juno,candidate("lucio",4.6)])'),'juno');
  assert.equal(run('read([moira,{...juno,level:"limited"},candidate("lucio",4.6)])'),'lucio');
  assert.equal(run('order([moira,{...juno,level:"limited"},candidate("lucio",4.6)])'),'lucio,moira,juno');
  assert.equal(run('order([{...moira,level:"limited"},juno])'),'moira,juno');
  assert.equal(run('heroKits.juno={abilities:[]};read(four)'),undefined);
});
test('a larger fit edge can bridge a larger personal gap, without chaining promotions',()=>{
  const run=app();
  run(`
    const pool=[candidate('mizuki',5),candidate('lucio',3),candidate('juno',2.4)];
    const city=mapSearch('new junk city')[0].needs;
  `);
  assert.equal(run('order(pool,city)'),'lucio,juno,mizuki');
  assert.equal(run('mapOrder(pool,"support",city).bestFit.hero.key'),'juno');
  assert.equal(run('order([moira,candidate("lucio",3.2)],"move close hold")'),'lucio,moira');
  assert.equal(run('order([moira,candidate("mercy",3)],"move close hold")'),'moira,mercy');
});
test('DPS and Tank can bridge one band while retaining personal and Tank safeguards',()=>{
  const run=app();
  run(`
    const core={gaps:0,survivalGap:0,impactBand:2};
    const dps=(band,n)=>mapOrder([candidate('torbjorn',5),candidate('soldier-76',n,{band})],'damage','move close high').changed;
    const tank=c=>mapOrder([candidate('orisa',5,{tankCore:core}),candidate('sigma',4,{band:2,tankCore:c})],'tank','range high move').changed;
  `);
  assert.equal(run('dps(3,2.5)'),true);
  assert.equal(run('dps(2,2.5)'),false);
  assert.equal(run('dps(2,3)'),true);
  assert.equal(run('dps(1,5)'),false);
  assert.equal(run('tank({...core,impactBand:1})'),true);
  assert.equal(run('tank({...core,impactBand:0})'),false);
  assert.equal(run('tank({...core,gaps:1})'),false);
  assert.equal(run('tank({...core,survivalGap:1})'),false);
  assert.equal(run('tank(null)'),false);
});
test('benchmark labels distinguish missing ranks, known Platinum and manual choices by role',()=>{
  const run=app();
  assert.match(run('mapBenchmarkLabel("support")'),/Platinum benchmark · rank unavailable \(default\)/);
  run('profile={competitive:{pc:{support:{division:"platinum",tier:5}}}}');
  assert.match(run('mapBenchmarkLabel("support")'),/Platinum benchmark$/);
  assert.match(run('mapBenchmarkLabel("tank")'),/rank unavailable/);
  assert.match(run('rankOverrides.tank="gold";mapBenchmarkLabel("tank")'),/Gold benchmark · manual selection$/);
});
test('real role ranking filters ignored heroes and Clear returns the same order as Coach',()=>{
  const run=app();
  run(`data={competitive:{at:Date.now(),stats:{general:{games_played:200},heroes:{
    moira:{...moira.stats,time_played:60000},juno:{...juno.stats,time_played:60000}
  }}}};`);
  assert.equal(run('eligiblePicks("support").length'),2);
  assert.equal(run('order(eligiblePicks("support"),"")'),run('recommendations("support").map(p=>p.hero.key).join()'));
  assert.equal(run('ignoredHeroes.add("juno");order(eligiblePicks("support"))'),'moira');
  assert.ok(run('generalPicks("support",flash).every(p=>p.hero.key!=="juno")'));
});
test('mismatched, stale or thin comparisons are discarded and conflicting trends can veto',()=>{
  const run=app();
  assert.equal(run('order([moira,juno],flash,{all:entry(52),map:entry(46)})'),'moira,juno');
  assert.equal(run('mapOrder([moira,juno],"support",flash,{all:entry(52),map:entry(46)}).bestFit.hero.key'),'juno');
  assert.equal(run('order([moira,juno],flash,{all:entry(52),map:entry(51)})'),'juno,moira');
  assert.equal(run('compareRates("juno",{all:entry(52),map:entry(46,{matches:2})})'),null);
  assert.equal(run('compareRates("juno",{all:entry(52,{patch:4}),map:entry(46,{patch:5})})'),null);
  assert.equal(run('compareRates("juno",{all:entry(52),map:{...entry(46),at:Date.now()-3600001}})'),null);
  assert.ok(run('compareRates("juno",{all:entry(52),map:entry(46)}).limited'));
});
test('all 1705 reviews use known maps, heroes and source links with no duplicate votes',()=>{
  const run=app();
  assert.equal(run('Object.keys(mapResearch).length'),31);
  assert.equal(run('Object.keys(heroGuide).length'),55);
  assert.ok(run(`
    mapGuide.every(map=>{
      const {key,mode}=map,sections=Object.keys(mapSections(map));
      const entries=mapResearch[key];
      return Object.keys(entries).length===55&&Object.keys(heroGuide).every(hero=>{
        const [publicTrend,masterTrend,n,...sources]=entries[hero];
        const sides=hasSides(mode)?['','attack','defense']:[''];
        return [publicTrend,masterTrend].every(x=>[-1,0,1].includes(x))&&Number.isInteger(n)&&n>=0
          &&sources.every(([id,w,at,scope])=>reviewSources[id][1].startsWith('https://')
            &&(w===null||Number.isFinite(w)&&Math.abs(w)<=1)
            &&(at===undefined||Number.isInteger(at)&&at>=0)
            &&(!scope||sides.includes(scope[0])&&scope.slice(1).every(s=>sections.includes(s))))
          &&sides.every(side=>['',...sections].every(section=>{
            const evidence=mapEvidence(key,hero,{side,section});
            const votes=evidence.opinions.filter(x=>x[1]!==0);
            return new Set(votes.map(([id])=>id<2?'spilo':reviewSources[id][1])).size===votes.length;
          }));
      });
    })
  `));
});
test('named advice, archives and missing reviews remain distinguishable',()=>{
  const run=app();
  run('const pairs=Object.values(mapResearch).flatMap(r=>Object.values(r))');
  assert.equal(run('pairs.filter(r=>r.length>3).length'),1044);
  assert.equal(run('pairs.filter(r=>r.slice(3).some(x=>x[1]!==0)).length'),949);
  assert.equal(run('mapEvidence("aatlis","doctrine").opinions.length'),0);
  assert.ok(run('mapEvidence("dorado","juno").mixed'));
  assert.equal(run('mapEvidence("dorado","juno").value'),0);
  assert.ok(run('mapEvidence("new-junk-city","juno").value>0'));
  assert.ok(run('mapEvidence("havana","juno").opinions.some(x=>x[1]===0)'));
});
test('a scoped recommendation requires its side and point and never substitutes a side win rate',()=>{
  const run=app();
  run(`
    const cautions=(side,section)=>mapEvidence('kings-row','reinhardt',{side,section}).opinions
      .filter(([id,w])=>reviewSources[id][0].includes('JonyCs')&&w<0).length;
    const mapTest=(side,section)=>mapOrder([moira,juno],'support','move speed high',
      {all:entry(49),map:entry(53)},[],'dorado',{side,section}).picks.find(x=>x.hero.key==='juno');
  `);
  assert.equal(run('cautions("attack","Final stretch")'),1);
  for(const side of ['', 'attack', 'defense'])for(const section of ['', 'Capture point', 'Second stretch','Final stretch']){
    if(side!=='attack'||section!=='Final stretch')assert.equal(run(`cautions("${side}","${section}")`),0);
  }
  assert.equal(run('mapTest("attack","First stretch").rates.here'),53);
  assert.equal(run('mapTest("defense","Final stretch").rates.here'),53);
  assert.equal(run('mapEvidence("ilios","lucio",{section:"Well"}).count-mapEvidence("ilios","lucio",{section:"Ruins"}).count'),1);
});
test('positive advice needs corroboration with zero matching priorities, cautions still count',()=>{
  const run=app();
  run(`
    const calc=needs=>mapAdjustment({hero:{key:'torbjorn'},match:fitFor('torbjorn',needs)},'new-junk-city',needs);
    const route='move speed high';
  `);
  assert.ok(run('calc(route).held'));
  assert.equal(run('calc(route).components.opinion'),0);
  assert.ok(run('calc("hold close move").components.opinion>0'));
  assert.ok(run('mapResearch["new-junk-city"].torbjorn.push([2,.1]);calc(route).components.opinion>0'));
  assert.ok(run('mapResearch["new-junk-city"].torbjorn=[0,0,0,[2,-.12]];calc(route).components.opinion<0'));
  assert.ok(run('mapResearch["new-junk-city"].torbjorn.push([3,null]);calc(route).evidence.mixed'));
  assert.equal(run('calc(route).components.opinion'),0);
});
test('only applicable opinions affect the review component and disagreement cancels it',()=>{
  const run=app();
  run('const review=mapResearch.aatlis;review.moira=[1,1,120];');
  assert.equal(run('mapEvidence("aatlis","moira").value'),0);
  assert.equal(run('review.moira.push([2,.35]);mapEvidence("aatlis","moira").value'),.35);
  assert.equal(run('review.moira.push([3,-.25]);mapEvidence("aatlis","moira").value'),0);
  assert.ok(run('mapEvidence("aatlis","moira").mixed'));
  assert.equal(run('mapEvidence("","moira").value'),0);
  assert.equal(run('review.moira=[0,0,0,[0,0,220]];mapEvidence("aatlis","moira").value'),0);
});
test('relative popularity, win lift and confidence each change the bounded adjustment',()=>{
  const run=app();
  run(`
    const adjusted=(r,map='')=>mapAdjustment({...juno,match:fitFor('juno',flash),rates:r},map,flash);
    const flat={pick:5,usualPick:5,delta:0,limited:false};
    const up={...flat,pick:11,delta:5};
  `);
  assert.equal(run('adjusted(null).points'),2);
  assert.equal(run('adjusted(flat).points'),2);
  assert.equal(run('adjusted({...flat,pick:11}).points'),2.75);
  assert.equal(run('adjusted({...flat,pick:11,limited:true}).points'),2.375);
  assert.equal(run('adjusted({...flat,delta:-5}).points'),1);
  assert.equal(run('adjusted({...flat,delta:-5,limited:true}).points'),1.5);
  assert.equal(run('adjusted(up).points'),3);
  assert.ok(run('adjusted(up).capped'));
  assert.equal(run('mapAdjustment({...moira,match:fitFor("moira",flash),rates:{...flat,pick:1,delta:-8}},"",flash).points'),-3);
  assert.equal(run('mapOrder([moira,juno],"support","").picks[0].adjustment'),null);
});
test('a direct review can resolve equally suitable close picks without bypassing a personal lead',()=>{
  const run=app();
  run(`
    const tie=[candidate('lucio',5),juno];
    const test=pool=>mapOrder(pool,'support',flash,null,[],'aatlis');
    mapResearch.aatlis.juno=[0,0,0,[3,.4]];
    mapResearch.aatlis.lucio=[0,0,0];
  `);
  assert.ok(run('test(tie).changed'));
  assert.ok(!run('test([tie[0],candidate("juno",1)]).changed'));
  assert.ok(!run('test([tie[0],{...juno,level:"limited"}]).changed'));
  assert.ok(!run('mapOrder(tie,"support",flash).changed'));
});
test('late map responses cannot replace a newer result and switching back reuses the matched pair',async()=>{
  const calls=[],updates=[],timers=new Map();
  const run=app({setTimeout:fn=>{timers.set(fn,fn);return fn;},clearTimeout:id=>timers.delete(id),
    fetchRates:url=>new Promise(resolve=>calls.push({url,resolve})),report:(key,pair)=>updates.push([key,pair])});
  run('const choose=createRateLoader(fetchRates,report);const select=url=>choose({url,baseline:entry(50)});select("first")');
  const first=[...timers.values()].at(-1)();
  run('select("second")');
  const second=[...timers.values()].at(-1)();
  calls[1].resolve(run('entry(47).rows'));await second;
  calls[0].resolve(run('entry(51).rows'));await first;
  assert.equal(updates.filter(x=>x[0]==='ready').length,1);
  assert.equal(updates.at(-1)[1].map.rows[1].winrate,47);
  run('choose(null);select("second")');
  assert.equal(updates.at(-1)[0],'ready');
  assert.equal(calls.length,2);
});
test('all maps have three sections or five Flashpoints and every role has suggestions',()=>{
  const run=app();
  for(const key of run('mapGuide.map(m=>m.key)')){
    const count=run('Object.keys(mapSections(mapGuide.find(m=>m.key==='+JSON.stringify(key)+'))).length');
    assert.equal(count,run('mapGuide.find(m=>m.key==='+JSON.stringify(key)+').mode==="flashpoint"?5:3'),key);
  }
  assert.equal(run(`
    const gaps=[];
    for(const map of mapGuide){
      for(const area of ['',...Object.keys(mapSections(map))]){
        for(const side of (hasSides(map.mode)?['','attack','defense']:[''])){
          const plan=roundPlan(map,map.mode,area,side);
          const priorities=plan.needs.split(' ');
          if(!plan.tip||priorities.some(p=>!fitNames[p])||new Set(priorities).size!==priorities.length)gaps.push(map.key);
          for(const role of ['support','damage','tank']){
            if(!generalPicks(role,plan.needs).length)gaps.push([map.key,area,side,role].join('/'));
          }
        }
      }
    }
    gaps.join()
  `),'');
});
test('sides and named points change advice without applying payload rules on Control',()=>{
  const run=app();
  run('const kings=mapSearch("kings row")[0],ilios=mapSearch("ilios")[0]');
  assert.notEqual(run('roundPlan(kings,"hybrid","Capture point","attack").tip'),
    run('roundPlan(kings,"hybrid","Capture point","defense").tip'));
  assert.equal(run('roundPlan(ilios,"control","Ruins","attack").needs'),'range high move');
  assert.equal(run('roundPlan(ilios,"control","Well","").needs'),'hold move close');
  assert.equal(run('roundPlan(ilios,"control","","").needs'),run('ilios.needs'));
});
test('all 55 reviewed heroes have two side plans for every payload route and section',()=>{
  const run=app();
  assert.equal(run('Object.keys(sideGuide).length'),55);
  assert.ok(run(`
    catalog.every(({key})=>{
      const [a,d,at,dt]=sideGuide[key];
      return at&&dt&&at!==dt&&a.split(' ').every(t=>sideTasks.attack[t])&&d.split(' ').every(t=>sideTasks.defense[t]);
    })
  `));
  assert.equal(run(`
    let checks=0;
    for(const map of mapGuide)for(const section of ['',...Object.keys(mapSections(map))]){
      const base=roundPlan(map,map.mode,section,'');
      for(const side of ['attack','defense']){
        const plan=roundPlan(map,map.mode,section,side);
        if(!plan.needs.split(' ').includes(base.needs.split(' ')[0]))throw Error('Lost the main terrain feature');
        if(!hasSides(map.mode)&&plan.needs!==base.needs)throw Error('Symmetric route changed');
        for(const hero of catalog){
          const fit=sideFit(hero.key,map.key,plan.needs,{side});
          if(!hasSides(map.mode)){
            if(fit)throw Error(map.name);
            continue;
          }
          if(!fit||new Set(fit.tasks).size!==2||fit.tasks.some(t=>!sideTasks[side][t])||
              ![-1,0,1].includes(fit.value)||!fit.tip)throw Error(map.name+' '+hero.key);
          checks++;
        }
      }
    }
    checks
  `),17*4*2*55);
});
test('side fit shares the ability budget and depends on hero, route and section',()=>{
  const run=app();
  run(`
    function adjust(key,mapKey,side,section=''){
      const m=mapGuide.find(m=>m.key===mapKey);
      const {needs}=roundPlan(m,m.mode,section,side);
      return mapAdjustment({hero:{key},match:fitFor(key,needs)},mapKey,needs,{side,section});
    }
    const both=adjust('illari','blizzard-world','');
    const attack=adjust('illari','blizzard-world','attack');
    const defense=adjust('illari','blizzard-world','defense');
  `);
  assert.equal(run('both.components.side'),undefined);
  assert.equal(run('attack.components.side'),0);
  assert.equal(run('defense.components.side'),.5);
  assert.equal(run('adjust("illari","blizzard-world","attack","Final stretch").components.side'),-.5);
  assert.equal(run('adjust("reinhardt","blizzard-world","attack","Final stretch").components.side'),.5);
  assert.equal(run('adjust("reinhardt","ilios","defense").side'),null);
  assert.ok(run('Math.abs(attack.components.strategy-.75*both.components.strategy)<1e-8'));
  assert.ok(run('adjust("illari","circuit-royal","attack").components.strategy>0'));
  assert.ok(run('adjust("illari","kings-row","attack").components.strategy<0'));
  assert.equal(run('sideFit("juno","","hold high",{mode:"hybrid",side:"attack"}).value'),1);
  assert.equal(run('heroKits.illari.abilities[0].name="Reworked";adjust("illari","blizzard-world","defense")'),null);
});
test('attack and defense break a close personal tie differently and keep a clear leader',()=>{
  const run=app();
  run(`
    const tied=[candidate('illari',5),candidate('baptiste',4.8)];
    const advice=(side,pool=tied)=>mapOrder(pool,'support','high range hold',null,[],'blizzard-world',{side});
    mapResearch['blizzard-world'].illari=mapResearch['blizzard-world'].baptiste=[0,0,0];
  `);
  assert.equal(run('advice("").picks[0].hero.key'),'illari');
  assert.equal(run('advice("defense").picks[0].hero.key'),'illari');
  assert.equal(run('advice("attack",[tied[0],candidate("baptiste",1)]).picks[0].hero.key'),'illari');
  run("const close=[candidate('baptiste',5),candidate('illari',4.8)]");
  assert.equal(run('advice("attack",close).picks[0].hero.key'),'baptiste');
  assert.equal(run('advice("defense",close).picks[0].hero.key'),'illari');
  assert.equal(run('advice("defense",[close[0],candidate("illari",1)]).picks[0].hero.key'),'baptiste');
});
test('teammates remove taken heroes while preserving original rank and scores',()=>{
  const run=app();
  assert.equal(run('mapOrder([moira,juno],"support",flash,null,["moira"]).picks[0].usual'),2);
  assert.equal(run('mapOrder([moira,juno],"support",flash,null,["moira","juno"]).picks.length'),0);
  assert.equal(run('mapOrder([moira,juno],"support",flash,null,["juno"]).picks[0].hero.key'),'moira');
  assert.equal(run('mapOrder([moira,candidate("juno",3)],"support",flash,null,["reinhardt","mei"]).picks[0].hero.key'),'juno');
  assert.equal(run('mapOrder([moira,candidate("juno",1.9)],"support",flash,null,["reinhardt","mei"]).picks[0].hero.key'),'moira');
  assert.equal(run('teamPlan(["reinhardt","mei"],flash).trait'),'speed');
  assert.equal(run('teamFit("juno",flash,teamPlan(["reinhardt","mei"],flash)).weight-fitFor("juno",flash).weight'),1);
  assert.equal(run('generalPicks("support",flash,["juno","lucio"]).some(p=>["juno","lucio"].includes(p.hero.key))'),false);
  assert.equal(run('ignoredHeroes.add("ana");difficultPicks(catalog,flash,new Set(["moira"])).some(p=>["moira","ana"].includes(p.hero.key))'),false);
});
test('portable links validate choices, cap teammates and exclude profile information',()=>{
  const run=app();
  const link=run('const link=setupFragment(mapSearch("kings row")[0],"hybrid","damage","attack","Capture point",["juno","dva"],true);link');
  assert.ok(!link.toLowerCase().includes('necoy')&&!link.includes('2548'));
  assert.equal(run('const parsed=parseSetup(link);[parsed.map.key,parsed.role,parsed.side,parsed.section,...parsed.allies,parsed.aim].join()'),'kings-row,damage,attack,Capture point,juno,dva,true');
  assert.equal(run('parseSetup("#mode=constructor")'),null);
  assert.equal(run('const filtered=parseSetup("#map=ilios&area=Temple&side=attack&role=bad&team=bad,juno,juno,dva,ana,mei,ashe");filtered.allies.join()'),'juno,dva,ana,mei');
  assert.equal(run('filtered.side+filtered.section+filtered.role'),'support');
  assert.equal(run('parseSetup("#mode=flashpoint&role=tank").role'),'tank');
  assert.equal(run('parseSetup("#map=dorado&side=defence").side'),'defense');
  assert.equal(run('parseSetup("#mode=escort&side=defense").side'),'defense');
  assert.equal(run('setupFragment(null,"escort","support","defense","",[],false)'),'#mode=escort&role=support&side=defense');
  assert.equal(run('parseSetup("#mode=push&side=defense").side'),'');
});
test('5v5 and 6v6 setups retain the format and the right number of teammates',()=>{
  const run=app();
  run(`
    const team=['dva','reinhardt','mei','tracer','juno','mercy'];
    const share=(format,heroes=team)=>setupFragment(mapSearch('dorado')[0],'escort','support',
      'defense','Final stretch',heroes,true,format);
    const six=parseSetup(share('6v6'));
  `);
  assert.equal(run('six.format'),'6v6');
  assert.equal(run('six.allies.join()'),'dva,reinhardt,mei,tracer,juno');
  assert.equal(run('six.side+six.section+six.aim'),'defenseFinal stretchtrue');
  assert.equal(run('parseSetup(share("6v6",[])).format'),'6v6');
  assert.equal(run('parseSetup(share()).format'),'5v5');
  assert.equal(run('parseSetup(share("5v5")).allies.length'),4);
  assert.equal(run('parseSetup(share("6v6").replace("6v6","7v7")).allies.length'),4);
  assert.equal(run('parseSetup("#mode=push&format=6v6&team=bad,dva,mei,dva,tracer,juno,mercy,ashe").allies.join()'),
    'dva,mei,tracer,juno,mercy');
});
test('the fifth teammate affects team needs and is excluded from personal and general picks',()=>{
  const run=app();
  run(`
    const team=['dva','reinhardt','mei','tracer','juno'];
    const five=parseSetup('#mode=flashpoint&format=6v6&team='+team.join(',')).allies;
    const taken=mapOrder([juno,moira],'support',flash,null,five);
  `);
  assert.equal(run('teamPlan(five.slice(0,4),flash).trait'),'speed');
  assert.equal(run('teamPlan(five,flash).trait'),'move');
  assert.equal(run('taken.picks.map(p=>p.hero.key).join()'),'moira');
  assert.equal(run('taken.picks[0].usual'),2);
  assert.ok(run('generalPicks("support",flash,five).every(item=>!five.includes(item.hero.key))'));
});
