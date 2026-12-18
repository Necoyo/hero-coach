const {test}=require('node:test');
const assert=require('node:assert/strict');
const {engine}=require('../scripts/map-runtime.cjs');
const {classify,postVote,editorialLineup,topicsForDay}=require('../scripts/research-map-picks.cjs');
const run=engine();
const {mapGuide:maps,catalog:heroes}=run('({mapGuide,catalog})');
const dorado=maps.find(m=>m.key==='dorado');
const read=text=>classify(text,dorado,maps,heroes);
const post={id:25,post_number:3,topic_id:751,created_at:'2026-12-17T10:00:00Z',cooked:'Kiriko is good on Dorado.'};

test('player feedback requires a direct unambiguous original statement in the right context',()=>{
  assert.deepEqual(read('<p>Kiriko is great on Dorado on attack.</p>'),{hero:'kiriko',side:'attack',sign:1});
  assert.deepEqual(read('Dorado is a weak map for Ana on defense.'),{hero:'ana',side:'defense',sign:-1});
  assert.equal(read('I like to play Kiri on Dorado.'),null);
  for(const sentence of ['Kiriko is good on Dorado?', 'Would you agree Kiriko is good on Dorado?',
    'Kiriko is good on Dorado but only on the first point.', 'Kiriko is not good on Dorado.',
    '<blockquote>Kiriko is good on Dorado.</blockquote>', '<aside class="quote">Kiriko is good on Dorado.</aside>',
    'Kiriko is good on Dorado in 6v6.', 'Kiriko is good on Dorado against Tracer.',
    'Kiriko is good on Dorado or Havana.', 'Kiriko is good on Dorado. Kiriko is weak on Dorado.',
    'Kiriko is good on Havana.', 'Dorado is a strong map for Ana if the tank helps.',
    'Kiriko is good on Dorado on both attack and defense.']) assert.equal(read(sentence),null,sentence);
});
test('post links come from numeric source IDs and stale or hidden posts cannot influence the ranking',()=>{
  const vote=patch=>postVote({...post,...patch},dorado,maps,heroes,'2026-12-18');
  assert.equal(vote({}).hero,'kiriko');
  for(const patch of [{hidden:true},{deleted_at:'2026-12-18'},{id:'12'},{topic_id:'https://example.com'},{post_number:0},
    {created_at:'2025-01-01'},{created_at:'2027-01-01'}])assert.equal(vote(patch),null);
});
test('the weekly rotation covers every map and prioritizes affected maps',()=>{
  const seen=new Set();
  for(let n=10;n<=16;n++){
    const list=topicsForDay(maps,{checked:'2026-12-'+n,pending:[{kind:'map',key:'dorado'}]});
    assert.ok(list.some(m=>m.key==='dorado'));
    for(const m of list)seen.add(m.key);
  }
  assert.equal(seen.size,maps.length);
});
test('editorial lineups require six distinct known heroes and a recommendation section',()=>{
  const names=['dva','tracer','juno','winston','genji','lucio'];
  const html=keys=>'RECOMMENDED</p><h2 class="picks-title">Team</h2>'+keys.map(k=>'<a href="/patches/heroes/'+k+'/"></a>').join('')+'</section>';
  const parse=text=>editorialLineup(text,new Set(names));
  assert.deepEqual(parse(html(names)),names.slice().sort());
  assert.equal(parse(html(names).replace('juno','dva')),null);
  assert.equal(parse(html(names).replace('juno','unknown')),null);
  assert.equal(parse(html(names).replace('RECOMMENDED','Standings')),null);
});
test('the browser deduplicates player votes, preserves scope, replaces only the matching lineup and keeps other sources',()=>{
  const check=engine();
  check(`const report={posts:[],lineups:{}};
    const baseline=mapEvidence('dorado','kiriko').value;
    const obs={map:'dorado',hero:'kiriko',date:'2026-12-17',topic:22,number:4,side:'defense',sign:1};
    const add=patch=>{report.posts.push({...obs,...patch});readResearch(report)};
    const views=()=>mapEvidence('dorado','kiriko',{side:'defense'}).opinions.filter(([id])=>postDates.has(id));
    add({});add({number:5});add({topic:33});`);
  assert.equal(check('views().length'),1);
  assert.equal(check("mapEvidence('dorado','kiriko').value===baseline"),true);
  assert.equal(check('add({topic:44,sign:-1});views().length'),2);
  assert.ok(check("mapEvidence('dorado','kiriko',{side:'defense'}).mixed"));
  assert.ok(check(`report.lineups.dorado={picks:['ana','ashe','genji','dva','tracer','mercy']};readResearch(report);
    const jp=hero=>mapEvidence('dorado',hero).opinions.filter(([id])=>reviewSources[id][1].includes('ow-map-guide.com'));
    jp('ana').length===1&&!jp('juno').length&&mapEvidence('dorado','ana').opinions.length>1`));
});
