// Hero Coach application section: 06-data-sources.js
function metaURL(mode,division,platform = account.platform,region = account.region) {
  const params = new URLSearchParams({platform,gamemode:mode,region});
  if (mode === "competitive" && division !== "all") params.set("competitive_division",division);
  return "https://overfast-api.tekrop.fr/heroes/stats?" + params;
}
async function request(url,signal) {
  let response;
  try {
    const timeout = AbortSignal.timeout(20000);
    response = await fetch(url,{cache:"no-store",credentials:"omit",signal:signal?AbortSignal.any([signal,timeout]):timeout});
  } catch (error) {
    const host = (() => { try { return new URL(url).host; } catch { return "the data source"; } })();
    if (error?.name === "TimeoutError") throw new Error("Request to " + host + " timed out after 20 seconds.");
    throw new Error("Could not reach " + host + ". The browser may be offline, blocking the request, or rejecting it through CORS.");
  }
  let body;
  try { body = await response.json(); } catch { throw new Error("HTTP "+response.status+" · The source did not return JSON (possibly an outage or security page)."); }
  if (!response.ok) {
    const descriptions = {403:"The source refused the request; this does not prove your profile is private.",404:"Profile not found. A recently public profile may still be cached.",429:"Too many requests.",503:"The source is temporarily unavailable.",504:"Blizzard did not respond in time."};
    const retry = body?.retry_after ?? body?.error?.retry_after;
    throw new Error("HTTP " + response.status + " · " + (descriptions[response.status] || "The source reported an error.")
      + (Number.isFinite(retry) && retry > 0 ? " Try again in " + Math.ceil(retry / 60) + " minutes." : ""));
  }
  return body;
}
function errorText(error) {
  if (error.name === "TimeoutError") return "The request took longer than 20 seconds.";
  if (error instanceof TypeError) return "Dashboard data error: " + (error.message || "an unexpected value could not be processed") + ". Reload the page; this is not a confirmed network failure.";
  return error.message || "An unexpected dashboard error occurred.";
}
async function loadMeta(force = false,division = roleRank()) {
  const key = metaKey(active,division);
  if (pendingMeta.has(key)) return pendingMeta.get(key);
  if (!force && metaCache[key] && Date.now() - metaCache[key].at < 3600000) return;
  const url = metaURL(active,division);
  const task = (async () => {
    try {
      const rows = await request(url);
      if (!validMeta(rows)) throw new Error("No usable meta stats for this selection.");
      metaCache[key] = {rows,at:Date.now(),url};
      delete metaErrors[key];
    } catch (error) { metaErrors[key] = errorText(error); }
    finally {
      pendingMeta.delete(key);
      persist();
      render();
    }
  })();
  pendingMeta.set(key,task);
  renderAdvice();
  return task;
}

