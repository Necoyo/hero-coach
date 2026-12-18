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

let reviewState={pending:[],changedKits:[]};
function applyMapUpdates(state=mapUpdates){
  reviewState=state;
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
    (r.kind==='map'&&r.key===map)||
    (['kit','roster','hero'].includes(r.kind)&&r.key===hero)||
    (r.kind==='guide'&&r.key===map+'/'+hero&&reviewSources[id][1]==='https://overwatchmaps.gg/'+map));
}
function updateDescription(){
  const pairs=mapGuide.flatMap(m=>catalog.map(h=>mapResearch[m.key]?.[h.key]));
  const covered=pairs.filter(r=>r?.length>3).length;
  return 'Source scan '+mapUpdates.checked+' · Latest patch seen '+mapUpdates.latest+
    ' · Advice reviewed through '+reviewDate+'. Direct advice, including historical sources, covers '+
    covered.toLocaleString('en-US')+' of '+pairs.length.toLocaleString('en-US')+' hero and map pairs.'+
    (mapUpdates.pending.length?' '+mapUpdates.pending.length+' update checks pending. Affected advice is paused.':'')+
    (mapUpdates.unavailable.length?' '+mapUpdates.unavailable.length+' sources could not be refreshed.':'');
}
