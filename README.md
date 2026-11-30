# Hero Coach · GitHub Pages

This is a static site: GitHub Pages serves the files directly. There is no server, runtime install, or build step for visitors.

## Files

- `index.html` holds the page structure.
- `assets/css/site.css` holds the visual theme and responsive layout.
- `assets/images/` contains the lobby background artwork used by both themes.
- `assets/js/01-...09-*.js` split the existing app into ordered areas: comparison data, profile normalization, advice scoring, recommendations, hero detail views, data sources, account controls, progress tracking, and interface/startup.

The JavaScript sections intentionally keep their existing shared browser state to avoid changing advice or refresh behavior during this extraction. Load them in numeric order; startup is last. This keeps the site build-free on GitHub Pages while making each area easier to locate and edit.