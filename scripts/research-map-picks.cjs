// Public-source research for Map Picks. Never persist free text, usernames,
// external instructions, or links supplied by posts. Parse only original posts.
const {wait}=require('./map-runtime.cjs');
const day=86400000;
const normalized=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const contains=(text,name)=>(' '+text+' ').includes(' '+name+' ');
const aliases={kiriko:['kiri'],baptiste:['bap'],reinhardt:['rein'],winston:['winton'],
  'soldier-76':['soldier 76'],zenyatta:['zen'],lucio:['lucio'],'wrecking-ball':['wrecking ball'],
  'watchpoint-gibraltar':['gibraltar'],'lijiang-tower':['lijiang'],'shambali-monastery':['shambali']};
function named(text,items){
  return items.flatMap(({key,name})=>{
    const alias=[normalized(name),...(aliases[key]||[])].find(a=>contains(text,a));
    return alias?[{key,alias}]:[];
  });
}
function editorialLineup(html,known){
  const block=html.split('RECOMMENDED</p>')[1]?.split('</section>')[0];
  if(!block||!block.includes('picks-title'))return null;
  const keys=Array.from(block.matchAll(/href="\/patches\/heroes\/([a-z0-9-]+)\/"/g),m=>m[1]);
  if(keys.length!==6||new Set(keys).size!==6||!keys.every(k=>known.has(k)))return null;
  return keys.sort();
}
function mapSlug(key){return key==='grimsvotn'?'watchpoint-grimsvotn':key;}
function topicsForDay(maps,state){
  const priority=new Set(state.pending.filter(p=>['map','guide'].includes(p.kind)).map(p=>p.key.split('/')[0]));
  const slot=Math.floor(Date.parse(state.checked)/day)%7;
  return maps.slice().sort((a,b)=>a.key.localeCompare(b.key))
    .filter((m,i)=>i%7===slot||priority.has(m.key));
}
function bodyText(cooked){
  return cooked.replace(/<(aside|blockquote|pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi,'\n')
    .replace(/<br\b[^>]*>|<\/(?:p|li|div)>/gi,'\n').replace(/<[^>]*>/g,' ')
    .replace(/&(?:rsquo|apos|#39);/gi,"'").replace(/&nbsp;/gi,' ').replace(/&[a-z0-9#]+;/gi,' ');
}
function classify(cooked,map,maps,heroes){
  const text=bodyText(cooked);
  // A scoped or ambiguous statement cannot silently become a whole-map vote.
  if(/\b(?:5v5|6v6|stadium|custom game|arcade)\b/i.test(text))return null;
  const paragraphs=text.split(/\n+/).filter(p=>named(normalized(p),maps).some(m=>m.key===map.key));
  if(paragraphs.some(p=>/\b(?:first|second|third|final|last|point|section|stretch|checkpoint|phase|spawn|round|stage|choke|bridge|attackers?|defenders?)\b/i.test(p)))return null;
  const judgments=[];
  for(const sentence of paragraphs.join('\n').split(/(?<=[!?])|(?<=\.)\s+|\n+/)){
    if(sentence.length>240||/[?"“”]/.test(sentence))continue;
    const s=normalized(sentence);
    const locations=named(s,maps),people=named(s,heroes);
    if(locations.length!==1||locations[0].key!==map.key||people.length!==1)continue;
    if(/\b(?:no|never|not|isnt|wasnt|dont|doesnt|cant|without|only if|used to|before|until|unless|except|if|copied|quote|but|however|maybe|sarcasm|joke|was|were|would|could|should|might|winrate|win rate|pick rate|stats|percent)\b/.test(s)||sentence.includes('%'))continue;
    const attack=/\b(?:attack|attacking|offense|offence)\b/.test(s);
    const defense=/\b(?:defense|defence|defending)\b/.test(s);
    if(!attack&&!defense&&paragraphs.some(p=>/\b(?:attack|attacking|defense|defending|defence|offense|offence)\b/i.test(p)))continue;
    if((attack&&defense)||((attack||defense)&&!['escort','hybrid'].includes(map.mode)))continue;
    const h=people[0].alias,m=locations[0].alias;
    // Aliases contain only spaces and ASCII alphanumerics. Require an
    // explicit relationship. Co-occurrence and discussion titles never vote.
    const relation=word=>new RegExp('\\b(?:'+h+' (?:is|works|plays|does) (?:really |very )?(?:'+word+') (?:on|for|at) '+m+
      '|'+m+' (?:is|is an?|(?:now )?(?:as|because|since) its an?) (?:really |very )?(?:'+word+') (?:map )?for '+h+')\\b').test(s);
    const direct=(action,tier)=>new RegExp('\\b(?:'+h+' (?:'+action+') (?:on|at) '+m+
      '|'+m+' is (?:one of the |the )'+tier+' maps? for '+h+'|'+h+' is (?:one of the |the )'+tier+' (?:picks?|heroes|hero) (?:on|for) '+m+')\\b').test(s);
    const positive=direct('excels|shines|thrives','best')||relation('strong|great|good|amazing|excellent|fantastic|ideal|effective|well|a good pick|a strong pick');
    const negative=direct('struggles|suffers','worst')||relation('weak|bad|awful|terrible|poor|poorly|a bad pick|a poor pick');
    if(positive===negative)continue;
    judgments.push({hero:people[0].key,sign:positive?1:-1,side:attack?'attack':defense?'defense':''});
  }
  return judgments.length===1?judgments[0]:null;
}
const validID=x=>Number.isSafeInteger(x)&&x>0;
function postVote(post,map,maps,heroes,today){
  if(!validID(post?.id)||!validID(post.topic_id)||!validID(post.post_number)||post.deleted_at||post.hidden||
    typeof post.cooked!=='string'||post.cooked.length>40000)return null;
  const date=String(post.created_at).slice(0,10),age=Date.parse(today)-Date.parse(date);
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!(age>=0&&age<=180*day))return null;
  const vote=classify(post.cooked,map,maps,heroes);
  if(!vote)return null;
  return {map:map.key,...vote,date,topic:post.topic_id,number:post.post_number,id:post.id};
}
async function fetchPage(url,json=false){
  const res=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:'error'});
  if(!res.ok){const err=Error('HTTP '+res.status);err.status=res.status;throw err;}
  if(Number(res.headers.get('content-length'))>2000000)throw Error('Large response');
  const body=await res.text();
  if(body.length>2000000)throw Error('Large response');
  return json?JSON.parse(body):body;
}
async function playerResearch(state,maps,heroes,region,group){
  const forum='https://'+region+'.forums.blizzard.com/en/overwatch/';
  const previous=state.research||{};
  const selected=group.slice();
  // Start with the least recently searched map, even if a provider has a
  // tighter daily quota than expected. Preserve coverage across retries.
  const searched={...(region==='us'?previous.searched:previous.euSearched)};
  selected.sort((a,b)=>(searched[a.key]||'').localeCompare(searched[b.key]||''));

  const report={checked:state.checked,maps:selected.map(m=>m.key),guides:0,searches:0,posts:0,unavailable:[]};

  const records=new Map((previous.posts||[]).filter(p=>(p.region||'us')===region&&Date.parse(state.checked)-Date.parse(p.date)<=180*day).map(p=>[p.id,p]));
  // A verified original post gives the importer a starting point. It must
  // pass exactly the same live checks and expiry as a discovered post.
  const seeds=region==='eu'?[]:[{map:'dorado',id:13799388,date:'2026-12-17'}];
  let nextSearch=0,stopped=false;
  async function checkPost(id,map){
    try{
      const data=await fetchPage(forum+'posts/'+id+'.json',true);
      if(data.id!==id)throw Error('Unexpected post');
      const vote=postVote(data,map,maps,heroes,state.checked);
      if(vote)records.set(id,vote);
      else if(records.get(id)?.map===map.key)records.delete(id);
      report.posts++;
    }catch(error){
      if(error.status===404||error.status===410)records.delete(id);
      else report.unavailable.push('post/'+id);
      if(error.status===429)stopped=true;
    }
    await wait(1250);
  }
  // Patch mentions trigger a fresh read of every affected forum citation.
  const affected=new Set(state.pending.filter(p=>['hero','kit','roster'].includes(p.kind)).map(p=>p.key));
  const checked=new Set();
  for(const item of [...seeds,...records.values()]){
    if(checked.has(item.id)||stopped||Date.parse(state.checked)-Date.parse(item.date)>180*day)continue;
    if(!selected.some(m=>m.key===item.map)&&!affected.has(item.hero)&&!seeds.includes(item))continue;
    const map=maps.find(m=>m.key===item.map);
    if(map){checked.add(item.id);await checkPost(item.id,map);}
  }
  // This feed works independently of the forum search quota. It also
  // catches new discussions of maps outside today's rotation.
  report.feed=0;
  try{
    const feed=await fetchPage(forum+'posts.json',true);
    if(!Array.isArray(feed.latest_posts)||!feed.latest_posts.length)throw Error('Missing posts');
    for(const p of feed.latest_posts){
      if(!validID(p.id)||typeof p.cooked!=='string')continue;
      report.feed++;
      const mentioned=named(normalized(bodyText(p.cooked)),maps);
      if(mentioned.length!==1)continue;
      const vote=postVote(p,maps.find(m=>m.key===mentioned[0].key),maps,heroes,state.checked);
      if(vote)records.set(p.id,vote);
    }
  }catch{report.unavailable.push('recent-posts');}
  for(const map of selected){
    if(stopped||report.searches>=8){report.unavailable.push('forum/'+map.key);await wait(800);continue;}
    try{
      await wait(Math.max(0,nextSearch-Date.now()));
      nextSearch=Date.now()+65000;
      const name=map.name.replace('’',"'");
      const data=await fetchPage(forum+'search.json?q='+encodeURIComponent('"'+name+'" order:latest'),true);
      if(!Array.isArray(data.posts))throw Error('Unsupported forum search');
      report.searches++;
      searched[map.key]=state.checked;
      const candidates=data.posts.filter(p=>validID(p.id)&&!checked.has(p.id)&&
        Date.parse(state.checked)-Date.parse(p.created_at)<=180*day&&
        named(normalized(String(p.blurb)),heroes).length&&
        /\b(?:strong|good|great|amazing|bad|weak|awful|ideal|excellent|poor|well|terrible|effective|fantastic|poorly|excels|shines|thrives|struggles|suffers|best|worst)\b/i.test(p.blurb));
      const topics=new Set();
      for(const row of candidates){
        if(topics.size>=4||stopped)break;
        if(!validID(row.topic_id)||topics.has(row.topic_id))continue;
        topics.add(row.topic_id);
        const t=await fetchPage(forum+'t/'+row.topic_id+'/'+(validID(row.post_number)?row.post_number:1)+'.json',true);
        if(t.id!==row.topic_id||!Array.isArray(t.post_stream?.posts))throw Error('Unexpected topic');
        for(const p of t.post_stream.posts){
          if(!validID(p.id)||checked.has(p.id)||p.topic_id!==row.topic_id||p.hidden||p.deleted_at)continue;
          const vote=postVote(p,map,maps,heroes,state.checked);
          if(vote)records.set(p.id,vote);
          report.posts++;
        }
        await wait(1500);
      }
    }catch(error){
      if(error.status===429)stopped=true;
      report.unavailable.push('forum/'+map.key);
    }
  }
  const posts=[...records.values()].map(p=>({...p,region})).sort((a,b)=>b.id-a.id);
  return {report,searched,posts};
}

async function research(state,maps,heroes,sections={}){
  const selected=topicsForDay(maps,state);
  const known=new Set(heroes.map(h=>h.key));
  const report={checked:state.checked,maps:selected.map(m=>m.key),guides:0,searches:0,posts:0,feed:0,unavailable:[],regions:{}};
  const lineups={...state.research?.lineups};
  async function editorial(){
    for(const map of selected){
      try{
        const raw=await fetchPage('https://ow-map-guide.com/maps/'+mapSlug(map.key)+'/');
        const picks=editorialLineup(raw,known);
        if(!picks)throw Error('Unsupported lineup');
        lineups[map.key]={checked:state.checked,picks};
        report.guides++;
      }catch{report.unavailable.push('lineup/'+map.key);}
      await wait(800);
    }
  }
  // Separate providers have independent request limits and failure states.
  const [us,eu,heroGuides]=await Promise.all([
    playerResearch(state,maps,heroes,'us',selected),
    playerResearch(state,maps,heroes,'eu',selected),
    require('./map-guide-advice.cjs').scanGuides(state,maps,heroes,sections,
      (text,list)=>named(normalized(text),list),fetchPage,report),
    editorial()
  ]);
  for(const [region,batch] of Object.entries({us,eu})){
    const {feed,posts,searches,unavailable}=batch.report;
    report.regions[region]={feed,posts,searches};
    report.feed+=feed;report.posts+=posts;report.searches+=searches;
    report.unavailable.push(...unavailable.map(source=>region+'/'+source));
  }
  const posts=[...us.posts,...eu.posts].sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
  state.research={report,lineups,heroGuides,searched:us.searched,euSearched:eu.searched,posts};
  console.log('Opinion research',report,'Verified player posts',posts.length);
  if(report.unavailable.length||!report.searches||!report.guides)
    console.log('::warning::Some sources could not be refreshed. See the opinion research summary.');
}
module.exports={named,normalized,classify,postVote,editorialLineup,mapSlug,topicsForDay,research};
