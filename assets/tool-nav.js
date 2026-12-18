// Pass only a selected public profile, never stats, through a short-lived URL
// fragment. Plain link destinations and copied map setups stay shareable.
window.overwatchNav = (() => {
  const destinations = new Set(["/", "/hero-coach/", "/hero-coach/map-picks/", "/hero-coach/OW2-Tracking-Tester.html"]);
  const prefix = "#ow-profile=";

  function valid(p) {
    return p && typeof p.player === "string" && /^[\p{L}\p{M}\p{N}_-]{2,32}-\d{3,12}$/u.test(p.player)
      && ["pc","console"].includes(p.platform) && ["europe","americas","asia"].includes(p.region)
      && ["auto","overfast","eu"].includes(p.provider) && ["support","damage","tank"].includes(p.role)
      && typeof p.lessAim === "boolean";
  }

  // A homepage shortcut may carry a public map setup alongside the
  // temporary profile. Only the map, role and side belong in the final URL.
  const quickMap = /^#map=[a-z0-9-]+&role=(support|damage|tank)(&side=(attack|defense))?$/;
  function receive() {
    if (!location.hash.startsWith(prefix)) return null;
    const [raw, ...fields] = location.hash.slice(prefix.length).split("&");
    const setup = "#" + fields.join("&");
    const keepMap = location.pathname === "/hero-coach/map-picks/" && quickMap.test(setup);
    history.replaceState(history.state, "", location.pathname + location.search + (keepMap ? setup : ""));
    if (raw.length > 1024) return null;
    try {
      if (document.referrer && new URL(document.referrer).origin !== location.origin) return null;
      const p = JSON.parse(decodeURIComponent(raw));
      if (!valid(p)) return null;
      const {player,platform,region,provider,role,lessAim} = p;
      return {player,platform,region,provider,role,lessAim};
    } catch { return null; }
  }

  const incoming = receive();
  let selected = false;
  let current = () => incoming; // The library and tester only relay the selection.

  function connect() {
    selected = !!incoming || Object.keys(data).length > 0;
    current = () => {
      if (!selected || (!busy && !Object.keys(data).length)) return null;
      const {player,platform,region} = account;
      return {player,platform,region,provider:profileProvider,role:selectedRole,lessAim:personal};
    };
    if (!incoming) return false;
    const {player,platform,region,provider,role,lessAim} = incoming;
    if (player !== account.player || platform !== account.platform || region !== account.region) {
      setAccount({player,platform,region});
    }
    profileProvider = provider;
    personal = lessAim;
    selectedRole = role;
    return true;
  }

  function follow(event) {
    if (event.defaultPrevented || event.altKey || event.button > 1) return;
    const link = event.target.closest("a[data-tool]");
    if (!link) return;
    const url = new URL(link.href);
    const shortcut = url.pathname === "/hero-coach/map-picks/" && quickMap.test(url.hash) && link.hasAttribute("data-quick-map");
    if (url.origin !== location.origin || !destinations.has(url.pathname) ||
        url.pathname === location.pathname || url.search || (url.hash && !shortcut)) return;
    const profile = current();
    if (!valid(profile)) return;
    event.preventDefault();
    url.hash = prefix + encodeURIComponent(JSON.stringify(profile)) + (shortcut ? "&" + url.hash.slice(1) : "");
    if (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey) {
      window.open(url.href, "_blank", "noopener");
    } else {
      location.assign(url.href);
    }
  }

  document.addEventListener("click", follow);
  document.addEventListener("auxclick", follow);
  document.addEventListener("DOMContentLoaded", () => {
    const badge = document.querySelector("[data-profile-badge]");
    if (!badge || !incoming) return;
    badge.textContent = incoming.player.replace(/-\d+$/, "");
    badge.title = incoming.player.replace(/-(\d+)$/, "#$1") + " · " + incoming.platform.toUpperCase();
    badge.hidden = false;
  });
  return {connect, preferredRole:incoming?.role, choose() { selected = true; }};
})();
