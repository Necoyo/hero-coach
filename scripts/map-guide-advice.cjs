// Read authored terrain guidance only. The numerical chart, spots tags,
// stats summaries and general tier order are deliberately outside the parser.
const {wait}=require('./map-runtime.cjs');
const parserVersion=2;
const base='https://hardstuckanonymous.com/';
const clean=s=>s.replace(/<[^>]*>/g,' ').replace(/&(?:rsquo|apos|#39);/gi,"'").replace(/&nbsp;/gi,' ').trim();
const compact=s=>s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
const terrain=/\b(?:lanes?|angles?|sightlines?|sight lines?|high ground|low ground|height|ledges?|rooftops?|roofs?|perches|flanks?|corners?|chokes?|cover|covered|rooms?|corridors?|walks?|brawls?|streets?|rotations?|tight|open spaces?|walls?|narrow|payload|range|vertical|mobility|cluttered)\b/i;
const stats=/%|\b(?:win ?rates?|pick ?rates?|numbers|statistics|stats|percent|lowest|highest|bottom|top \d+)\b/i;
const conditional=/\b(?:unless|if|except|only|played from|against|versus|vs|banned|comp|5v5|6v6|stadium|when|depending|enemy team|snipers?|instead|but|however)\b/i;
function guideAdvice(html,hero,maps,sections,lookup){
  const block=html.split('<div class="fitlists">')[1]?.split('</section>')[0];
  const title=block?.match(/class="eyebrow">Suits ([^<]+)</)?.[1];
  if(!title||compact(title)!==compact(hero.name)||!block.includes('>Uphill<'))return null;
  const votes=new Map();
  function include(raw,sign){
    const text=clean(raw);
    if(text.length>240||stats.test(text)||conditional.test(text))return;
    const matches=lookup(text,maps);
    if(!matches.length||matches.length>6)return;
    // A map name (for instance New Queen Street) is not evidence about
    // terrain. Look for an independent explanation after removing names.
    let explanation=text.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g,'')
      .replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ');
    for(const {alias} of matches)explanation=explanation.replaceAll(alias,' ');
    if(!terrain.test(explanation))return;
    const attack=/\b(?:attacking|attack|offense|offence)\b/i.test(text);
    const defense=/\b(?:defending|defense|defence)\b/i.test(text);
    if(attack&&defense)return;
    const side=attack?'attack':defense?'defense':'';
    const ordinal=text.match(/\b(first|second|third|final|last) (?:point|stretch|section|checkpoint)\b/gi)||[];
    if(ordinal.length>1||/\b(?:phase|stage|spawn|bridge|stretch \d|point [abc123]|checkpoint \d|point one|point two)\b/i.test(text))return;
    for(const {key} of matches){
      const mode=maps.find(m=>m.key===key).mode;
      const sided=['escort','hybrid'].includes(mode);
      if(side&&!sided)continue;
      let area='';
      if(ordinal.length){
        if(!sided||matches.length>1)continue;
        area=sections[key]?.[/^first/i.test(ordinal[0])?0:/^second/i.test(ordinal[0])?1:2];
        if(!area)continue;
      }else{
        if(/\b(?:first|second|third|final|last|point|section|checkpoint|stretch)\b/i.test(text))continue;
        const areas=(sections[key]||[]).filter(s=>(' '+text.toLowerCase().replace(/[^a-z0-9 ]/g,' ')+' ').includes(' '+s.toLowerCase()+' '));
        if(areas.length>1)continue;
        area=areas[0]||'';
      }
      const next=[key,sign,side,area],prior=votes.get(key);
      // One source, one vote. Preserve the narrower scope on repeated
      // statements. Conflicting scopes or directions require editorial review.
      if(prior===null)continue;
      if(prior&&(prior[1]!==sign||(prior[2]&&side&&prior[2]!==side)||(prior[3]&&area&&prior[3]!==area))){
        votes.set(key,null);continue;
      }
      if(prior){next[2]||=prior[2];next[3]||=prior[3];}
      votes.set(key,next);
    }
  }
  for(const [kind,score] of [['good',1],['bad',-1]]){
    const list=block.split('<ul class="'+kind+'">')[1]?.split('</ul>')[0];
    if(!list||!list.includes('<li>'))return null;
    for(const [,line] of list.matchAll(/<li>(.*?)<\/li>/gs))include(line,score);
  }
  for(const part of html.split('<div class="mode">').slice(1)){
    const para=part.match(/<p>([^<]+)<\/p>\s*<div class="spots">/)?.[1];
    if(!para)continue;
    for(const line of clean(para).split(/[.!?]\s+/)){
      const positive=/\b(?:are strong|is strong|are among (?:his|her|their) best maps|is (?:his|her|their) best map)\b/i.test(line);
      const negative=/\b(?:are (?:his|her|their) weakest|is (?:his|her|their) weakest|are awkward|is awkward)\b/i.test(line);
      if(positive!==negative)include(line,positive?1:-1);
    }
  }
  return [...votes.values()].filter(Boolean).sort(([a],[b])=>a.localeCompare(b));
}
async function scanGuides(state,maps,heroes,sections,lookup,fetchPage,report){
  const old=state.research?.heroGuides||{};
  const saved=Object.fromEntries(Object.entries(old).filter(([,record])=>record.version===parserVersion));
  const today=Math.floor(Date.parse(state.checked)/86400000);
  const changed=new Set(state.pending.filter(p=>['hero','kit','roster'].includes(p.kind)).map(p=>p.key));
  report.heroGuides=report.tactical=0;
  try{
    const index=await fetchPage(base+'sitemap.xml');
    const slugs=new Set(Array.from(index.matchAll(/<loc>https:\/\/hardstuckanonymous\.com\/heroes\/([a-z0-9-]+)\/<\/loc>/g),r=>r[1]));
    if(slugs.size<25)throw Error('Missing hero index');
    report.listed=heroes.filter(h=>slugs.has(h.key)).length;
    for(const [i,hero] of heroes.entries()){
      const key=hero.key;
      if(!slugs.has(key))continue;
      if(saved[key]&&!changed.has(key)&&i%7!==today%7)continue;
      await wait(1200);
      try{
        const html=await fetchPage(base+'heroes/'+key+'/');
        const entries=guideAdvice(html,hero,maps,sections,lookup);
        if(!entries)throw Error('Unknown guide format');
        report.heroGuides++;
        saved[key]={version:parserVersion,checked:state.checked,entries};
      }catch(error){
        report.unavailable.push('hero-guide/'+key);
        if(error.status===429||error.status===403)break;
      }
    }
  }catch{report.unavailable.push('guide-index');}
  for(const [key,record] of Object.entries(saved)){
    if(today-Date.parse(record.checked)/86400000>14)delete saved[key];
    else report.tactical+=record.entries.length;
  }
  return saved;
}
module.exports={guideAdvice,scanGuides,parserVersion};
