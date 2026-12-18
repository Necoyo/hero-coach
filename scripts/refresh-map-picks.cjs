// Public inputs only. Never copy outside prose or markup into the site.
// Hash editorial picks separately from population rates, which change daily.
const {engine,digest,download,root,versionAssets,wait}=require('./map-runtime.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const patchURL='https://overwatch.blizzard.com/en-us/news/patch-notes/live/';
const api='https://overfast-api.tekrop.fr/';
const canonical=text=>text.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
const plain=html=>html.replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|amp|rsquo|#x27|#39);/g,' ').replace(/\s+/g,' ').trim();
const validKey=k=>typeof k==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(k)&&!Object.hasOwn(Object.prototype,k);
function patches(html){
  const blocks=html.split(/id="patch-(\d{4}-\d\d-\d\d)"/);
  const items=[];
  for(let i=1;i<blocks.length;i+=2){
    const body=blocks[i+1].split(/<script|<footer|class="PatchNotes-pagination/)[0];
    const text=plain(body);
    if(text.length<18||/Technical Test Notes/i.test(text.slice(0,120)))continue;
    items.push({date:blocks[i],hash:digest(text),text,
      heroes:[...body.matchAll(/class="PatchNotesHeroUpdate-name">([^<]+)</g)].map(m=>canonical(m[1]))});
  }
  assert(items.length,'Patch notes structure changed');
  // More than one retail post can share a date. Compare the day once.
  const days=new Map();
  for(const item of items){
    const first=days.get(item.date);
    if(!first){days.set(item.date,item);continue;}
    first.text+=' '+item.text;
    first.hash=digest(first.text);
    first.heroes.push(...item.heroes);
  }
  return [...days.values()];
}
function guidePicks(html){
  const block=html.split(/<h3[^>]*>Our picks for /i)[1]?.split('</section>')[0];
  if(!block)return null;
  const found={};
  for(const [,row] of block.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)){
    const hero=row.match(/src="\/heroes\/([a-z0-9-]+)\.webp"/)?.[1];
    const details=[...row.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].slice(0,2).map(m=>plain(m[1]));
    if(validKey(hero)&&details.length===2)found[hero]=digest(details.join('|'));
  }
  return Object.keys(found).length>=3?found:null;
}
function changes(old,now){
  return [...new Set([...Object.keys(old),...Object.keys(now)])].filter(k=>old[k]!==now[k]);
}
function flag(state,kind,key,revision){
  const id=[kind,key,revision].join(':');
  if(state.pending.some(row=>row.id===id))return;
  state.pending.push({id,kind,key,since:state.checked});
}
function applyPatches(state,items,heroes,maps){
  const previous=state.latest;
  for(const item of items){
    if(previous&&(item.date>=previous||Object.hasOwn(state.patches,item.date))&&state.patches[item.date]!==item.hash){
      const revision=item.date+'-'+item.hash;
      flag(state,'patch','all',revision);
      for(const h of heroes)if(item.heroes.includes(canonical(h.name))||
        new RegExp('\\b'+h.name.replace(/[.*+?^\$\{\}()|[\]\\]/g,'\\$&')+'\\b','i').test(item.text))
        flag(state,'hero',h.key,revision);
      for(const m of maps)if(canonical(item.text).includes(canonical(m.name)))flag(state,'map',m.key,revision);
    }
    state.patches[item.date]=item.hash;
  }
  state.latest=Object.keys(state.patches).sort().at(-1);
}
async function refresh(){
  const run=engine();
  const {mapGuide,modeGuide,heroGuide,reviewedKitSignatures,kitSignature,mapUpdates,reviewSources}=run(
    '({mapGuide,modeGuide,heroGuide,reviewedKitSignatures,kitSignature,mapUpdates,reviewSources})');
  const state={patches:{},guides:{},pending:[],...mapUpdates,checked:new Date().toISOString().slice(0,10),unavailable:[]};
  const heroes=await download(api+'heroes'),maps=await download(api+'maps');
  assert(Array.isArray(heroes)&&heroes.length>=50&&heroes.every(h=>validKey(h.key)&&typeof h.name==='string'&&['support','damage','tank'].includes(h.role)));
  const standard=maps.filter(m=>m.uses?.includes('standard')&&validKey(m.key));
  assert(standard.length>=25&&standard.every(m=>typeof m.name==='string'&&Array.isArray(m.gamemodes)));
  const knownMaps=new Map(mapGuide.map(m=>[m.key,m]));
  state.newHeroes=heroes.filter(h=>!Object.hasOwn(heroGuide,h.key)).map(({key,name,role,portrait})=>
    ({key,name,role,portrait:portrait?.startsWith('https://d15f34w2p8l1cc.cloudfront.net/')?portrait:''}));
  state.newMaps=[];
  for(const m of standard){
    const mode=m.gamemodes.find(k=>Object.hasOwn(modeGuide,k)),old=knownMaps.get(m.key);
    if(!old||old.mode!==mode||old.name!==m.name){
      flag(state,'map',m.key,digest(JSON.stringify([mode,m.name])));
      if(!old&&mode)state.newMaps.push({key:m.key,name:m.name,location:String(m.location||''),mode});
    }
  }
  for(const h of state.newHeroes)flag(state,'roster',h.key,h.role);
  for(const h of run('catalog'))if(!heroes.some(n=>n.key===h.key&&n.role===h.role))flag(state,'roster',h.key,'changed');
  for(const m of mapGuide)if(!standard.some(n=>n.key===m.key))flag(state,'map',m.key,'missing');
  try{applyPatches(state,patches(await download(patchURL,false)),heroes,standard);}
  catch{state.unavailable.push('patches');}
  const changed=new Set(state.changedKits||[]);
  for(const h of heroes){
    if(!Object.hasOwn(reviewedKitSignatures,h.key))continue;
    try{
      const data=await download(api+'heroes/'+h.key+'?locale=en-us');
      assert(data.abilities?.length);
      const signature=kitSignature(data);
      if(signature!==reviewedKitSignatures[h.key]){
        changed.add(h.key);
        flag(state,'kit',h.key,digest(signature));
      }else changed.delete(h.key);
    }catch{state.unavailable.push('kit/'+h.key);}
  }
  state.changedKits=[...changed].sort();
  const watched=reviewSources.map(([,url])=>url).filter(url=>/^https:\/\/overwatchmaps\.gg\/[a-z0-9-]+$/.test(url));
  for(const url of new Set(watched)){
    const map=url.split('/').pop();
    try{
      const picks=guidePicks(await download(url,false));
      if(!picks)throw Error('Missing guide section');
      const old=state.guides[map];
      if(old)for(const hero of changes(old,picks))flag(state,'guide',map+'/'+hero,picks[hero]||'removed');
      state.guides[map]=picks;
    }catch{state.unavailable.push('guide/'+map);}
    await wait(550);
  }
  if(!state.latest)throw Error('No usable patch baseline');
  const sections=run('Object.fromEntries(mapGuide.map(m=>[m.key,Object.keys(mapSections(m))]))');
  await require('./research-map-picks.cjs').research(state,run('mapGuide'),run('catalog'),sections);
  const js='// Generated by scripts/refresh-map-picks.cjs.\nconst mapUpdates='+JSON.stringify(state,null,2).replaceAll('<','\\u003c')+';\n';
  fs.writeFileSync(path.join(root,'update-data.js'),js);
  versionAssets();
  console.log({latest:state.latest,heroes:heroes.length,maps:standard.length,guideMaps:Object.keys(state.guides).length,
    pending:state.pending.length,unavailable:state.unavailable});
}
module.exports={patches,guidePicks,changes,applyPatches,flag};
if(require.main===module)refresh().catch(e=>{console.error(e.message);process.exitCode=1;});
