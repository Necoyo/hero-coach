// Page controls for the existing Hero Coach scripts. Run after
// the ranking engine and before the classic account and startup bindings.
(() => {
  const ui = id => document.getElementById(id);
  const links = coachLinks;
  const incoming = links.read();
  const preferences = ui("defaultRole");
  const board = ui("recommendations");
  const buttons = [...document.querySelectorAll("[data-pick-role]")];
  const roles = ["support", "damage", "tank"];
  const labels = {support:"Support", damage:"DPS", tank:"Tank"};
  const current = () => Object.keys(data).length > 0;
  // The update marker is consumed by restoreAfterSiteUpdate during startup.
  const update = history.state?.heroCoachUpdate;
  let manual = incoming?.view || globalThis.overwatchNav?.preferredRole || update?.view || update?.selectedRole || null;
  let advice = null;
  const profiles = ui("profiles");
  const shortcuts = presetPlayers.map(player => player + ":pc");
  let previousIdentity = "";

  // A blank visit must never refresh a preset or restore someone else's
  // account. Only a deliberate link or a submitted BattleTag starts a load.
  presetPlayers.length = 0;
  account = {player:"",platform:"pc",region:"europe"};
  persist = () => {
    // Keep profile-specific choices and counters in this tab only.
    if (account.player) savedAccounts[accountKey()] = {
      data, profile, career, goalRanks, rankOverrides, ignoredHeroes:[...ignoredHeroes]
    };
  };
  restore = () => {
    streetSeason = incoming?.season || (new Date().getMonth() === 11 ? "christmas" : "base");
    wallpaper = incoming?.wallpaper || "original";
    if (update?.preferred) preferences.value = update.preferred;
    if (!incoming?.player) return;
    const {player,platform,region,provider,lessAim,preferred} = incoming;
    account = {player,platform,region};
    profileProvider = provider;
    personal = lessAim;
    preferences.value = preferred;
  };

  function showForm() {
    ui("battletag").value = displayTag();
    ui("platform").value = account.platform;
    ui("region").value = account.region;
    ui("profileProvider").value = profileProvider;
  }
  function toggleMenu(open) {
    ui("profilePanel").hidden = !open;
    ui("playerMenu").setAttribute("aria-expanded", String(open));
    ui("copyFallback").hidden = true;
    ui("linkFeedback").textContent = "Personal links include your BattleTag and choices.";
  }
  function loadPlayer(player,platform,region) {
    if (profiles.open) profiles.close();
    globalThis.overwatchNav?.choose();
    refresh({checkSite:true,nextAccount:{player,platform,region}});
  }

  function submitProfile(input,platform,region) {
    const player = links.tag(input.value);
    if (!player) {
      const message = "Enter your complete BattleTag, including the number after #.";
      if (profiles.open) {
        input.setCustomValidity(message);
        input.reportValidity();
      } else {
        notice(message,true);
        input.focus();
      }
      return;
    }
    loadPlayer(player,platform.value,region.value);
  }

  function showProfiles() {
    toggleMenu(false);
    ui("quickTag").setCustomValidity("");
    ui("quickTag").value = ui("battletag").value;
    ui("quickPlatform").value = ui("platform").value;
    ui("quickRegion").value = ui("region").value;
    // Match Map Picks. Show shortcuts on demand, never prefetch a profile.
    const keys = new Set([...shortcuts, ...Object.keys(savedAccounts)]);
    const presets = ui("presets");
    presets.replaceChildren();
    for (const key of keys) {
      const [player,platform] = key.split(":");
      if (!links.tag(player) || !["pc","console"].includes(platform)) continue;
      const name = player.replace(/-\d+$/, "");
      const button = node("button", name + (platform === "pc" ? "" : " · Console"));
      button.type = "button";
      button.title = player.replace(/-(\d+)$/, "#$1");
      button.setAttribute("aria-pressed", String(current() && key === accountKey()));
      button.onclick = () => loadPlayer(player,platform,ui("quickRegion").value);
      presets.append(button);
    }
    if (!current()) ui("playerMenu").setAttribute("aria-expanded", "true");
    profiles.showModal();
  }

  function updateForm() {
    const loaded = current();
    renderCoachHealth();
    const id = accountKey() + ":" + account.region;
    if (previousIdentity !== id) {
      previousIdentity = id;
      showForm();
    }
    ui("loadLabel").hidden = loaded;
    ui("playerHeading").hidden = !loaded;
    ui("playerMenu").setAttribute("aria-controls",loaded ? "profilePanel" : "profiles");
    if (loaded) ui("playerMenu").removeAttribute("aria-haspopup");
    else ui("playerMenu").setAttribute("aria-haspopup","dialog");
    ui("profileForm").hidden = loaded;
    ui("intro").hidden = loaded;
    ui("overviewStats").hidden = !loaded;
    ui("welcomeGuide").hidden = loaded || busy;
    if (!loaded) for (const section of document.querySelectorAll(".coach-help")) delete section.dataset.tone;
    ui("result").hidden = !loaded;
    ui("snapshots").hidden = !account.player;
    ui("metaStatus").hidden = !loaded;
    ui("loadProfile").textContent = busy && !loaded ? "Loading…" : "Load my profile";
    ui("loadProfile").setAttribute("aria-busy", String(busy));
    document.body.dataset.view = loaded ? "picks" : busy ? "loading" : "welcome";
  }

  const originalRefresh = refresh;
  refresh = async (options = {}) => {
    const next = options.nextAccount || account;
    if (!next.player) return;
    const switched = next.player !== account.player || next.platform !== account.platform || next.region !== account.region;
    if (switched) {
      manual = null;
      advice = null;
      closeInfoPopover(null);
      ui("performance").open = false;
    }
    toggleMenu(false);
    await originalRefresh(options);
    updateForm();
  };

  const defaultView = () => preferences.value === "auto"
    ? advice?.strongest?.role || advice?.queue?.role ||
      roles.find(role => board.querySelector("article." + role + " .pick")) || selectedRole
    : preferences.value;

  function showRole() {
    const view = manual || defaultView();
    board.dataset.visibleRole = view;
    ui("result").dataset.tone = view;
    for (const section of document.querySelectorAll(".coach-help")) section.dataset.tone = view;
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.pickRole === view)));
    for (const article of board.children) article.hidden = view !== "all" && !article.classList.contains(view);
    const count = board.querySelectorAll("article." + view + " .pick").length;
    ui("advice").textContent = view === "all" ? "All roles" : count === 3 ? "Your top three" : "Your picks";
    const rank = board.querySelector("article." + view + " .current-rank strong");
    const context = ui("roleLabel");
    // In a single-role view the rank itself opens that role's settings.
    const previous = context.querySelector(".goal-settings");
    if (previous) {
      previous.open = false;
      previous.querySelector("summary").textContent = "Rank & source";
      previous.querySelector("summary").removeAttribute("aria-label");
      board.querySelector("article." + previous.dataset.rankRole + " .rank-flow").append(previous);
    }
    context.replaceChildren();
    if (view !== "all" && rank) {
      const flow = rank.closest(".rank-flow");
      const settings = flow.querySelector(".goal-settings");
      settings.dataset.rankRole = view;
      const summary = settings.querySelector("summary");
      summary.textContent = rank.textContent;
      summary.title = "Rank & source";
      summary.setAttribute("aria-label", labels[view] + " · " + rank.textContent + " · Rank & source");
      context.append(settings);
      if (advice?.strongest?.role === view) context.append(node("b","Strongest role"));
    }
    if (view !== "all" && selectedRole !== view) {
      selectedRole = view;
      selectedHero = null;
      if (current()) {
        for (const tab of document.querySelectorAll("[data-role]")) tab.setAttribute("aria-pressed", String(tab.dataset.role === view));
        renderRoster();
      }
    }
    updateForm();
  }

  // The same evidence requirement that earns the existing strongest-role
  // badge drives the default. Never invent a badge for a fallback role.
  const profileAdvice = renderProfileRoleAdvice;
  renderProfileRoleAdvice = value => {
    advice = value;
    profileAdvice(value);
  };

  function decorate() {
    for (const article of board.children) {
      // Use the same role icon in the comparison columns and the two role selectors.
      const selector = buttons.find(button => article.classList.contains(button.dataset.pickRole));
      const icon = selector?.querySelector("svg");
      if (icon) article.querySelector(".role-mark")?.replaceChildren(icon.cloneNode(true));
      const tail = article.querySelector(".role-tail");
      const ranking = tail.querySelector(".full-role-ranking > summary");
      if (ranking) {
        const mark = ui("heroes").querySelector("svg").cloneNode(true);
        mark.querySelector("use").setAttribute("href","#ranking");
        ranking.prepend(mark);
      }
      // The original uses a shared row count across roles. A player with
      // few Tank games must still get one full row of Support picks here.
      for (const card of tail.querySelectorAll(":scope > .pick")) article.insertBefore(card,tail);
      const picks = [...article.querySelectorAll(".pick")];
      article.style.setProperty("--count", String(picks.length || 1));
      picks.forEach((card,i) => {
        const name = card.getAttribute("aria-label");
        const title = card.querySelector(".hero-stats-title");
        title.querySelector(".pick-name").textContent = name;
        title.prepend(node("small","0" + (i+1) + (i === 0 ? " / Top pick" : " / Alternative"),"place"));
        const action = title.querySelector(".hero-stats-action");
        action.setAttribute("aria-hidden","true");
        action.textContent = "Full stats";
        card.append(action);
        const summary = card.querySelector(".hero-stats-entry > summary");
        summary.setAttribute("aria-label", (i+1) + ". " + name + " · Full stats");
        const hero = catalog.find(h => h.name === name);
        if (hero) {
          const content = card.querySelector(".info-content");
          const more = node("button","Explore " + name + " performance","performance-link");
          more.onclick = () => openPerformance(hero);
          content.prepend(more);
        }
      });
      const trial = tail.querySelector(".trial-heading");
      if (trial) {
        const title = trial.querySelector(".hero-stats-title");
        title.prepend(tail.querySelector(".flex-label"));
        const sample = tail.querySelector(".flex-choice > .advice-confidence");
        if (sample) title.append(sample);
        const action = title.querySelector(".hero-stats-action");
        action.textContent = "Why this pick?";
        trial.querySelector("summary").append(action);
      }
    }
    board.classList.toggle("compare-rows", board.querySelectorAll(".pick").length === 9);
    ui("resetSuggestions").hidden = ui("resetSuggestions").disabled;
    showRole();
  }

  const originalAdvice = renderAdvice;
  renderAdvice = () => {
    if (!account.player) return;
    ui("roleLabel").replaceChildren();
    originalAdvice();
    decorate();
  };
  const fullRender = render;
  render = () => {
    if (account.player) fullRender();
    updateForm();
  };

  function openPerformance(hero) {
    closeInfoPopover(null);
    if (hero) {
      selectedRole = hero.role;
      selectedHero = hero.key;
      renderRoster();
      for (const tab of document.querySelectorAll("[data-role]")) tab.setAttribute("aria-pressed",String(tab.dataset.role === selectedRole));
    }
    ui("performance").open = true;
    const target = ui(hero ? "heroDetail" : "heroes");
    if (hero) target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start"});
  }

  async function copyLink() {
    const link = links.build(preferences.value,manual);
    try {
      await navigator.clipboard.writeText(link);
      ui("linkFeedback").textContent = "Copied. Bookmark this link to reopen your picks.";
    } catch {
      ui("linkFeedback").textContent = "Select and copy your personal link.";
      ui("copyFallback").hidden = false;
      ui("manualLink").value = link;
      ui("manualLink").select();
    }
  }

  // Attach the page controls once the shared account and scene scripts
  // have bound the standard buttons. Keep their ranking and stats handlers.
  document.addEventListener("DOMContentLoaded", () => {
    showForm();
    updateForm();
    if (!account.player) syncControls();
    ui("healthAction").onclick = () => account.player ? refresh({checkSite:true}) : showProfiles();
    ui("connectionPanel").addEventListener("toggle", () => {
      if (ui("connectionPanel").open) renderCoachHealth();
    });
    if (incoming?.player || update?.account?.player) globalThis.overwatchNav?.choose();
    if (incoming?.invalid) notice("This profile link is incomplete. Enter your full BattleTag.",true);
    ui("accountForm").onsubmit = event => {
      event.preventDefault();
      submitProfile(ui("battletag"), ui("platform"), ui("region"));
    };
    ui("quickProfile").onsubmit = event => {
      event.preventDefault();
      submitProfile(ui("quickTag"), ui("quickPlatform"), ui("quickRegion"));
    };
    ui("quickTag").oninput = () => ui("quickTag").setCustomValidity("");
    ui("playerMenu").onclick = () => current() ? toggleMenu(ui("profilePanel").hidden) : showProfiles();
    ui("accountToggle").onclick = showProfiles;
    ui("cancelChange").onclick = () => profiles.close();
    profiles.onclose = () => {
      ui("playerMenu").setAttribute("aria-expanded", "false");
      ui("playerMenu").focus({preventScroll:true});
    };
    ui("copyProfile").onclick = copyLink;
    document.addEventListener("click", event => {
      for (const settings of document.querySelectorAll(".goal-settings[open]")) {
        if (!settings.contains(event.target)) settings.open = false;
      }
      if (!ui("profilePanel").hidden && !ui("accountMenu").contains(event.target)) toggleMenu(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      for (const settings of document.querySelectorAll(".goal-settings[open]")) {
        settings.open = false;
        settings.querySelector("summary").focus();
      }
      if (!ui("profilePanel").hidden) {
        toggleMenu(false);
        ui("playerMenu").focus();
      }
    });
    for (const button of buttons) button.addEventListener("click", () => {
      manual = button.dataset.pickRole;
      showRole();
    });
    ui("openStats").onclick = () => openPerformance();
    for (const tab of document.querySelectorAll("[data-role]")) tab.onclick = () => {
      if (board.dataset.visibleRole !== "all") manual = tab.dataset.role;
      selectedRole = tab.dataset.role;
      render();
    };
    const settings = ui("settings");
    ui("appearance").onclick = ui("preferences").onclick = () => {
      toggleMenu(false);
      settings.showModal();
    };
    ui("done").onclick = () => settings.close();
    for (const dialog of [settings,profiles]) dialog.onclick = event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    };
    preferences.onchange = () => {
      manual = null;
      showRole();
    };
    ui("wallpaperOriginal").onclick = () => setWallpaper("original");
    ui("wallpaperStreet").onclick = () => setWallpaper("street");
    ui("christmasToggle").onclick = () => setStreetSeason(christmas ? "base" : "christmas");
    const openScene = ui("openStreet").onclick;
    ui("openStreet").onclick = () => {
      settings.close();
      openScene();
    };
    ui("streetView").addEventListener("close",()=>ui("appearance").focus({preventScroll:true}));
    ui("profileProvider").onchange = () => {
      if (busy) return;
      profileProvider = ui("profileProvider").value;
      if (account.player) refresh();
    };
  });
})();
