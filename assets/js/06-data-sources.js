// Hero Coach application section: 06-data-sources.js
function metaURL(mode,division,platform = account.platform,region = account.region) {
  const params = new URLSearchParams({platform,gamemode:mode,region});
  if (mode === "competitive" && division !== "all") params.set("competitive_division",division);
  return "https://overfast-api.tekrop.fr/heroes/stats?" + params;
}
async function request(url) {
  let response;
  try {
    response = await fetch(url,{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(20000)});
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

async function loadAllMeta(force = false) {
  const divisions = [...new Set(["support","damage","tank"].map(roleRank).concat(["support","damage","tank"].map(goalFor)))];
  // Sequential requests stay within the public instance's burst limit.
  for (const division of divisions) await loadMeta(force,division);
}
async function loadCareer(mode,token) {
  const url = "https://overfast-api.tekrop.fr/players/" + encodeURIComponent(account.player) + "/stats/career?platform=" + account.platform + "&gamemode=" + mode;
  try {
    const stats = await request(url);
    if (token !== generation) return;
    if (!validCareer(stats)) throw new Error("No detailed stats available.");
    career[mode] = {stats,at:Date.now(),source:"OverFast"};
    delete careerErrors[mode];
  } catch (error) { if (token === generation) careerErrors[mode] = errorText(error); }
}
async function loadMode(mode,token) {
  const url = endpoint(mode);
  try {
    const stats = await request(url);
    if (token !== generation) return;
    if (!valid(stats)) throw new Error("The source returned no usable profile stats.");
    data[mode] = {stats,at:Date.now(),source:"OverFast"};
    delete errors[mode];
  } catch (error) { if (token === generation) errors[mode] = errorText(error); }
}
async function loadProfile(token) {
  const url = "https://overfast-api.tekrop.fr/players/" + encodeURIComponent(account.player) + "/summary";
  try {
    const result = await request(url);
    if (token === generation && typeof result.username === "string") {profile=mergeRankSummary(profile,result,account.platform);profileError=false;return true;}
  } catch { if (token === generation && !profile) profileError = true; }
  return false;
}
async function loadCatalog() {
  try {
    const latest = await request("https://overfast-api.tekrop.fr/heroes");
    if (Array.isArray(latest) && latest.length && latest.every(hero => typeof hero.key === "string" && typeof hero.name === "string" && ["support","damage","tank"].includes(hero.role))) catalog = latest;
  } catch {}
}
async function refresh({checkSite = false} = {}) {
  if (busy) return;
  busy = true;
  let refreshStage = "preparing the refresh";
  const token = generation;
  try {
    notice(checkSite?"Checking for a site update…":"Starting profile refresh…");
    for(const id of ["loadProfile","refresh","file","profileProvider"]){const control=byId(id);if(control)control.disabled=true;}
    const loadButton=byId("loadProfile");if(loadButton)loadButton.textContent="Refreshing…";
    renderAdvice();
    if(checkSite && await reloadUpdatedSite())return;
    captureProgress();
    refreshStage = "loading the profile sources";
    // The catalog has a complete local fallback. Refresh it in the background so
    // a slow or unavailable catalog endpoint cannot hold up the player's profile.
    void loadCatalog().then(() => {
      if (token === generation && !busy) render();
    }).catch(error => console.warn("Could not update the hero list", error));
    await loadPersonal(token, () => {
      notice("Profile stats loaded. Checking role ranks and alternate sources…");
      render();
    });
    if(token!==generation)return;
    if (Object.keys(errors).length === Object.keys(modes).length) {
      render();
      const cached = Object.keys(data).length ? " Previously loaded stats remain visible." : "";
      notice("None of the selected profile sources could provide new stats." + cached + " Open Data and connection for each source's error.", true);
      return;
    }
    if(!referenceCache[referenceKey(selectedHero)])selectedHero=null;
    if(Object.keys(errors).length<2)notice("Profile loaded · refreshing rank win-rate data and hero descriptions…");
    render();
    queueReferences();
    refreshStage = "refreshing rank and meta data";
    await Promise.all([loadAllMeta(true), ...Object.keys(modes).filter(mode=>data[mode]?.source === "OverFast" && !errors[mode]).map(mode=>loadCareer(mode,token))]);
    captureProgress();
    queueReferences();
    // Catalog already fetched alongside the profile.
    void loadKits().catch(error=>{kitError=errorText(error);});
    if (token !== generation) return;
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
    if(token===generation){notice("Refresh stopped while " + refreshStage + ". Your loaded stats remain available. " + errorText(error),true);try{render();}catch{}}
  } finally {
    busy = false;
    for(const id of ["loadProfile","refresh","file","profileProvider"]){const control=byId(id);if(control)control.disabled=false;}
    const loadButton=byId("loadProfile");if(loadButton)loadButton.textContent="Load / refresh";
    try{renderAdvice();}catch(error){notice("Dashboard controls could not be refreshed: "+errorText(error),true);}
  }
}
