// Presentation only. Inspect the same profile and benchmark state used by Coach.
// A successful check doesn't mean the publisher has posted the latest matches.
function coachHealth({player,busy,modes,data,career,errors,careerErrors,profileError,peers,globalStats,now}){
 const rows=[];
 const status=(state,label,title,hint)=>({state,label,title,hint,rows});
 if(!player)return status('idle','No profile loaded','Check your profile data','Enter your BattleTag or choose a quick profile.');
 const keys=Object.keys(modes),loaded=keys.filter(key=>data[key]?.stats);
 const pending=()=>status('pending','Update pending','Checking your stats…','Your recommendations will update when the checks finish.');
 if(busy&&!loaded.length)return pending();
 if(!loaded.length)return status('error','Connection issue','Couldn’t load your stats','Check your BattleTag, platform and profile visibility. You can try another source in Advanced connection settings.');
 const available=(name,state,text)=>rows.push({name,state,text});
 let details=0;
 for(const key of keys){
  const entry=data[key],games=entry?.stats?.general?.games_played;
  const count=Number.isFinite(games)?games.toLocaleString('en-US')+(games===1?' game':' games'):'No game count';
  const imported=/file|JSON/i.test(entry?.source);
  const old=!Number.isFinite(entry?.at)||entry.at>now||now-entry.at>48*3600000;
  const note=errors[key]?'Previous data':imported?'Snapshot':old?'Check date':'';
  available(modes[key],!entry||note||!games?'limited':'ok',entry?[count,note].filter(Boolean).join(' · '):'Unavailable');
  const detail=career[key];
  if(entry&&!careerErrors[key]&&detail?.stats&&Object.keys(detail.stats).length&&
     (!detail.source||detail.source===entry.source)&&!(detail.at<entry.at))details++;
 }
 const coverage=(name,value)=>available(name,value,value==='ok'?'Available':value==='pending'?'Checking…':value==='limited'?'Partial':'Unavailable');
 coverage('Hero performance',!details?'missing':details===loaded.length?'ok':'limited');
 coverage('Peer comparisons',peers);
 coverage('Global hero stats',globalStats);
 if(busy)return pending();
 if(keys.every(k=>errors[k]))return status('error','Connection issue','Refresh failed','You’re seeing previously loaded stats. Check your profile visibility or try again later.');
 if(rows.some(r=>r.state==='pending'))return pending();
 if(rows.some(r=>r.state!=='ok')||profileError)return status('limited','Limited data','Some stats are missing or older',
  profileError?'Role ranks could not be refreshed. We use available ranks or the Platinum baseline.':'Your picks use the available data. Refresh later to check for updates.');
 return status('ok','Up to date','Profile checked','New matches may take time to appear on your public profile.');
}

function renderCoachHealth(){
 const key=account.player.toLowerCase()+'|'+account.platform;
 const batch=referenceBatch[key];
 const roles=['support','damage','tank'];
 const coverage=values=>values.every(Boolean)?'ok':values.some(Boolean)?'limited':'missing';
 const ranks=roles.map(role=>metaKey('competitive',roleRank(role)));
 const globalStats=ranks.some(k=>pendingMeta.has(k))?'pending':
   coverage(roles.map((role,i)=>!metaErrors[ranks[i]]&&metaEntry(role)?.rows?.length));
 let peers='missing';
 if(referencePending.has(key)||batch?.state==='loading')peers='pending';
 else if(batch?.state==='ready'){
  const played=catalog.filter(h=>Object.values(data).some(d=>d.stats?.heroes?.[h.key]?.time_played>0));
  const usable=played.some(hero=>{
   const metrics=referenceResult(hero.key)?.current?.metrics;
   return metrics?.deaths&&metrics[hero.role==='support'?'healing':'damage'];
  });
  if(usable)peers=batch.partial?'limited':'ok';
 }
 const health=coachHealth({player:account.player,busy,modes,data,career,errors,careerErrors,profileError,peers,globalStats,now:Date.now()});
 const badge=byId('healthStatus'),rows=byId('healthRows'),action=byId('healthAction');
 badge.dataset.state=health.state;
 if(badge.textContent!==health.label)badge.textContent=health.label;
 byId('healthTitle').textContent=health.title;
 byId('healthHint').textContent=health.hint;
 action.disabled=busy;
 action.querySelector('use').setAttribute('href',account.player?'#reloadIcon':'#person');
 action.querySelector('span').textContent=!account.player?'Load profile':busy?'Refreshing…':'Refresh stats';
 rows.hidden=!health.rows.length;
 rows.replaceChildren(...health.rows.map(({name,state,text})=>{
  const row=node('div'),value=node('dd',text,'health-status');
  value.dataset.state=state;
  row.append(node('dt',name),value);
  return row;
 }));
 const times=Object.values(data).map(d=>d.at).filter(Number.isFinite);
 const stamp=byId('healthTime');
 stamp.hidden=!times.length;
 stamp.textContent=times.length?'Last retrieved · '+date(Math.max(...times)):'';
}

if(typeof module!=='undefined'&&module.exports)module.exports={coachHealth};
