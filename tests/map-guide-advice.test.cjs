const {test}=require('node:test');
const assert=require('node:assert/strict');
const {engine}=require('../scripts/map-runtime.cjs');
const {guideAdvice,scanGuides,parserVersion}=require('../scripts/map-guide-advice.cjs');
const {named,normalized,classify}=require('../scripts/research-map-picks.cjs');
const {catalog,mapGuide,mapSections}=engine()('({catalog,mapGuide,mapSections})');
const maps=Object.fromEntries(mapGuide.map(m=>[m.key,Object.keys(mapSections(m))]));
function guide(good,bad,mode=''){
  return '<h1>Ana guide</h1><div class="mode"><p>'+mode+'</p><div class="spots"><span>Busan</span></div></div>'+
    '<div class="fitlists"><div class="eyebrow">Suits Ana</div><ul class="good"><li>'+good+'</li></ul>'+
    '<div class="eyebrow">Uphill</div><ul class="bad"><li>'+bad+'</li></ul></div></section>';
}
const parse=html=>guideAdvice(html,catalog.find(h=>h.key==='ana'),mapGuide,maps,(s,list)=>named(normalized(s),list));
test('guide parser requires the right hero and tactical reasons and ignores charts, generic advice and tag lists',()=>{
  const text=guide('Best by win rate: Havana and Junkertown','Low numbers on Dorado high ground','Busan is her best map.');
  assert.deepEqual(parse(text),[]);
  assert.deepEqual(parse(guide('New Queen Street','New Queen Street and Colosseo',
    'New Queen Street and Runasapi are strong for her.')),[]);
  assert.deepEqual(parse(guide('Long lanes on New Queen Street','Busan')),[['new-queen-street',1,'','']]);
  assert.equal(parse(text.replace('Suits Ana','Suits Juno')),null);
  assert.equal(parse(text.replace('Uphill','Changes')),null);
  assert.deepEqual(parse(guide('Long sightlines on Havana','Tight corners on Nepal','Route 66 and Dorado are strong: elevated angles.')),
    [['dorado',1,'',''],['havana',1,'',''],['nepal',-1,'',''],['route-66',1,'','']]);
});
test('side and point limits survive extraction and conflicting or conditional notes are omitted',()=>{
  assert.deepEqual(parse(guide('Defense with high ground near the first point on Dorado','Long sightlines in Ilios Ruins')),
    [['dorado',1,'defense','First stretch'],['ilios',-1,'','Ruins']]);
  assert.deepEqual(parse(guide('Tight corners on Oasis','No cover on Oasis')),[]);
  assert.deepEqual(parse(guide('Long lanes on Dorado if the enemy plays slowly','Tight rooms on Nepal in 6v6')),[]);
});
test('an outage keeps recent checks and stops stale advice from being counted',async()=>{
  const entry=checked=>({version:parserVersion,checked,entries:[['dorado',1,'','']]});
  const state={checked:'2026-12-18',pending:[],research:{heroGuides:{ana:entry('2026-12-17'),juno:entry('2026-12-01'),echo:{...entry('2026-12-18'),version:1}}}};
  const report={unavailable:[]};
  const saved=await scanGuides(state,mapGuide,catalog,maps,named,async()=>{throw Error('offline')},report);
  assert.deepEqual(Object.keys(saved),['ana']);
  assert.equal(report.tactical,1);
  assert.deepEqual(report.unavailable,['guide-index']);
});
test('forum scoring accepts direct claims without treating preferences or questions as votes',()=>{
  const read=s=>classify(s,mapGuide.find(m=>m.key==='dorado'),mapGuide,catalog);
  assert.equal(read('Ana shines on Dorado.').sign,1);
  assert.equal(read('Dorado is one of the worst maps for Ana.').sign,-1);
  assert.equal(read('Is Dorado the best map for Ana?'),null);
  assert.equal(read('Dorado is my favorite map for Ana.'),null);
});
test('US and EU use separate links but share the same directional budget and tactical advice is scoped',()=>{
  const run=engine();
  run(`const seed={topic:123,number:4,date:'2026-12-17',map:'dorado',hero:'ana',side:'',sign:1};
    const research={lineups:{},posts:[seed,{...seed,region:'eu'},{...seed,topic:124,sign:-1,region:'eu'}],
      heroGuides:{ana:{entries:[['dorado',1,'defense','First stretch']]}}};
    readResearch(research);
    const urls=c=>mapEvidence('dorado','ana',c).opinions.map(([id])=>reviewSources[id][1]);
    const links=urls().filter(u=>u.includes('forums.blizzard')); `);
  assert.equal(run('links.length'),2);
  assert.ok(run("links.some(u=>u.includes('eu.forums.'))&&links.some(u=>u.includes('us.forums.'))"));
  assert.equal(run("mapEvidence('dorado','ana').value"),0);
  assert.equal(run("urls().some(u=>u.includes('hardstuck'))"),false);
  assert.equal(run("urls({side:'attack',section:'First stretch'}).some(u=>u.includes('hardstuck'))"),false);
  assert.equal(run("urls({side:'defense',section:'First stretch'}).filter(u=>u.includes('hardstuck')).length"),1);
});
