// Hero Coach application section: 07-account-controls.js
function setAccount(next,enablePersonal = false) {
  lastIgnored=null;byId("dismissalFeedback").hidden=true;
  persist();
  generation++;
  providerDiagnostics=[];
  updateEvidence="No comparison for this profile yet.";
  account = next;
  selectedHero=null;
  // Keep the aim preference when changing player.
  data = {};
  errors = {};
  profile = null;
  profileError = false;
  career = {};
  for (const key of Object.keys(careerErrors)) delete careerErrors[key];



  goalRanks = {support:"auto",damage:"auto",tank:"auto"};
  rankOverrides = {support:"auto",damage:"auto",tank:"auto"};
  const saved = savedAccounts[accountKey()];
  restoreIgnored(saved?.ignoredHeroes);
  for (const mode of Object.keys(modes)) if (valid(saved?.data?.[mode]?.stats)) data[mode] = {...saved.data[mode],source:saved.data[mode].source||"Saved locally"};
  profile = saved?.profile || null;
  for (const role of ["support","damage","tank"]) {
    if (saved?.goalRanks?.[role] === "auto" || (ranks[saved?.goalRanks?.[role]] && saved.goalRanks[role] !== "all")) goalRanks[role] = saved.goalRanks[role];
    if (saved?.rankOverrides?.[role] === "auto" || ranks[saved?.rankOverrides?.[role]]) rankOverrides[role] = saved.rankOverrides[role];
  }
  for (const mode of Object.keys(modes)) if (validCareer(saved?.career?.[mode]?.stats)) career[mode] = saved.career[mode];
  byId("battletag").value = displayTag().split("#")[0]; byId("tagNumber").value = displayTag().split("#")[1];
  byId("platform").value = account.platform;
  byId("region").value = account.region;
  persist();
  render();
}
const siteUpdateParam = "hero-coach-update";
function siteAssets(page) {
  const elements = page.querySelectorAll('script[src^="assets/js/"], link[rel="stylesheet"][href^="assets/css/"]');
  return Array.from(elements, element => element.getAttribute("src") || element.getAttribute("href")).join("\n");
}
async function reloadUpdatedSite() {
  if (!["http:", "https:"].includes(location.protocol)) return false;
  const url = new URL(location.href);
  url.searchParams.set(siteUpdateParam, String(Date.now()));
  try {
    const response = await fetch(url, {cache:"no-store", mode:"same-origin", signal:AbortSignal.timeout(2500)});
    if (!response.ok) return false;
    const page = new DOMParser().parseFromString(await response.text(), "text/html");
    const assets = siteAssets(page);
    if (!page.getElementById("accountForm") || !assets || assets === siteAssets(document)) return false;
    const context = {account, profileProvider, personal, selectedRole, wallpaper, streetSeason};
    history.replaceState({...history.state, heroCoachUpdate:context}, "", url);
    notice("Site update found. Reloading…");
    location.reload();
    return true;
  } catch {
    return false;
  }
}
function restoreAfterSiteUpdate() {
  const context = history.state?.heroCoachUpdate;
  if (!context) return;
  const url = new URL(location.href);
  url.searchParams.delete(siteUpdateParam);
  const {heroCoachUpdate, ...state} = history.state;
  history.replaceState(state, "", url);
  const next = context.account;
  if (next.player !== account.player || next.platform !== account.platform || next.region !== account.region) setAccount(next);
  ({profileProvider, personal, selectedRole, wallpaper, streetSeason} = context);
}
byId("refresh").onclick = () => refresh({checkSite:true});
byId('profileProvider').onchange=()=>{if(busy){byId('profileProvider').value=profileProvider;return;}profileProvider=byId('profileProvider').value;persist();refresh();};
byId("resetSuggestions").onclick = resetSuggestions;
byId("undoDismissal").onclick=undoIgnored;
byId("accountForm").onsubmit = async event => {
  event.preventDefault();
  if (busy) { notice("Wait for fetching to finish, then click Load / refresh."); return; }
  const name=byId("battletag").value.trim();
  const tag = name.includes("#") ? name : name+"#"+byId("tagNumber").value.trim();
  if (!/^.{2,32}#[0-9]{3,12}$/.test(tag)) { notice("Enter a complete BattleTag, for example Name#1234.",true); return; }
  const next = {player:tag.replace(/#(\d+)$/,"-$1"),platform:byId("platform").value,region:byId("region").value};
  if (next.player !== account.player || next.platform !== account.platform || next.region !== account.region) setAccount(next);
  await refresh({checkSite:true});
};
byId("accountToggle").onclick = () => {
  const panel = byId("accountSettings");
  panel.hidden = !panel.hidden;
  byId("accountToggle").setAttribute("aria-expanded", String(!panel.hidden));
};
byId("preset0").onclick=async()=>{if(busy)return;setAccount({player:"Necoy-2548",platform:"pc",region:"europe"});render();await refresh();};
byId("preset1").onclick=async()=>{if(busy)return;setAccount({player:"Johnnei-2958",platform:"pc",region:"europe"});render();await refresh();};
byId("preset2").onclick=async()=>{if(busy)return;setAccount({player:"Maeryll-2831",platform:"pc",region:"europe"});render();await refresh();};
byId("preset3").onclick=async()=>{if(busy)return;setAccount({player:"Myaaw-2156",platform:"pc",region:"europe"});render();await refresh();};
byId("preset5").onclick=async()=>{if(busy)return;setAccount({player:"Teilya-2311",platform:"pc",region:"europe"});render();await refresh();};
byId("preset4").onclick=async()=>{if(busy)return;setAccount({player:"Rheonry-2804",platform:"pc",region:"europe"});render();await refresh();};
byId("personalToggle").onclick = async () => {
  // Local preference stays usable while network requests are in flight.

  personal = !personal;
  persist();
  render();
};

for (const button of document.querySelectorAll("[data-role]")) button.onclick = () => { selectedRole = button.dataset.role; render(); };
byId("save").onclick = () => {
  const blob = new Blob([JSON.stringify({version:4,heroKits,ignoredHeroes:[...ignoredHeroes],playerPreferences,goalRanks,rankOverrides,player:account.player,platform:account.platform,region:account.region,modes:data,metaCache,profile,career},null,2)],{type:"application/json"});
  const url = URL.createObjectURL(blob);
  const link = node("a");
  link.href = url;
  link.download = account.player + "-OW2.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
byId("file").onchange = async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file || busy) return;
  busy = true;
  byId("refresh").disabled = input.disabled = true;
  try {
    renderAdvice();
    const json = JSON.parse(await file.text());
    if(json?.name && (json.quickPlayStats||json.competitiveStats)){
      const bundle=adaptEU(json);data={};career={};errors={};for(const [mode,stats] of Object.entries(bundle.modes)){data[mode]={stats,at:null,source:"OWAPI.EU · local JSON"};career[mode]={stats:bundle.career[mode],at:null,source:"OWAPI.EU · local JSON"};delete errors[mode];delete careerErrors[mode];}
      profile={...bundle.profile,_fetchedAt:null};profileError=false;providerDiagnostics=[];persist();queueReferences();render();notice("OWAPI.EU file loaded. The name was checked; the BattleTag suffix, platform and original measurement date are not included in this file.");return;
    }
    const raw = valid(json);
    const imported = raw ? {[byId("importMode").value]:{stats:json}} : json?.player === account.player && json?.platform === account.platform ? json.modes : null;
    const entries = Object.keys(modes).filter(mode => valid(imported?.[mode]?.stats));
    const compatible = json?.player === account.player && json?.platform === account.platform;
    const metaEntries = compatible ? Object.entries(json.metaCache || {}).filter(([,entry]) => validMeta(entry?.rows) && Number.isFinite(entry.at) && entry.at <= Date.now()) : [];
    if (!entries.length && !metaEntries.length) throw new Error("Choose a snapshot of this account or standalone OverFast profile stats.");
    for (const mode of entries) {
      const entry = imported[mode];
      data[mode] = {stats:entry.stats,at:Number.isFinite(entry.at) && entry.at <= Date.now() ? entry.at : null,source:raw ? "Standalone JSON · account cannot be verified" : "Local file"};
      delete errors[mode];
    }
    if (compatible) for (const mode of Object.keys(modes)) if (validCareer(json.career?.[mode]?.stats)) career[mode] = json.career[mode];
    for (const [key,entry] of metaEntries) if (!metaCache[key] || entry.at > metaCache[key].at) metaCache[key] = entry;

    if (compatible && json.profile?.username) profile = json.profile;
    if(compatible && json.version===4){restoreKits(json.heroKits);restoreIgnored(json.ignoredHeroes);if(json.playerPreferences)applyPreferences(json.playerPreferences);for(const role of ['support','damage','tank']){if(json.goalRanks?.[role]==='auto'||ranks[json.goalRanks?.[role]])goalRanks[role]=json.goalRanks[role];if(json.rankOverrides?.[role]==='auto'||ranks[json.rankOverrides?.[role]])rankOverrides[role]=json.rankOverrides[role];}}
    persist();
    queueReferences();
    render();
    notice(raw ? "Standalone JSON loaded. Check which account this file belongs to." : "Snapshot loaded.");
  } catch (error) { notice(error instanceof SyntaxError ? "This file contains invalid JSON." : error.message,true); }
  finally { busy = false; input.value = ""; byId("refresh").disabled = input.disabled = false; renderAdvice(); }
};