async function loadAllMeta(force = false,token = generation) {
  const divisions = [...new Set(["support","damage","tank"].map(roleRank).concat(["support","damage","tank"].map(goalFor)))];
  // Sequential requests stay within the public instance's burst limit.
  for (const division of divisions) {
    if (token !== generation) return;
    await loadMeta(force,division);
  }
}
async function loadCareer(mode,token,signal) {
  const url = "https://overfast-api.tekrop.fr/players/" + encodeURIComponent(account.player) + "/stats/career?platform=" + account.platform + "&gamemode=" + mode;
  try {
    const stats = await request(url,signal);
    if (token !== generation) return;
    if (!validCareer(stats)) throw new Error("No detailed stats available.");
    career[mode] = {stats,at:Date.now(),source:"OverFast"};
    delete careerErrors[mode];
  } catch (error) { if (token === generation) careerErrors[mode] = errorText(error); }
}
async function loadMode(mode,token,next,signal) {
  const url = endpoint(mode);
  try {
    const stats = await request(url,signal);
    if (token !== generation) return;
    if (!valid(stats)) throw new Error("The source returned no usable profile stats.");
    next.data[mode] = {stats,at:Date.now(),source:"OverFast"};
    delete next.errors[mode];
  } catch (error) { if (token === generation) next.errors[mode] = errorText(error); }
}
async function loadProfile(url,token,next,signal) {
  try {
    const result = await request(url,signal);
    if (token === generation && typeof result.username === "string") {
      next.profile=mergeRankSummary(next.profile,result,account.platform);
      return true;
    }
  } catch {}
  return false;
}
let catalogRequest;
function loadCatalog() {
  catalogRequest ??= request("https://overfast-api.tekrop.fr/heroes").then(latest => {
    if (Array.isArray(latest) && latest.length && latest.every(hero => typeof hero.key === "string" && typeof hero.name === "string" && ["support","damage","tank"].includes(hero.role))) catalog = latest;
  }).catch(() => {}).finally(() => {catalogRequest=undefined;});
  return catalogRequest;
}
// In automatic mode an explicit privacy response can precede a less specific
// error from the fallback provider. Keep the original reason visible.
function profileFailureMessage(diagnostics){
  const failures=diagnostics.filter(d=>!d.ok&&d.name!=='OverFast · role ranks');
  if(failures.some(d=>/reports a private profile/i.test(d.message)))
    return "The selected source reports a private profile.";
  if(failures.length&&failures.every(d=>/^HTTP 404\b/.test(d.message)))
    return "Profile not found. Check the BattleTag and platform.";
  if(failures.length&&failures.every(d=>/^(Could not reach |Request to .* timed out|HTTP (429|5\d\d)\b)/.test(d.message)))
    return "Profile services are unavailable. Check your connection or try again later.";
  return "None of the selected profile sources could provide new stats. Open Data and connection for details.";
}
let profileRefresh;
async function refresh({checkSite = false,nextAccount = account} = {}) {
  const switching = nextAccount.player !== account.player || nextAccount.platform !== account.platform || nextAccount.region !== account.region;
  if (busy && !switching) return;
  profileRefresh?.abort();
  const controller = new AbortController();
  profileRefresh = controller;
  const {signal} = controller;
  busy = true;
  let refreshStage = "preparing the refresh";
  let token = generation;
  try {
    if (switching) {
      setAccount(nextAccount);
      token = generation;
    }
    notice(checkSite?"Checking for a site update…":"Starting profile refresh…");
    for (const id of ["refresh","file","profileProvider"]) if(byId(id))byId(id).disabled=true;
    if (switching) render(); else renderAdvice();
    if (checkSite && await reloadUpdatedSite(signal)) return;
    if (token !== generation) return;
    captureProgress();
    refreshStage = "loading the profile sources";
    // The catalog has a complete local fallback. Refresh it in the background so
    // a slow or unavailable catalog endpoint cannot hold up the player's profile.
    void loadCatalog().then(() => {
      if (token === generation && !busy) render();
    }).catch(error => console.warn("Could not update the hero list", error));
    await loadPersonal(token,signal);
    if(token!==generation)return;
    if (Object.keys(errors).length === Object.keys(modes).length) {
      render();
      const cached = Object.keys(data).length ? " Previously loaded stats remain visible." : "";
      notice(profileFailureMessage(providerDiagnostics)+cached, true);
      return;
    }
    if(!referenceCache[referenceKey(selectedHero)])selectedHero=null;
    if(Object.keys(errors).length<2)notice("Profile loaded · refreshing rank win-rate data and hero descriptions…");
    render();
    queueReferences();
    refreshStage = "refreshing rank and meta data";
    await Promise.all([loadAllMeta(true,token), ...Object.keys(modes).filter(mode=>data[mode]?.source === "OverFast" && !errors[mode]).map(mode=>loadCareer(mode,token,signal))]);
    if (token !== generation) return;
    captureProgress();
    queueReferences();
    // Catalog already fetched alongside the profile.
    void loadKits().catch(error=>{kitError=errorText(error);});
    refreshStage = "saving the refreshed results";
    persist();
    const failures = Object.keys(errors).length;
    const sources=[...new Set(Object.entries(data).filter(([mode])=>!errors[mode]).map(([,entry])=>entry.source))];
    if(failures){
      notice("Some stats are missing. "+(Object.keys(data).length?"Previously loaded stats remain visible. ":"")+"Open Data and connection for each source's error.",true);
    }else{
      notice("Profile refreshed via "+sources.join(' + ')+'.',false,true);
    }
    render();
  } catch(error) {
    if(!signal.aborted){notice("Refresh stopped while " + refreshStage + ". Your loaded stats remain available. " + errorText(error),true);try{render();}catch{}}
  } finally {
    if (profileRefresh === controller) {
      profileRefresh = undefined;
      busy = false;
      for (const id of ["refresh","file","profileProvider"]) if(byId(id))byId(id).disabled=false;
      try{renderAdvice();}catch(error){notice("Dashboard controls could not be refreshed: "+errorText(error),true);}
    }
  }
}
