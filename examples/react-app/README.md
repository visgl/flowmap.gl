# Flowmap.gl global flights example

This example shows how Flowmap.gl can be used in a React web app.

## Usage

```bash
pnpm install
pnpm dev
```

To build a production version:

```bash
pnpm build
```

## Globe prototype

From the repository root, run `pnpm build` and then
`pnpm --filter @flowmap.gl/react-app dev`.

- `/` loads 7,698 airports and 37,042 routes from the
  [Global Flights dataset](https://gist.github.com/ilyabo/15998ce470d8b4fe6ea5d94187adc89b),
  pinned to a snapshot. Both spherical and H3 clustering are available.
  It starts in globe mode with dark mode enabled. The right-hand Controls panel
  contains labeled projection and dataset choices alongside the other
  settings. Selecting `flat` shows the same flights on the flat map and restores
  its last camera and selected rendering mode.
- `/globe.html` redirects to the main example, preserving query settings.
- Both projections use MapLibre's camera and gestures with an interleaved
  deck.gl overlay, following deck.gl's `global-grids` example. The basemap uses
  OpenFreeMap Dark or Positron vector tiles according to the dark-mode toggle,
  with labels and attribution. Drag rotates
  the map; wheel/pinch and the zoom buttons change scale. Tilt is disabled on the globe.
  The flights example defaults to dark mode. Light mode uses Positron and a
  pale background around the globe.
  Basemap labels render above the flows; the `basemapLabels` checkbox shows
  or hides them (hidden by default) in both projections and themes, independently of airport/location labels.
- `/tests/globe.html` runs WebGL rendering/picking regression checks in the browser
  and prints `ALL CHECKS PASSED` when complete. It is not included in production builds.

Globe mode supports all flow rendering modes along surface-following great circles:
`straight` and `animated-straight` follow the great circle, and `curved` bows
overlapping corridors to the right of travel. See the `FlowmapLayer` API docs for
which layer draws each mode and the performance tradeoffs.
Clustering uses a spherical hierarchy with weighted centers, so dateline and
polar neighbors cluster correctly. Automatic levels follow the globe's actual
scale; manual levels select the next available hierarchy level. Supplied
hierarchies (such as H3) retain their own centers and zoom convention. Flat-map
clustering retains the existing Mercator behavior. Hidden-side geometry is
clipped in both drawing and picking, without requiring an opaque globe beneath it.
Location circles lie on the surface and foreshorten near the horizon.

Globe `any` filtering conservatively tests the great-circle arc, including routes
whose endpoints are both off-screen. `both` still requires both endpoints to be
visible. Globe location coordinates are cached across camera moves; no Mercator
index is built for globe visibility. Exactly antipodal endpoints use a deterministic
fallback plane because their shortest route is ambiguous. Routes use 96 segments;
this is not adaptive tessellation. Both projections allow zoom up to 20.
Above zoom 12, `GlobeView` switches to a Mercator viewport and the flow layer
uses its flat rendering and clustering paths. Flat mode retains its existing flow
rendering modes and Mercator clustering, with the same OpenFreeMap styles and label
controls.

## Non-accumulating blending

The `blendingMode` control defaults to `non-accumulating`, using darken in
light mode or lighten in dark mode without intensifying identical overlaps.
Select `normal` to compare ordinary blending. The library default remains `normal`.
Fading remains separately selectable; opacity and antialiasing fade
RGB toward the neutral color. Neutral outlines do not separate crossing flows,
and per-channel comparisons can alter mixed hues.

`canvasRendering` selects `interleaved` or `separate`; `auto` preserves the
existing interleaved default for both projections. `dataset` switches between
the default global flights, the Bixi flat-map dataset and Swiss migration.
Bixi and Swiss migration fit their data; returning to flights restores the
initial global cameras.

The `equal-earth`, `robinson`, `north-polar` and `swiss-lv95` projections use
deck.gl's experimental `CustomProjectionView` (see
[`src/map/projections.ts`](src/map/projections.ts)). Tiled basemaps are not
supported there, so the world projections draw Natural Earth land, fetched at
runtime. `swiss-lv95` is the regional Swiss CH1903+ / LV95 projection
(EPSG:2056) and shows migration between the 26 cantons
([`public/data/swiss-migration`](public/data/swiss-migration)) over canton
boundaries. Selecting it loads that dataset; selecting another dataset leaves it
for `mercator`. These views always render on a separate canvas, and
`canvasRendering` does not apply to them.

For a dense view, disable clustering and location circles. Try `Sunset` for
colored crossings, then toggle both themes, fading, opacity, and projection.
`/tests/blending.html` checks GPU pixels for twelve identical overlaps in both
themes, all flat render modes and globe, neutral and tinted backgrounds, opacity,
edge coverage, picking, visible highlights, and live mode/fade changes.
`/tests/globe.html?blendingMode=non-accumulating` runs the globe/clustering suite
with the new mode, including hidden-hemisphere picking and horizon clipping.
These test pages are served only by the development server.

The separate canvas clears once per frame before drawing all repeated worlds.
The blending checks also cover repeated-world rendering and picking in both
themes, including redraws and clearing removed layers without leaving trails.

## Antimeridian wrapping

The `wrapLongitude` control (on by default in this example) passes deck.gl's
`wrapLongitude` to `FlowmapLayer`. Flat-map flights then cross the Pacific instead of
the rest of the world. Drag the flat map to center the Pacific to compare.
`/tests/antimeridian.html` checks every flat rendering mode: both halves meet at
the meridian without a gap or overlap, each half is clipped and pickable only on
its own side, routes that do not cross and globe routes are unchanged, repeated
viewports find locations beyond ±180°, and wrapped curved corridors bow apart.
