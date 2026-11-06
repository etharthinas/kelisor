# Map editor and map data format

- **Date:** 2026-10-14 (Claude's technical call)
- **What:** a local authoring tool at `site/tools/map-editor/`, served by `site/tools/serve.mjs` (`cd site && npm run map`, then http://localhost:4800). It reads and writes `world/geography/map.json`. Zero dependencies: Node's standard library plus vanilla ES modules and canvas.
- **Why a local server:** the map is world content, so it has to land in `world/` as a file in git. A browser alone can't write there. The server binds to localhost only.
- **Why no framework yet:** the wiki's stack is still open. The editor shouldn't force that choice. Whatever the site becomes, it reads `map.json`.

## Data model (`world/geography/map.json`)
- **Terrain** is a painted grid (320 × 240 cells), stored as one string per row with one character per cell (`.` water, `p` plains, `f` forest, `h` hills, `m` mountains, `s` marsh, `d` desert). Rows diff line by line and read as ASCII art.
  - The coastline, terrain wash and glyphs (mountains, trees…) are *derived* at render time. The file holds only what was painted, so there is no drift between data and picture.
  - Every painted cell is guaranteed to render as land, and vice versa (marching squares with values clamped to their side of the threshold). "Ragged" roughness is applied when painting, not when rendering, for the same reason.
- **Features**: `river` (points run source → mouth), `road`, `region` (polygon), `settlement` (kind: capital/city/town/village/fort/ruin/landmark), `label`. Coordinates are in cells. Each feature has `status` (canon/tentative, default tentative), `eras` (empty = all), `link` (a `world/` page), `notes`.
- **Eras** are user-defined and tag features, so the same map shows different political states over time (e.g. before the Naedori, the seven cities, after the conquest). Terrain is era-independent.
- **Scale**: `kmPerCell` is null until the user sets it. Distances and the scale bar appear once it is set.
- **Names** are checked live against the Kashovinu letters and the lexicon (advisory only).

## Rejected
- **Vector-only coastlines** (drawing polygons): fiddly to edit and hard to sketch quickly. Painting is faster for a first continent, and vector features sit on top.
- **Procedural generation**: it would invent geography. The land is the user's.
- **Render-time coast noise**: it would make the picture disagree with the data.
