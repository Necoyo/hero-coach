// This route has no preset accounts. Clear the starter list before the
// optional peer collector builds its set. Shared rank benchmarks still load.
HeroCoachReference.friends.length = 0;

// Pasting a different link into an already open preview can change only
// the fragment. Re-run the same startup validation as a fresh tab.
window.addEventListener("hashchange", () => {
  if (/^#(?:player|ow-profile)=/.test(location.hash)) location.reload();
});

const previewLinks = (() => {
  const validTag = /^[\p{L}\p{M}\p{N}_-]{2,32}-\d{3,12}$/u;
  const roles = ["support", "damage", "tank", "all"];
  const oneOf = (value, list, fallback) => list.includes(value) ? value : fallback;
  const tag = value => {
    const player = value.trim().replace(/#(\d+)$/, "-$1");
    return validTag.test(player) ? player : null;
  };

  function read() {
    // Navigation between tools is handled by tool-nav.js. A personal link
    // uses a separate, deliberately bookmarkable fragment and no stats.
    if (!location.hash.startsWith("#player=")) return;
    const raw = location.hash.slice(1);
    history.replaceState(history.state, "", location.pathname + location.search);
    if (raw.length > 1200) return { invalid:true };
    const f = new URLSearchParams(raw);
    const player = tag(f.get("player"));
    if (!player) return { invalid:true };
    return {
      player,
      platform:oneOf(f.get("platform"), ["pc","console"], "pc"),
      region:oneOf(f.get("region"), ["europe","americas","asia"], "europe"),
      preferred:oneOf(f.get("preferred"), roles, "auto"),
      view:oneOf(f.get("role"), roles, null),
      lessAim:f.get("aim") === "1",
      wallpaper:f.get("scene") === "street" ? "street" : "original",
      season:oneOf(f.get("season"), ["base","christmas"], null),
      provider:oneOf(f.get("provider"), ["eu","overfast"], "auto")
    };
  }

  function build(preferred, view) {
    const link = new URL("./", location.href);
    const params = new URLSearchParams(account);
    if (personal) params.set("aim", "1");
    if (preferred !== "auto") params.set("preferred", preferred);
    if (view) params.set("role", view);
    if (profileProvider !== "auto") params.set("provider", profileProvider);
    params.set("scene", wallpaper);
    params.set("season", streetSeason);
    link.hash = params.toString();
    return link.href;
  }

  function original() {
    const url = new URL("../", location.href);
    if (account.player && Object.keys(data).length) {
      url.hash = "ow-profile=" + encodeURIComponent(JSON.stringify({
        ...account, provider:profileProvider, role:selectedRole, lessAim:personal
      }));
    }
    return url.href;
  }
  return {tag,read,build,original};
})();
