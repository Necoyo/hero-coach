// Hero Coach application section: 02-profile-data.js
function roleRank(role = selectedRole) {
  if (rankOverrides[role] !== "auto") return rankOverrides[role];
  const division = benchmarkRank(profile,account.platform,role).division;
  if (division === "champion") return "grandmaster";
  return ranks[division] ? division : "all";
}
function roleRankLabel(role) {
  if (rankOverrides[role] !== "auto") return ranks[rankOverrides[role]] + " · manual";
  const value = competitiveRankSet(profile,account.platform).roles[role];
  if (!value) return "Rank unknown";
  return (value.division==='ultimate'||value.division==='champion'?'Champion':ranks[value.division] || value.division) + (Number.isFinite(value.tier) ? " " + value.tier : "");
}
const usableMeta=entry=>entry && Date.now()-entry.at<=72*3600000 ? entry : null;
const metaEntry = (role = selectedRole) => usableMeta(metaCache[metaKey("competitive",roleRank(role))]);
const metaFor = (hero,role = selectedRole) => metaEntry(role)?.rows.find(row => row.hero === hero);
function developmentDivision(role,summary=profile,platform=account.platform){
 if(goalRanks[role]!=="auto")return goalRanks[role];
 const known=rankOverrides[role]!=="auto"?rankOverrides[role]:competitiveRankSet(summary,platform).roles[role]?.division;
 const index=rankOrder.indexOf(known);
 return index<0?'master':rankOrder[Math.min(index+1,rankOrder.length-1)];
}
// The meta endpoint combines Grandmaster and Champion, but peer profiles distinguish them.
const goalFor = role => {const target=developmentDivision(role);return target==='champion'?'grandmaster':target;};
const targetFor = hero => {
  const role = catalog.find(item => item.key === hero)?.role || selectedRole;
  return usableMeta(metaCache[metaKey("competitive",goalFor(role))])?.rows.find(row => row.hero === hero);
};
const metaLabel = (role = selectedRole) => account.platform.toUpperCase() + " · " + regions[account.region] + " · Competitive · " + ranks[roleRank(role)];
function combineStats(entries) {
  const validEntries = entries.filter(Boolean);
  if (!validEntries.length) return null;
  const sum = key => {
    const values = validEntries.map(item => item[key]).filter(Number.isFinite);
    return values.length ? values.reduce((a,b)=>a+b,0) : null;
  };
  const completeOutcomes=validEntries.every(item=>item.games_played===0||played(item));
  const result = {games_played:sum("games_played"),games_won:completeOutcomes?sum("games_won"):null,time_played:sum("time_played"),total:{},average:{}};
  for (const key of ["eliminations","assists","deaths","damage","healing"]) {
    const totals = validEntries.map(item=>item.total?.[key]).filter(Number.isFinite);
    result.total[key] = totals.length ? totals.reduce((a,b)=>a+b,0) : null;
    const samples = validEntries.filter(item=>Number.isFinite(item.average?.[key]) && item.time_played > 0);
    const seconds = samples.reduce((total,item)=>total+item.time_played,0);
    result.average[key] = seconds ? samples.reduce((total,item)=>total+item.average[key]*item.time_played,0)/seconds : null;
  }
  result.winrate = result.games_played > 0 && Number.isFinite(result.games_won) ? result.games_won/result.games_played*100 : null;
  result.kda = result.total.deaths > 0 && Number.isFinite(result.total.eliminations) && Number.isFinite(result.total.assists) ? (result.total.eliminations+result.total.assists)/result.total.deaths : null;
  return result;
}
let combinedHero = key => combineStats(Object.values(data).map(entry=>entry.stats.heroes[key]));
const combinedGeneral = () => combineStats(Object.values(data).map(entry=>entry.stats.general));
function validCareer(value) {
  return value && typeof value === "object" && !Array.isArray(value) && Object.values(value).some(hero => hero && typeof hero.game === "object");
}
function accuracyDetails(hero) {
  const samples = Object.entries(career).map(([mode,entry]) => {
    const stats = entry.stats?.[hero];
    return {mode,value:stats?.combat?.weapon_accuracy,time:stats?.game?.time_played};
  }).filter(item => Number.isFinite(item.value) && item.value >= 0 && item.value <= 100 && item.time > 0);
  if (!samples.length) return {value:null,samples};
  const seconds = samples.reduce((total,item)=>total+item.time,0);
  return {value:samples.reduce((total,item)=>total+item.value*item.time,0)/seconds,samples};
}
const accuracy = hero => accuracyDetails(hero).value;
// User input is kept separate from the scoring model and can be edited in the UI.
const model = Object.freeze({personalWeight:100,priorGames:100,minMainGames:20,goalWeight:30,preferencePoints:6,familiarityPoints:3,learningPoints:3});
let ignoredHeroes = new Set();
let profileProvider='auto';
let providerDiagnostics=[];
const providerNames={eu:'OWAPI.EU',overfast:'OverFast'};
const euURL=()=> 'https://owapi.eu/stats/'+account.platform+'/'+encodeURIComponent(account.player)+'/complete';
const snake=key=>String(key??'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/([a-z])(\d)/g,'$1_$2').toLowerCase();
function sourceNumber(value){
  if(Number.isFinite(value))return value;
  if(typeof value!=='string')return null;
  if(/^\d+:\d{2}(?::\d{2})?$/.test(value))return value.split(':').map(Number).reduce((total,part)=>total*60+part,0);
  return /^-?\d+(?:\.\d+)?%?$/.test(value)?Number(value.replace('%','')):null;
}
function heroKeyFromSource(key){
  const clean=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(clean(key)==='allheroes')return 'all-heroes';
  return catalog.find(hero=>clean(hero.key)===clean(key)||clean(hero.name)===clean(key))?.key||snake(key).replaceAll('_','-');
}
function normalizeCareer(raw){
  const out={};
  for(const [hero,stats] of Object.entries(raw||{})){
    if(!stats||typeof stats!=='object')continue;
    const normalized={};
    for(const [group,fields] of Object.entries(stats))if(fields&&typeof fields==='object'&&!Array.isArray(fields)){
      normalized[snake(group)]=Object.fromEntries(Object.entries(fields).map(([key,value])=>[snake(key),sourceNumber(value)]).filter(([,value])=>value!==null));
    }
    out[heroKeyFromSource(hero)]=normalized;
  }
  return out;
}
function sourceSummary(raw,top={},allowPartial=false){
  const choose=(...values)=>values.map(sourceNumber).find(value=>value!==null&&value>=0)??null;
  const game=raw?.game||{},combat=raw?.combat||{},assists=raw?.assists||{},avg=raw?.average||{};
  // The API's topHeroes game counters are preferred: legacy career heroWins may differ.
  const n=choose(top.gamesPlayed,game.games_played);
  // Some OWAPI profiles expose zero placeholder top-card wins despite positive career wins.
  const topWins=choose(top.gamesWon),careerWins=choose(game.games_won,game.game_won);
  const reportedPercent=choose(game.win_percentage,top.winPercentage);
  const reportedWins=topWins===0 && careerWins>0 && reportedPercent>0 ? careerWins : choose(topWins,careerWins);
  const wins=n!==null&&reportedWins!==null&&reportedWins<=n?reportedWins:null;
  const seconds=choose(top.timePlayed,game.time_played);
  if(allowPartial?!(n>0||seconds>0)&&wins===null:n===null||wins===null)return null;
  const stats={games_played:n,games_won:wins,time_played:seconds,total:{},average:{}};
  for(const [key,total,average] of [
    ['eliminations',combat.eliminations,avg.eliminations_avg_per_10_min],['deaths',combat.deaths,avg.deaths_avg_per_10_min],
    ['assists',assists.assists,avg.assists_avg_per_10_min],['damage',combat.hero_damage_done,avg.hero_damage_done_avg_per_10_min],
    ['healing',assists.healing_done,avg.healing_done_avg_per_10_min]]){stats.total[key]=choose(total);stats.average[key]=choose(average);}
  stats.winrate=n>0&&wins!==null?wins/n*100:null;
  stats.kda=stats.total.deaths>0&&Number.isFinite(stats.total.eliminations)&&Number.isFinite(stats.total.assists)?(stats.total.eliminations+stats.total.assists)/stats.total.deaths:null;
  return stats;
}
function adaptEU(payload){
  if(payload?.private===true)throw new Error("OWAPI.EU reports a private profile. Check Career Profile Visibility in the game.");
  if(typeof payload?.name!=='string'||(!payload.quickPlayStats&&!payload.competitiveStats))throw new Error("OWAPI.EU did not return a recognised full profile.");
  if(payload.name.toLowerCase()!==account.player.replace(/-\d+$/,'').toLowerCase())throw new Error("The returned profile name does not match the selected player.");
  const bundle={modes:{},career:{},profile:{username:payload.name,avatar:payload.icon,competitive:{[account.platform]:{}},_fetchedAt:Date.now(),_provider:'OWAPI.EU'}};
  if(Number.isInteger(payload.competitiveStats?.season))bundle.profile.competitive[account.platform].season=payload.competitiveStats.season;
  for(const rating of Array.isArray(payload.ratings)?payload.ratings:[]){
    const role=rankRoleKey(rating.role),rank=normalizeRankRecord({division:rating.group,tier:rating.tier,rank_icon:rating.rankIcon});
    if(!['support','damage','tank','open'].includes(role)||!rank)continue;
    bundle.profile.competitive[account.platform][role]=rank;
  }
  for(const [mode,field] of Object.entries({competitive:'competitiveStats',quickplay:'quickPlayStats'})){
    const source=payload[field];if(!source)continue;
    const career=normalizeCareer(source.careerStats),tops=Object.fromEntries(Object.entries(source.topHeroes||{}).map(([key,value])=>[heroKeyFromSource(key),value]));
    const general=sourceSummary(career['all-heroes']);if(!general)continue;
    const heroes={};
    for(const key of new Set([...Object.keys(career),...Object.keys(tops)]))if(key!=='all-heroes'){
      const stats=sourceSummary(career[key],tops[key],true);if(stats)heroes[key]=stats;
    }
    if(!Object.keys(heroes).length && general.games_played>0)continue;
    bundle.modes[mode]={general,heroes,_season:mode==='competitive'?(source.season??null):null};bundle.career[mode]=career;
  }
  if(!Object.keys(bundle.modes).length)throw new Error("Profile found, but no usable game stats.");
  return bundle;
}
function advancesProfileCounters(current, candidate){
  const games=candidate.games_played-current.games_played;
  const currentTime=current.time_played, candidateTime=candidate.time_played;
  if(games<0||!Number.isFinite(currentTime)||!Number.isFinite(candidateTime))return false;
  const seconds=candidateTime-currentTime;
  // Providers can disagree by a few seconds on the same cumulative playtime.
  return games>0?seconds>=-5:seconds>0;
}
async function loadPersonal(token,signal){
  // Keep the displayed profile intact while the sources are being compared.
  const next={data:{...data},career:{...career},errors:{},profile};
  const diagnostics=[];
  const missing=new Set(Object.keys(modes));let freshProfile=false,roleSummaryAttempted=false;
  for(const mode of missing)next.errors[mode]="Not refreshed yet.";
  const choices=profileProvider==='auto'?['eu','overfast']:[profileProvider];
  for(const source of choices){
    if(token!==generation)return;
    if(!missing.size&&freshProfile)break;
    notice(source==='eu'?"Trying OWAPI.EU for public profile stats…":"Trying OverFast for public profile stats…");
    if(source==='eu'){
      const url=euURL();
      try{
        const payload=await request(url,signal);if(token!==generation)return;
        const bundle=adaptEU(payload);
        for(const mode of [...missing])if(bundle.modes[mode]){
          next.data[mode]={stats:bundle.modes[mode],at:Date.now(),source:'OWAPI.EU',url};
          if(validCareer(bundle.career[mode]))next.career[mode]={stats:bundle.career[mode],at:Date.now(),source:'OWAPI.EU'};else delete next.career[mode];
          missing.delete(mode);delete next.errors[mode];
        }
        next.profile=bundle.profile;freshProfile=true;
        diagnostics.push({name:'OWAPI.EU',url,ok:true,message:"Public profile loaded · "+Object.keys(bundle.modes).map(m=>modes[m]).join(' + ')});
      }catch(error){diagnostics.push({name:'OWAPI.EU',url,ok:false,message:errorText(error)});for(const mode of missing)next.errors[mode]=errorText(error);}
    }else{
      await Promise.all([...missing].map(mode=>loadMode(mode,token,next,signal)));
      if(token!==generation)return;
      for(const mode of [...missing]){
        diagnostics.push({name:'OverFast · '+modes[mode],url:endpoint(mode),ok:!next.errors[mode],message:next.errors[mode]||"Profile stats loaded."});
        if(!next.errors[mode]){missing.delete(mode);delete next.career[mode];}
      }
      if(!roleSummaryAttempted){
        const url='https://overfast-api.tekrop.fr/players/'+encodeURIComponent(account.player)+'/summary';
        const loaded=await loadProfile(url,token,next,signal);
        if(token!==generation)return;
        roleSummaryAttempted=true;freshProfile=freshProfile||loaded;
        diagnostics.push({name:"OverFast · role ranks",url,ok:loaded,message:loaded?"Profile and role ranks loaded.":"Role ranks could not be refreshed."});
      }
    }
  }
  // OWAPI.EU can provide career stats and role ratings separately. In automatic
  // mode, merge OverFast's summary to fill any missing role-specific rank.
  if(profileProvider==='auto'&&freshProfile&&!roleSummaryAttempted){
    notice("Comparing public profile sources…");
    const url='https://overfast-api.tekrop.fr/players/'+encodeURIComponent(account.player)+'/summary',loaded=await loadProfile(url,token,next,signal);
    if(token!==generation)return;
    diagnostics.push({name:"OverFast · role ranks",url,ok:loaded,message:loaded?"Profile and role ranks merged.":"Role ranks could not be refreshed; available profile ranks were kept."});
  }
  if(profileProvider==='auto')for(const mode of Object.keys(modes)){
    if(token!==generation)return;
    const primary=next.data[mode];
    if(primary?.source!=='OWAPI.EU' || next.errors[mode])continue;
    const url=endpoint(mode);
    try{const alternate=await request(url,signal);if(token!==generation)return;
      if(!valid(alternate))throw new Error("No usable alternative stats.");
      const old=primary.stats.general,newer=alternate.general;
      const advanced=advancesProfileCounters(old,newer);
      if(advanced){next.data[mode]={stats:alternate,source:'OverFast',at:Date.now(),url};delete next.career[mode];}
      const reason=newer.games_played>old.games_played?"More games reported. Used OverFast.":"More playtime reported. Used OverFast.";
      diagnostics.push({name:'OverFast · '+modes[mode],url,ok:true,message:advanced?reason:"No advance in comparable counters. Kept OWAPI.EU."});
    }catch(error){diagnostics.push({name:"OverFast · comparison "+modes[mode],url,ok:false,message:errorText(error)});}
  }
  if(token!==generation)return;
  ({data,career,errors,profile}=next);
  profileError=!freshProfile;
  providerDiagnostics=diagnostics;
  for(const mode of Object.keys(modes))if(!errors[mode])delete careerErrors[mode];
}
function renderProviders(){
  byId('profileProvider').value=profileProvider;
  byId('providerDiagnostics').replaceChildren(...providerDiagnostics.map(item=>{
    const row=node('p',item.name+' · '+(item.ok?"Success":"Failed")+' · '+item.message,item.ok?'':'error');
    const link=node('a'," Open source");link.href=item.url;link.target='_blank';link.rel='noopener';row.append(link);return row;
  }));
}

const reviewedKits={"ana":{"abilities":[{"name":"Biotic Rifle","description":"Long-range rifle that heals allies and damages enemies.  Hold to zoom in."},{"name":"Sleep Dart","description":"Fires a dart that puts an enemy to sleep."},{"name":"Biotic Grenade","description":"Throws a grenade that heals and increases healing on allies, while damaging and preventing healing on enemies."},{"name":"Nano Boost","description":"Increases an ally's damage, while reducing damage taken."}],"at":1797014819041},"anran":{"abilities":[{"name":"Zhuque Fans","description":"Hand fans that shoot fiery projectiles."},{"name":"Fan the Flames","description":"Hot wind blast that amplifies burning damage."},{"name":"Dancing Blaze","description":"Dodge all damage while striking nearby enemies, healing yourself for each enemy hit."},{"name":"Inferno Rush","description":"Propel yourself forward and damage enemies you impact."},{"name":"Vermillion Ascent","description":"Charge forward, exploding on impact and instantly igniting enemies."},{"name":"Vermillion Revival","description":"When dead, revive yourself in a fiery explosion."},{"name":"Ignition","description":"Hit enemies with fire attacks to burn them."}],"at":1797014819041},"ashe":{"abilities":[{"name":"The Viper","description":"Semi-automatic rifle.  Hold to zoom in, increasing damage and accuracy but slowing rate of fire."},{"name":"Coach Gun","description":"Blast enemies in front of you and knock yourself backwards."},{"name":"Dynamite","description":"Throw an explosive that detonates after a short delay or immediately when shot."},{"name":"B.O.B.","description":"Deploy Bob. He charges forward and knocks enemies into the air, then attacks with his arm cannons."}],"at":1797014819041},"baptiste":{"abilities":[{"name":"Biotic Launcher","description":"Three-round burst gun.  Lob a healing projectile that heals all allies near the impact."},{"name":"Regenerative Burst","description":"Activate to heal yourself and nearby allies instantly, with additional healing over time. Instant heal is doubled for targets less than half health."},{"name":"Immortality Field","description":"Toss a device that prevents allies from dying. The device can be destroyed."},{"name":"Amplification Matrix","description":"Project a matrix that doubles the damage and healing effects of allied projectiles."},{"name":"Exo Boots","description":"Hold crouch to jump higher."}],"at":1797014819041},"bastion":{"abilities":[{"name":"Configuration: Assault","description":"A slow-moving tank with a powerful rotary cannon."},{"name":"Configuration: Recon","description":"Mobile, with a lightweight and highly accurate weapon."},{"name":"A-36 Tactical Grenade","description":"Fire a bomb that bounces off walls and explodes when it impacts enemies or the ground."},{"name":"Reconfigure","description":"Switch between weapon configurations."},{"name":"Configuration: Artillery","description":"Become immobile and fire up to 3 powerful artillery shells."}],"at":1797014819041},"brigitte":{"abilities":[{"name":"Rocket Flail","description":"Melee weapon with extended range."},{"name":"Repair Pack","description":"Heals an ally for a short duration."},{"name":"Whip Shot","description":"Launch your flail forward to knock an enemy away from you."},{"name":"Barrier Shield","description":"Hold  to deploy a frontal energy barrier."},{"name":"Shield Bash","description":"Available when Barrier Shield is deployed. Dash forward to knock back an enemy."},{"name":"Rally","description":"Gain armor, empower Barrier Shield, and provide extra health to nearby allies."},{"name":"Inspire","description":"Dealing damage to enemies heals nearby allies."}],"at":1797014819041},"cassidy":{"abilities":[{"name":"Peacekeeper","description":"Accurate, powerful revolver.  Wildly fire remaining rounds."},{"name":"Combat Roll","description":"Roll in the direction you're moving to take reduced damage and reload."},{"name":"Flashbang","description":"Hinder enemies in front of you, slowing them and disabling movement abilities."},{"name":"Deadeye","description":"Face off against your enemies. Press Q to lock on, then Q or ABILITY 3 to fire."}],"at":1797014819041},"dmon":{"abilities":[{"name":"Plasma Saber ","description":"Fast energy melee weapon."},{"name":"Portable Fusion Repeater","description":"Heavy machine gun."},{"name":"Power Barrier","description":"Hold  to deploy a frontal energy barrier."},{"name":"Surging Strike","description":"While Power Barrier is deployed, strike forward to damage and push enemies back."},{"name":"Fusion Repeater","description":"Activate a rapid-fire machine gun."},{"name":"Propulsors","description":"Consume fuel to surge in any horizontal direction."},{"name":"Eject!","description":"Eject out of your mech when it is destroyed."},{"name":"Limit Break","description":"Unleash a sweeping slash that grants self overhealth and amplifies damage taken by enemies."},{"name":"Call Mech","description":"Reassemble mech."}],"at":1797014819041},"doctrine":{"abilities":[{"name":"Eternal Scepter","description":"Mid-range weapon that heals allies and damages enemies.  Infused: Fires a larger piercing blast."},{"name":"Infuse","description":"Add a powerful effect to your next ability."},{"name":"Invigorating Drones","description":"Deploy drones to an ally, granting attack speed and healing.  Infused: Also deploy drones to yourself."},{"name":"Shrouded Momentum","description":"Rush horizontally with damage reduction.  Infused: Gain free-flight."},{"name":"Deliverance","description":"Launch a swarm of drones that reduces enemy maximum health and grants allies overhealth."}],"at":1797014819041},"domina":{"abilities":[{"name":"Photon Magnum","description":"Medium-range beam that culminates in a high impact shot."},{"name":"Barrier Array","description":"Construct a segmented barrier."},{"name":"Sonic Repulsors","description":"Push enemies back, stunning them if they hit a wall."},{"name":"Crystal Charge","description":"Project an explosive crystal and reactivate to detonate it."},{"name":"Panopticon","description":"Fire a hard-light barrier that imprisons enemies and detonates on expiration."}],"at":1797014819041},"doomfist":{"abilities":[{"name":"Hand Cannon","description":"Short-range weapon with spread. Reloads automatically."},{"name":"Rocket Punch","description":"Hold to charge then release to launch forward and knock an enemy back. Damage increases if the enemy hits a wall."},{"name":"Seismic Slam","description":"Leap and smash the ground."},{"name":"Power Block","description":"Protect yourself from frontal attacks. Blocking heavy damage empowers Rocket Punch."},{"name":"Meteor Strike","description":"Press Q to leap up into the air. Move the targeting circle, then press ABILITY 3 to strike the targeted area."}],"at":1797014819041},"dva":{"abilities":[{"name":"Fusion Cannons","description":"Automatic short-range spread weapons."},{"name":"Light Gun","description":"Automatic weapon."},{"name":"Boosters","description":"Fly in the direction you are facing."},{"name":"Defense Matrix","description":"Block projectiles in an area in front of you."},{"name":"Micro Missiles","description":"Launch a volley of explosive rockets."},{"name":"Self-Destruct","description":"Eject and overload your mech, causing it to explode after a short time."},{"name":"Call Mech","description":"Call down a new mech."},{"name":"Eject!","description":"Eject out of your mech when it is destroyed."}],"at":1797014819041},"echo":{"abilities":[{"name":"Tri-Shot","description":"Fires 3 shots at once, in a triangle pattern."},{"name":"Sticky Bombs","description":"Fire a volley of sticky bombs that detonate after a delay."},{"name":"Flight","description":"Fly forward quickly and then free-fly briefly."},{"name":"Focusing Beam","description":"Channel a beam for a few seconds. Deals very high damage to targets under half health."},{"name":"Duplicate","description":"Become a copy of the targeted hero. They cannot swap heroes for the duration."},{"name":"Glide","description":"Hold jump to glide while falling."}],"at":1797014819041},"emre":{"abilities":[{"name":"Synthetic Burst Rifle","description":"Three-round burst weapon.  Hold to zoom in, tightening accuracy and increasing fall off range."},{"name":"Cyber Frag","description":"Throw a grenade that detonates shortly after bouncing."},{"name":"Override Protocol","description":"An override initiates, transforming you into a living weapon."},{"name":"Altered Vitals","description":"Passive health regeneration activates sooner and instantly restores 30 health when activated."}],"at":1797014819041},"freja":{"abilities":[{"name":"Bola Shot","description":"Fire an explosive bola. Hitting an enemy wraps them up and pulls in other nearby enemies."},{"name":"Quick Dash","description":"Vault in the direction you're moving and refresh Take Aim."},{"name":"Take Aim","description":"Slow your momentum to take aim with a high speed explosive bolt. Using Quick Dash refreshes Take Aim."},{"name":"Updraft","description":"Launch upward with a gust of wind."}],"at":1797014819041},"genji":{"abilities":[{"name":"Shuriken","description":"Throw an accurate burst of 3 projectiles.  Throw a fan of 3 projectiles in an arc."},{"name":"Deflect","description":"Deflect incoming projectiles towards the direction you are aiming and block melee attacks."},{"name":"Swift Strike","description":"Rapidly dash forward and inflict damage on enemies. Eliminations reset the cooldown."},{"name":"Dragonblade","description":"Unsheathe a deadly melee weapon."},{"name":"Cyber-Agility","description":"Climb on walls and double jump."}],"at":1797014819041},"hanzo":{"abilities":[{"name":"Storm Bow","description":"Hold to charge then release to launch arrows further."},{"name":"Storm Arrows","description":"The next 5 arrows ricochet and fire instantly at reduced damage."},{"name":"Sonic Arrow","description":"Reveals enemies for a short time upon impact."},{"name":"Lunge","description":"Double Jump."},{"name":"Dragonstrike","description":"Launch a deadly Dragon Spirit that devastates enemies it passes through."},{"name":"Wall Climb","description":"Jump at walls to climb up them."}],"at":1797014819041},"hazard":{"abilities":[{"name":"Bonespur","description":"Fire a burst of spikes."},{"name":"Spike Guard","description":"Protect yourself from frontal damage, firing homing spikes at nearby enemies and regenerating ammo."},{"name":"Violent Leap","description":"Lunge forward. Activate again to slash at enemies, knocking them back."},{"name":"Jagged Wall","description":"Launch a spiked wall that damages and knocks back nearby enemies."},{"name":"Downpour","description":"Rain down a torrent of spikes, immobilizing enemies."},{"name":"Vault","description":"Scale short walls and grab ledges."}],"at":1797014819041},"hudson":{"abilities":[{"name":"Stakeout","description":"Enemies that are capturing or contesting the objective are revealed to you."},{"name":"Interrogator","description":"Handgun that fires four simultaneous shots."},{"name":"Weatherproof","description":"Open your unbreakable umbrella to knock back enemies and block incoming damage."},{"name":"Roughhouse","description":"Dash forward and strike enemies, slowing their movement."},{"name":"High Line","description":"Launch a grappling hand that attaches to terrain, swinging you forward."},{"name":"Lights Out","description":"Fire an explosive that plunges the enemy into darkness, limiting their visibility. Increases Hudson's attack and movement speed."}],"at":1797014819041},"illari":{"abilities":[{"name":"Solar Rifle","description":"Long range auto-charging rifle.  Medium range healing beam that consumes solar energy."},{"name":"Captive Sun","description":"Fire an explosive ball of solar energy. Enemies hit are slowed and explode after taking significant damage."},{"name":"Healing Pylon","description":"Deploy a pylon that heals allies."},{"name":"Outburst","description":"Launches you in the direction you are moving, knocking back enemies. Hold jump to go higher."}],"at":1797014819041},"jetpack-cat":{"abilities":[{"name":"Biotic Pawjectiles","description":"Mid-range projectile spread that heals allies and damages enemies."},{"name":"Frenetic Flight","description":"Accelerate in your movement direction. Fuel recovery is slower while carrying another player."},{"name":"Lifeline","description":"Toggle into transport mode, allowing an ally to be towed. Increases movement speed and heals your ally."},{"name":"Purr","description":"Pulsing area heal that increases in frequency over time. Knockback nearby enemies when activated."},{"name":"Catnapper","description":"Dive towards a ground location, knocking down enemies and tethering the nearest one to you."}],"at":1797014819041},"junker-queen":{"abilities":[{"name":"Scattergun","description":"Pump action shotgun."},{"name":"Commanding Shout","description":"Grants temporary health and movement speed to yourself and allies."},{"name":"Carnage","description":"Wound all enemies in front of you, dealing damage over time and reducing the cooldown for each enemy hit."},{"name":"Rampage","description":"Charge forward. Wounds enemies, dealing damage over time and preventing them from being healed."},{"name":"Adrenaline Rush","description":"Heal from all damage over time dealt by wounds."}],"at":1797014819041},"junkrat":{"abilities":[{"name":"Frag Launcher","description":"Bouncing explosive projectile weapon."},{"name":"Concussion Mine","description":"Throw a knockback mine with LSHIFT then detonate it with ABILITY 1."},{"name":"Steel Trap","description":"Place an immobilizing trap."},{"name":"RIP-Tire","description":"Drive and detonate an exploding tire."},{"name":"Total Mayhem","description":"Deals no damage to self with explosives. Drop bombs on death."}],"at":1797014819041},"juno":{"abilities":[{"name":"Mediblaster","description":"Burst fire weapon that heals allies and damages enemies."},{"name":"Pulsar Torpedoes","description":"Press  to lock on, then SECONDARY FIRE to fire homing projectiles. Heals allies over time and damages enemies."},{"name":"Orbital Ray","description":"Call down a ray that travels forward, healing allies and increasing their damage."},{"name":"Hyper Ring","description":"Deploy a ring that increases movement speed of allies that pass through it."},{"name":"Glide Boost","description":"Glide horizontally with increased movement speed."},{"name":"Martian Overboots","description":"While airborne, press SPACE to double jump and hold SPACE to hover."}],"at":1797014819041},"kiriko":{"abilities":[{"name":"Healing Ofuda","description":"Channel a burst of healing talismans that can seek targeted allies."},{"name":"Kunai","description":"Thrown long-ranged projectile."},{"name":"Swift Step","description":"Teleport directly to an ally."},{"name":"Protection Suzu","description":"Throw a protective charm to make allies become briefly invulnerable and cleansed of most negative effects."},{"name":"Kitsune Rush","description":"Summon a fox spirit that rushes forward, accelerating the movement, attack speed, and cooldowns of allies that follow in its path."}],"at":1797014819041},"lifeweaver":{"abilities":[{"name":"Healing Blossom","description":"Hold to charge a healing burst. Release to heal a targeted ally. Passively charges at a reduced rate when not in use."},{"name":"Thorn Volley","description":"Rapidly fires pairs of projectiles."},{"name":"Petal Platform","description":"Throw a platform that springs upwards when stepped on. Resets when not in use."},{"name":"Rejuvenating Dash","description":"Dash towards your traveling direction and lightly heal yourself."},{"name":"Life Grip","description":"Pull an ally to your location, protecting them as they travel."},{"name":"Tree of Life","description":"Place a tree that instantly heals allies upon sprouting and continues healing periodically as it lives."}],"at":1797014819041},"lucio":{"abilities":[{"name":"Sonic Amplifier","description":"Sonic projectile launcher."},{"name":"Crossfade","description":"Switches between two songs: Healing Boost heals nearby allies, and Speed Boost makes nearby allies move faster."},{"name":"Amp It Up","description":"Increase the effectiveness of your current song."},{"name":"Soundwave","description":"Create a short-range blast wave to knock enemies away from you."},{"name":"Sound Barrier","description":"Create temporary extra health for nearby allies."},{"name":"Wall Ride","description":"Jump onto a wall to ride along it."}],"at":1797014819041},"mauga":{"abilities":[{"name":"Overrun","description":"Charge forward and stomp to launch enemies. You are unstoppable while charging."},{"name":"Cardiac Overdrive","description":"Gain damage reduction and nearby allies heal themselves by dealing damage."},{"name":"Berserker","description":"Gain temporary health when dealing critical damage."},{"name":"Cage Fight","description":"Deploy a barrier that traps yourself and enemies."}],"at":1797014819041},"mei":{"abilities":[{"name":"Endothermic Blaster","description":"Short-range spray weapon that slows enemies.  Long-range icicle launcher."},{"name":"Cryo-Freeze","description":"Become invulnerable and heal yourself."},{"name":"Ice Wall","description":"Create a wall in front of you."},{"name":"Blizzard","description":"Launch a weather control drone that freezes enemies in a wide area."}],"at":1797014819041},"mercy":{"abilities":[{"name":"Caduceus Staff","description":"Hold to heal an ally.  Hold to increase an ally's damage inflicted."},{"name":"Caduceus Blaster","description":"Automatic weapon."},{"name":"Guardian Angel","description":"Fly towards an ally. While in flight, Jump launches you forward, and Crouch launches you upward."},{"name":"Resurrect","description":"Revive a dead teammate."},{"name":"Angelic Descent","description":"Fall very slowly."},{"name":"Valkyrie","description":"Gain the ability to fly. Abilities are enhanced."}],"at":1797014819041},"mizuki":{"abilities":[{"name":"Spirit Glaive","description":"Bouncing projectile that damages enemies."},{"name":"Healing Kasa","description":"Throw your hat to bounce it between allies, healing them."},{"name":"Binding Chain","description":"Launch your chain at an enemy, hindering their movement."},{"name":"Katashiro Return","description":"Leap forward, gaining increased movement speed. Reactivate to teleport back."},{"name":"Kekkai Sanctuary","description":"Create a sanctuary that heals allies within and absorbs enemy projectiles that pass through it."},{"name":"Remedy Aura","description":"Heal nearby allies. Grows stronger when damaging and healing others."}],"at":1797014819041},"moira":{"abilities":[{"name":"Biotic Grasp","description":"Hold to heal all allies in front of you. Consumes biotic energy.  Long range beam weapon. Damage dealt heals you and replenishes your biotic energy."},{"name":"Biotic Orb","description":"Launch a bouncing sphere that either heals nearby allies or damages nearby enemies."},{"name":"Fade","description":"Disappear, move faster, and become invulnerable, but you cannot shoot."},{"name":"Coalescence","description":"Fire a beam that heals allies and damages enemies."}],"at":1797014819041},"orisa":{"abilities":[{"name":"Augmented Fusion Driver","description":"Automatic heat based weapon."},{"name":"Energy Javelin","description":"Launch your javelin at an enemy to stun and knock them back. More effective if the enemy hits a wall."},{"name":"Fortify","description":"Gain temporary health, reducing all damage taken and becoming unstoppable."},{"name":"Javelin Spin","description":"Spin your javelin to destroy projectiles and block melee attacks, while also pushing enemies and increasing forward speed."},{"name":"Terra Surge","description":"Sweep in enemies and anchor down, gaining the effects of Fortify and charging up a surge of damage. Use Q to unleash the surge early."}],"at":1797014819041},"pharah":{"abilities":[{"name":"Rocket Launcher","description":"Long-range explosive projectile weapon."},{"name":"Jet Dash","description":"Boost horizontally."},{"name":"Jump Jet","description":"Fly rapidly upwards. Grants some fuel."},{"name":"Concussive Blast","description":"Launch an explosive blast to knock back enemies."},{"name":"Barrage","description":"Launch a continuous volley of mini-rockets."},{"name":"Hover Jets","description":"Hold to hover. Slows falling when fuel is empty. Fuel only regenerates while on the ground."}],"at":1797014819041},"ramattra":{"abilities":[{"name":"Void Accelerator (Omnic Form)","description":"Fire a stream of projectiles."},{"name":"Void Barrier (Omnic Form)","description":"Create a barrier at the targeted location."},{"name":"Pummel (Nemesis Form)","description":"Punch, creating a wave of piercing energy with every swing."},{"name":"Ravenous Vortex","description":"Fire a sphere of energy that detonates on the ground, slowing and pulling down enemies. Re-activate to detonate early."},{"name":"Annihilation","description":"Enter Nemesis Form and create a deadly swarm that lashes out at nearby enemies, persisting longer when damaging enemies."}],"at":1797014819041},"reaper":{"abilities":[{"name":"Hellfire Shotguns","description":"Short-range spread weapons."},{"name":"Shadow Step","description":"Teleport to a targeted location."},{"name":"Wraith Form","description":"Move faster and become invulnerable, but you cannot shoot."},{"name":"Death Blossom","description":"Damage all nearby enemies."},{"name":"The Reaping","description":"Dealing damage heals you."}],"at":1797014819041},"reinhardt":{"abilities":[{"name":"Rocket Hammer","description":"Devastating melee weapon."},{"name":"Charge","description":"Charge forward and smash an enemy against a wall."},{"name":"Fire Strike","description":"Launch a fiery projectile."},{"name":"Barrier Field","description":"Hold  to deploy a frontal energy barrier."},{"name":"Earthshatter","description":"Knock down all enemies in front of you."}],"at":1797014819041},"roadhog":{"abilities":[{"name":"Scrap Gun","description":"Short-range shotgun that fires in two bursts."},{"name":"Trash Compactor","description":"Absorb enemy projectiles, compacting them into an explosive ball of scrap."},{"name":"Chain Hook","description":"Drag a targeted enemy towards you."},{"name":"Take a Breather","description":"Heal yourself and reduce damage taken."},{"name":"Whole Hog","description":"Damage and knock back enemies in front of you."}],"at":1797014819041},"shion":{"abilities":[{"name":"Kira Pistols","description":"Rapid-fire anima pistols."},{"name":"Execution","description":"Fire an X-shaped volley. Hold to tighten its spread."},{"name":"Joyride","description":"Rev your engine. Reactivate to dismount and launch your bike forward."},{"name":"Evade","description":"Dash and briefly gain overhealth."},{"name":"Satsuriku Spree","description":"Rush forward 3 times in a storm of gunfire."}],"at":1797014819041},"sierra":{"abilities":[{"name":"Helix Rifle","description":"Automatic assault weapon. Shoots in a spiral pattern, gaining accuracy with sustained fire."},{"name":"Tracking Shot","description":"Marks an enemy. Helix Rifle shots automatically track marked enemies."},{"name":"Tremor Charge","description":"Throw a charge that creates a shockwave on impact."},{"name":"Anchor Drone","description":"Launch an Anchor Drone. Reactivate to grapple to it."},{"name":"Trailblazer","description":"Deploy a drone that flies forward and drops explosives."}],"at":1797014819041},"sigma":{"abilities":[{"name":"Hyperspheres","description":"Launch two charges which implode after a short duration, dealing damage in an area."},{"name":"Kinetic Grasp","description":"Absorb projectiles in front of you and convert them into extra health."},{"name":"Accretion","description":"Gather a mass of debris and throw it at an enemy to knock them down."},{"name":"Experimental Barrier","description":"Hold to propel a floating barrier; release to stop. Press again to recall the barrier to you."},{"name":"Gravitic Flux","description":"Manipulate gravity to lift enemies into the air and slam them back down."}],"at":1797014819041},"sojourn":{"abilities":[{"name":"Railgun","description":"Rapid firing projectiles that generate energy on hit.  High impact shot that consumes stored energy and pierces enemies."},{"name":"Power Slide","description":"Ground slide that can cancel into a high jump."},{"name":"Disruptor Shot","description":"Launch an energy burst that deals damage to enemies within it."},{"name":"Overclock","description":"Railgun energy auto-charges for a short duration."}],"at":1797014819041},"soldier-76":{"abilities":[{"name":"Heavy Pulse Rifle","description":"Automatic assault weapon."},{"name":"Sprint","description":"Run faster while moving forward."},{"name":"Biotic Field","description":"Deploy a field that heals you and your allies."},{"name":"Helix Rockets","description":"Launch a volley of explosive rockets."},{"name":"Tactical Visor","description":"Automatically aims your weapon at targets in view."}],"at":1797014819041},"sombra":{"abilities":[{"name":"Machine Pistol","description":"Short-range automatic weapon."},{"name":"Hotfix","description":"Heal an ally over time for a set amount of health. Can also freely hack health packs and most enemy deployables."},{"name":"Cyberspace","description":"Launch a projectile that explodes on impact, creating a zone that weakens enemies and heals allies."},{"name":"Translocator","description":"Throw a beacon and teleport to it. Become stealthed for a short duration after teleporting."},{"name":"EMP","description":"Deal damage to all nearby enemies equal to a percentage of their current health, hacking them and destroying barriers around you."}],"at":1797014819041},"symmetra":{"abilities":[{"name":"Photon Projector","description":"Short-range beam weapon with increasing damage.  Hold to charge, release to fire explosive orb."},{"name":"Sentry Turret","description":"Deploy a small turret that damages and slows enemies."},{"name":"Teleporter","description":"Create two temporary teleporters that enable instant travel between them."},{"name":"Photon Barrier","description":"Deploy a massive energy barrier."}],"at":1797014819041},"torbjorn":{"abilities":[{"name":"Rivet Gun","description":"Slow firing, long-ranged weapon.  Inaccurate but powerful short-range weapon."},{"name":"Forge Hammer","description":"Swing to repair your turret or damage an enemy."},{"name":"Deploy Turret","description":"Deploy a self-building turret."},{"name":"Overload","description":"Gain additional extra health as well as improved attack, movement, and reload speed."},{"name":"Molten Core","description":"Create pools of molten slag that damage enemies. Deals additional damage to armor."}],"at":1797014819041},"tracer":{"abilities":[{"name":"Pulse Pistols","description":"Short-range automatic weapons."},{"name":"Blink","description":"Teleport in the direction you are moving."},{"name":"Recall","description":"Travel back in time to your previous location and health."},{"name":"Pulse Bomb","description":"Throw out a powerful sticky explosive."}],"at":1797014819041},"vendetta":{"abilities":[{"name":"Palatine Fang","description":"Hard-light greatsword. Combo swings to end with a destructive overhead slash."},{"name":"Warding Stance","description":"Block with your sword, reducing frontal damage and deflecting melee attacks. Blocking damage depletes energy."},{"name":"Whirlwind Dash","description":"Rush forward into a circular slash."},{"name":"Soaring Slice","description":"Hurl your sword in the direction you are facing and then fly to it."},{"name":"Projected Edge","description":"Available while Warding Stance is active. Consume energy to fire a wide projectile."},{"name":"Sundering Blade","description":"Cleave through most defenses, dealing severe damage to enemies in front of you."}],"at":1797014819041},"venture":{"abilities":[{"name":"SMART Excavator","description":"Launch a seismic charge that bursts after a short distance."},{"name":"Drill Dash","description":"Dash forward while above or underground, pushing enemies back. The cooldown is accelerated while Burrow is active."},{"name":"Burrow","description":"Move underground and become invulnerable. Press or hold  LSHIFT  to emerge and damage enemies."},{"name":"Tectonic Shock","description":"Send out damaging shockwaves."}],"at":1797014819041},"widowmaker":{"abilities":[{"name":"Widow's Kiss","description":"Automatic assault weapon.  Hold for long-ranged sniper weapon."},{"name":"Grappling Hook","description":"Launch a hook that pulls you towards a ledge."},{"name":"Venom Mine","description":"Launch a poison trap."},{"name":"Infra-Sight","description":"Provide your team with a view of the enemy's location."}],"at":1797014819041},"winston":{"abilities":[{"name":"Tesla Cannon","description":"Electric frontal-cone weapon.  Hold to charge, release to fire focused electricity."},{"name":"Jump Pack","description":"Leap forward into the air. Landing on an enemy damages them."},{"name":"Barrier Projector","description":"Deploy a protective energy dome."},{"name":"Primal Rage","description":"Gain immense health, but you can only leap and punch enemies."}],"at":1797014819041},"wrecking-ball":{"abilities":[{"name":"Quad Cannons","description":"Automatic assault weapons."},{"name":"Grappling Claw","description":"Launch a grappling claw to rapidly swing around the area. Enables high speed collisions to damage and knockback enemies."},{"name":"Roll","description":"Transform into a ball and increase maximum movement speed."},{"name":"Piledriver","description":"Slam into the ground below to damage and launch enemies upward."},{"name":"Adaptive Shield","description":"Create temporary extra health that increases with more nearby enemies. Some of the health can be transferred to allies."},{"name":"Minefield","description":"Deploy a massive field of proximity mines."}],"at":1797014819041},"wuyang":{"abilities":[{"name":"Xuanwu Staff","description":"Fire a damaging water orb. Hold to control its trajectory and empower its explosion."},{"name":"Restorative Stream","description":"Place a passive healing stream on an ally. Hold on the target to manually heal at an improved rate, consuming resource."},{"name":"Rushing Torrent","description":"Ride water to move faster and jump higher."},{"name":"Tidal Blast","description":"Protect an ally or yourself with water that detonates after a short duration. The explosion knocks down enemies and massively heals the host target."},{"name":"Guardian Wave","description":"Send a water wave forward that increases the amount of healing received by allies and knocks back enemies."}],"at":1797014819041},"zarya":{"abilities":[{"name":"Particle Cannon","description":"Short-range linear beam weapon.  Energy grenade launcher."},{"name":"Particle Barrier","description":"Create a damage barrier around you."},{"name":"Projected Barrier","description":"Create a damage barrier around an ally."},{"name":"Graviton Surge","description":"Launch a gravity well that pulls enemies to it."},{"name":"Energy","description":"Damage blocked by barriers increases Particle Cannon damage."}],"at":1797014819041},"zenyatta":{"abilities":[{"name":"Orb of Destruction","description":"Energy projectile weapon.  Charge to release more projectiles."},{"name":"Orb of Discord","description":"Launch this orb at an enemy to increase the damage they take."},{"name":"Orb of Harmony","description":"Launch this orb at an ally to heal them."},{"name":"Transcendence","description":"Become invulnerable, move faster, and heal nearby allies."},{"name":"Snap Kick","description":"Quick melee damage increased by 50%, and its knockback is significantly increased."}],"at":1797014819041}};
const heroReview={
  "ana":[-3,"aimed-shot,poke,ally-heal,denial","Precise rifle and dart hits; the grenade provides some leeway but does not replace primary-weapon accuracy."],
  "anran":[2,"projectile,brawl,dive,area","Projectiles and close-range area pressure; engaging and surviving take practice."],
  "ashe":[-3,"aimed-shot,poke,area","Precise rifle hits; dynamite and B.O.B. do not make primary-weapon aim optional."],
  "baptiste":[-1,"burst,poke,ally-heal,area,save","Forgiving healing projectiles, but precise bursts for offensive contribution."],
  "bastion":[-2,"tracking,poke,area","Sustained weapon tracking drives your damage in Assault form too. Grenade splash only helps one part of the kit."],
  "brigitte":[5,"melee,brawl,ally-heal,peel,barrier","Wide flail swings and targeted packs; Whip Shot, spacing and timing remain important."],
  "cassidy":[-3,"aimed-shot,poke","The revolver requires consistent precision; the ultimate does not determine aim comfort."],
  "dmon":[3,"melee,brawl,tracking,barrier","Melee plus a machine gun: partly forgiving, not aim-free."],
  "doctrine":[-1,"aimed-shot,poke,ally-heal,deploy,escape","Aimed mid-range scepter; the infused blast is wider. Drones and Infuse require different timing from a rifle."],
  "domina":[0,"tracking,poke,barrier,control","Barriers, explosive area control and knockback are forgiving. The Photon Magnum beam and finishing shot still need aim."],
  "doomfist":[2,"spread,brawl,dive,control","Spread and area attacks, but combo and movement execution are demanding."],
  "dva":[3,"spread,brawl,dive,peel","Close-range spread and Matrix; range management, tracking and Matrix timing are still required."],
  "echo":[-2,"projectile,tracking,poke,air","Tri-Shot, Sticky Bombs and the beam require different forms of aerial aim."],
  "emre":[-2,"burst,aimed-shot,poke,area","Precise rifle bursts despite the grenade as an area option."],
  "freja":[-3,"aimed-shot,projectile,poke,air","Aimed bolts and fast movement; an explosion does not guarantee easy hits."],
  "genji":[-2,"projectile,brawl,dive","Shuriken, dash confirms and fast target switching; a melee ultimate does not make the base kit low-aim."],
  "hanzo":[-3,"aimed-shot,projectile,poke","Aimed arrows require prediction and precision."],
  "hazard":[3,"spread,brawl,dive,control","Spikes and homing guard provide leeway; leap and wall require good timing."],
  "hudson":[0,"spread,brawl,dive,barrier,control","The four-shot handgun still needs to be lined up. The close-range dash and umbrella offer some leeway."],
  "illari":[-3,"aimed-shot,poke,ally-heal,deploy,peel","The rifle requires precise hits; the pylon and healing beam do not replace that offensive contribution."],
  "jetpack-cat":[2,"spread,projectile,ally-heal,air,peel","Projectile spread and area healing offer some leeway. Hitting allies and enemies while flying still takes aim."],
  "junker-queen":[0,"spread,brawl,sustain","The axe and shotgun offer some leeway. Knife hits and accurately placed shotgun follow-up matter for securing picks."],
  "junkrat":[4,"projectile,area,poke,control","Explosive projectiles offer leeway; direct hits, trajectories and spacing still require practice."],
  "juno":[-1,"burst,ally-heal,air,speed","Lock-on torpedoes help, but Mediblaster needs consistent aim to heal and deal damage between cooldowns."],
  "kiriko":[-1,"aimed-shot,projectile,ally-heal,save,escape","Homing healing is forgiving; offensive kunai and Suzu timing still require skill."],
  "lifeweaver":[4,"ally-heal,save,projectile,escape","Targeted blossoms reduce healing aim demands; thorns, Grip and Platform have their own requirements."],
  "lucio":[3,"projectile,brawl,ally-heal,speed,peel","Healing and speed auras and close-range knockback work with little aim. Landing sonic projectiles remains a separate skill."],
  "mauga":[-1,"tracking,brawl,sustain","Sustained tracking is required; hitting a large tank does not prove effective pressure on vulnerable targets."],
  "mei":[4,"tracking,brawl,projectile,control,barrier","A forgiving close-range spray and area control cover a lot of her job. Long-range icicles still need aim."],
  "mercy":[6,"ally-heal,boost,save,air","Staff healing and damage boost require little weapon precision; positioning, target selection and movement matter greatly."],
  "mizuki":[0,"projectile,ally-heal,control,escape","Healing bounces help, while the glaive and chain require aim and prediction."],
  "moira":[6,"tracking,brawl,ally-heal,area,escape","Wide healing and a forgiving damage beam; resource management and Fade timing remain essential."],
  "orisa":[-1,"tracking,projectile,brawl,control","Her primary weapon needs projectile tracking. Landing the javelin is also a key part of her impact."],
  "pharah":[2,"projectile,area,poke,air","Explosions offer leeway, but aerial movement and rocket prediction take practice."],
  "ramattra":[-1,"tracking,projectile,poke,brawl,barrier","Pummel is forgiving up close. The Void Accelerator needs sustained projectile tracking, and positioning the Vortex matters."],
  "reaper":[3,"spread,brawl,dive,escape","Close-range shotguns offer leeway; tracking and correct spacing remain crucial."],
  "reinhardt":[6,"melee,brawl,barrier,control","Wide hammer swings; Fire Strike, Charge and space control remain distinct skills."],
  "roadhog":[-1,"spread,brawl,control,sustain","Spread helps up close, but landing the aimed hook and following up with accurate shots drive his picks."],
  "shion":[-1,"tracking,spread,brawl,dive","Pistol tracking and tighter Execution spread alongside high mobility."],
  "sierra":[-1,"tracking,poke,area","Aim assistance begins after landing Tracking Shot. The rifle still needs tracking between marks."],
  "sigma":[3,"projectile,area,poke,barrier,peel","Imploding Hyperspheres provide hit leeway; range, ricochets and Accretion remain important."],
  "sojourn":[-3,"tracking,aimed-shot,projectile,poke","Tracking charges the railgun; precise high-impact shots remain a core requirement."],
  "soldier-76":[-2,"tracking,poke,area,sustain","The rifle needs sustained tracking to apply pressure. Rockets and self-healing give situational leeway."],
  "sombra":[0,"tracking,brawl,ally-heal,area,escape","The current support kit combines healing utility with close-range tracking and zone placement."],
  "symmetra":[3,"tracking,brawl,projectile,deploy","Turrets and explosive orbs offer leeway; beam tracking remains important."],
  "torbjorn":[3,"projectile,poke,spread,deploy,area","The turret covers some pressure and the close-range spread helps. You still need to land aimed rivets at range."],
  "tracer":[-3,"tracking,brawl,dive,escape","Close-range tracking while moving rapidly; short range does not mean low aim demands."],
  "vendetta":[5,"melee,brawl,dive,barrier","The greatsword and wide attacks reduce precision demands; engaging, blocking and escaping take practice."],
  "venture":[4,"projectile,area,brawl,dive,escape","Short range and bursting charges offer leeway; cooldown and engagement planning remain necessary."],
  "widowmaker":[-4,"aimed-shot,poke","Sniper hits are central; the poison mine does not change that requirement."],
  "winston":[6,"area,brawl,dive,barrier","The frontal-cone Tesla offers leeway; charged shots and jump/barrier timing remain distinct skills."],
  "wrecking-ball":[0,"tracking,brawl,dive,control","Roll and slams provide area pressure, but cannons and grapple execution remain demanding."],
  "wuyang":[0,"projectile,area,ally-heal,save","The healing stream is forgiving, while guiding and landing water orbs calls for deliberate aim."],
  "zarya":[-1,"tracking,brawl,projectile,barrier","Bubbles give aim-independent value, but dealing damage relies on tracking with the beam and leading grenades."],
  "zenyatta":[-2,"aimed-shot,projectile,poke,ally-heal,boost","Harmony is easy to apply; offensive orbs and volleys still require precise aim."]
};
