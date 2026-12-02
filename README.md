# Hero Coach · GitHub Pages

This is a static site: GitHub Pages serves the files directly. There is no server, runtime install, or build step for visitors.

## Files

- `index.html` holds the page structure.
- `assets/css/site.css` holds the visual theme and responsive layout.
- `assets/images/` contains the lobby background artwork used by both themes.
- `assets/js/01-...09-*.js` split the existing app into ordered areas: comparison data, profile normalization, advice scoring, recommendations, hero detail views, data sources, account controls, progress tracking, and interface/startup.

The JavaScript sections intentionally keep their existing shared browser state to avoid changing advice or refresh behavior during this extraction. Load them in numeric order; startup is last. This keeps the site build-free on GitHub Pages while making each area easier to locate and edit.
## Seasonal scenery

Style 1 uses the original night and winter wallpapers. Style 2 uses a subdued King’s Row scene. The wallpaper selector and Christmas switch are saved independently, with the original wallpaper selected on first visit. The base artwork, mobile framing, lighting, glass panels and atmosphere are defined in `assets/css/lobby.css`. To add a season, start with the base image and retain its camera and landmarks. Supply its registered wide and phone artwork through `--street-dressing`, and override only the needed lighting, material and weather values in a `body[data-season]` rule for that season. Register the scene caption and trim setting in `assets/js/08-world.js`. Selection is independent of the current player. Verify both viewport crops, reduced motion, and the return from street view.
