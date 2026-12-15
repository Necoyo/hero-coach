# Hero Coach · GitHub Pages

This is a static site: GitHub Pages serves the files directly. There is no server, runtime install, or build step for visitors.

## Files

- `index.html` holds the page structure.
- `assets/css/site.css` holds the visual theme and responsive layout.
- `assets/images/` contains the lobby background artwork used by both themes.
- `assets/js/01-...09-*.js` split the existing app into ordered areas: comparison data, profile normalization, advice scoring, recommendations, hero detail views, data sources, account controls, progress tracking, and interface/startup.

The JavaScript sections intentionally keep their existing shared browser state to avoid changing advice or refresh behavior during this extraction. Load them in numeric order; startup is last. This keeps the site build-free on GitHub Pages while making each area easier to locate and edit.

## Map Picks

The companion page at `map-picks/` loads the same numbered data, scoring and profile scripts as Hero Coach. Keep their version strings in both HTML files in sync. The two pages share browser storage. Only the map page applies the situational tiebreaker. Run `node --test tests/*.test.cjs` to check both.

- `map-picks/guide.js` lists standard maps, each mode’s priorities, ability tags and reviewed coaching tips. Check the [OverFast map list](https://overfast-api.tekrop.fr/maps) for changes. Update the review date and verify hero tips alongside the reviewed kits after a rework.
- `ranking.js` checks the full eligible pool against the highest available Coach pick. The strongest reviewed, supported hero covering the primary trait gets **Best map fit**. Personal order breaks ties. Show this once, either on a card or separately for an outside pick. This badge describes ability fit even when a personal gap, Less Aim or a population trend prevents promotion.
- Priorities are worth 4, 2 and 1 fit points. Both heroes need supported evidence and reviewed abilities for a switch. A challenger needs the primary trait, a fit advantage of at least two and no conflicting map trend. The comparison window is 0.5 plus half the fit advantage, capped at 2.5. Support compares peer points. DPS and Tank compare the adjusted index, allowing at most one adjacent performance band at a cost of 0.5. Tanks need core data, no additional contribution or survival gaps and at most one band of lost impact. These are coaching heuristics. Hero Coach scores and rankings stay unchanged.
- The population benchmark label distinguishes a manual choice from the default Platinum benchmark for unknown roles. A known Platinum rank uses the regular label.
- `page.js` handles profile selection, search, map cards and results. The map cache lasts at most an hour in memory and never replaces an all-map benchmark.
- `match.js` supplies section priorities and the side and teammate adjustments. A team fit adds at most one point to a strong map fit. A taken hero is excluded, while each remaining pick keeps its original Coach position. Whole-map population statistics cannot establish side or point win rates.

The setup link carries game choices in its URL fragment. It contains no player identifiers, scores or career data. It works without saved browser state. In a private session, use Load profile to fetch a public profile. There is no match log.

For objective name checks, see [Blizzard’s Antarctic Peninsula rework](https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/04/), the [Control stage list](https://boostpirate.com/guides/overwatch-control-maps-guide) and the Flashpoint references for [Suravasa](https://overwatch.fandom.com/wiki/Suravasa), [Aatlis](https://overwatchmaps.gg/aatlis) and [New Junk City](https://overwatch.fandom.com/wiki/New_Junk_City). The order of strengths is our editorial advice.

## Ranked benchmarks

The Counterwatch workflow collects the public **Stats per 10** table for 5v5 Ranked once a day. It publishes only hero averages, rank divisions, match counts and the source date. One small snapshot supplies all supported PC divisions. The public-profile workflow provides career medians for console, divisions or heroes without a compatible match sample, and metrics absent from the Counterwatch table.

The dashboard labels Counterwatch averages and career medians for each metric. Counterwatch reports matches, which may include repeat players. The public 5v5 format groups Grandmaster and Champion, so exact comparisons for those ranks use public-profile references. Quick Play and Competitive still contribute to one personal hero pool, with ranked figures serving as the benchmark for Competitive advice. A peer-only figure such as mitigation contributes to the score once the player's profile reports the corresponding measurement.

## Seasonal scenery

Style 1 uses the original night and winter wallpapers. Style 2 uses a subdued King’s Row scene. The wallpaper selector and Christmas switch are saved independently, with the original wallpaper selected on first visit. The base artwork, mobile framing, lighting, glass panels and atmosphere are defined in `assets/css/lobby.css`. To add a season, start with the base image and retain its camera and landmarks. Supply its registered wide and phone artwork through `--street-dressing`, and override only the needed lighting, material and weather values in a `body[data-season]` rule for that season. Register the scene caption and trim setting in `assets/js/08-world.js`. Selection is independent of the current player. Verify both viewport crops, reduced motion, and the return from street view.
