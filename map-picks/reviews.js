// Scoped corrections and additions to the original source index. A thread
// contributes at most one vote per hero, map, side and section.
const reviewDate='2026-12-18';
const illariThread=reviewSources.push(['r/Overwatch · Illari map choice · Jun 2026',
  'https://www.reddit.com/r/Overwatch/comments/1txoki0/illari_map_choice/'])-1;
for(const [map,scope] of [
  ['kings-row',['defense']],['numbani',['defense']],['midtown',['defense','Capture point']],
  ['rialto',['defense','First stretch']],['circuit-royal'],['eichenwalde']
]){
  mapResearch[map].illari.push(scope?[illariThread,.1,0,scope]:[illariThread,.1]);
}
// The Mobalytics guide specifically calls out the first two points.
mapResearch['blizzard-world'].illari.slice(3).find(([id])=>id===59)
  .splice(2,2,0,['','Capture point','Second stretch']);

// Build a small overlay, keeping hand-reviewed entries unchanged. Replace
// only the same editorial source. A removed hero loses that source's vote.
let liveAdvice=new Map();
const postDates=new Map();
function readResearch(data){
  liveAdvice=new Map();
  postDates.clear();
  if(!data)return;
  function rows(map,hero){
    const key=map+'/'+hero;
    if(!liveAdvice.has(key))liveAdvice.set(key,(mapResearch[map]?.[hero]||[]).slice(3));
    return liveAdvice.get(key);
  }
  function source(label,url){
    const index=reviewSources.findIndex(([,link])=>link===url);
    return index<0?reviewSources.push([label,url])-1:index;
  }
  for(const [map,{picks}] of Object.entries(data.lineups)){
    if(!Object.hasOwn(mapResearch,map)||picks.length!==6||new Set(picks).size!==6||
       !picks.every(key=>Object.hasOwn(heroGuide,key)))continue;
    const slug=map==='grimsvotn'?'watchpoint-grimsvotn':map;
    const id=source('Maps & Codes · Recommended lineup','https://ow-map-guide.com/maps/'+slug+'/');
    for(const hero of Object.keys(heroGuide)){
      const retained=rows(map,hero).filter(r=>r[0]!==id||r[3]);
      if(picks.includes(hero)&&!retained.some(r=>r[0]===id))retained.push([id,.1]);
      liveAdvice.set(map+'/'+hero,retained);
    }
  }
  // Limit a whole forum to one small vote per direction. Multiple replies,
  // likes, and repeated threads cannot turn a player view into consensus.
  for(const {map,hero,side,sign,date,topic,number} of data.posts){
    if(!Object.hasOwn(mapResearch,map)||!Object.hasOwn(heroGuide,hero)||
      !['attack','defense',''].includes(side)||![1,-1].includes(sign)||
      ![topic,number].every(n=>Number.isSafeInteger(n)&&n>0)||
      !/^\d{4}-\d\d-\d\d$/.test(date))continue;
    const url='https://us.forums.blizzard.com/en/overwatch/t/-/'+topic+'/'+number;
    const id=source('Blizzard forums · Player view · '+date,url);
    postDates.set(id,date);
    rows(map,hero).push(side?[id,.09*sign,0,[side]]:[id,.09*sign]);
  }
}
function sourceRecords(map,hero,original){
  return liveAdvice.get(map+'/'+hero)||original;
}
function uniqueOpinions(votes){
  if(!postDates.size)return votes;
  const seen=new Set(),directions=new Set();
  return votes.filter(([id,w])=>{
    if(!postDates.has(id))return true;
    const thread=reviewSources[id][1].split('/').at(-2);
    if(seen.has(thread)||directions.has(Math.sign(w)))return false;
    seen.add(thread);directions.add(Math.sign(w));return true;
  });
}
let reviewState={pending:[],changedKits:[]};
function applyMapUpdates(state=mapUpdates){
  reviewState=state;
  readResearch(state.research);
  for(const hero of state.newHeroes){
    if(!catalog.some(h=>h.key===hero.key))catalog.push({...hero});
  }
  for(const m of state.newMaps){
    if(!modeGuide[m.mode]||mapGuide.some(row=>row.key===m.key))continue;
    mapGuide.push({...m,provisional:true,needs:modeGuide[m.mode][2],
      tip:'Using mode priorities while this map is under review.',
      image:'https://overfast-api.tekrop.fr/static/maps/'+m.key+'.jpg'});
  }
}
function reviewedHero(key){
  return !!heroGuide[key]&&!reviewState.changedKits.includes(key)&&
    !reviewState.pending.some(r=>['kit','roster'].includes(r.kind)&&r.key===key)&&kitAssessment(key).reviewed;
}
function awaitingReview(map,hero,id){
  return reviewState.pending.some(r=>
    ((r.kind==='map'&&r.key===map||r.kind==='hero'&&r.key===hero)&&!(postDates.get(id)>r.since))||
    (['kit','roster'].includes(r.kind)&&r.key===hero)||
    (r.kind==='guide'&&r.key===map+'/'+hero&&reviewSources[id][1]==='https://overwatchmaps.gg/'+map));
}
function updateDescription(){
  const pairs=mapGuide.flatMap(m=>catalog.map(h=>sourceRecords(m.key,h.key,(mapResearch[m.key]?.[h.key]||[]).slice(3))));
  const covered=pairs.filter(r=>r.length).length;
  const report=mapUpdates.research?.report;
  return 'Source scan '+mapUpdates.checked+' · Latest patch seen '+mapUpdates.latest+
    ' · Manual review '+reviewDate+'. Direct advice, including historical sources, covers '+
    covered.toLocaleString('en-US')+' of '+pairs.length.toLocaleString('en-US')+' hero and map pairs.'+
    (report?' GitHub research '+report.checked+' · '+report.guides+' map lineups, '+report.searches+
      ' forum searches, '+report.feed+' recent posts and '+report.posts+' discussion posts checked.'+
      (report.unavailable.length?' '+report.unavailable.length+' source checks incomplete.':''):'')+
    (mapUpdates.pending.length?' '+mapUpdates.pending.length+' update checks pending. Affected advice is paused.':'')+
    (mapUpdates.unavailable.length?' '+mapUpdates.unavailable.length+' sources could not be refreshed.':'');
}
