import {
  _CustomProjectionView as CustomProjectionView,
  type CustomProjectionViewState,
  type Layer,
  type Widget,
} from '@deck.gl/core';
import {GeoJsonLayer, SolidPolygonLayer} from '@deck.gl/layers';
import {DeckGL} from '@deck.gl/react';
import {useEffect, useMemo, useState} from 'react';
import type {CustomProjection} from './projections';

type Feature = {
  type: 'Feature';
  geometry: {type: string; coordinates?: unknown} | null;
  properties: unknown;
};
type FeatureCollection = {type: 'FeatureCollection'; features: Feature[]};

const LAND_URL =
  'https://d2ad6b4ur7yvpq.cloudfront.net/naturalearth-3.3.0/ne_50m_land.geojson';

// Flowmap layers are written in GLSL, but deck.gl prefers WebGPU.
const WEBGL = {type: 'webgl'} as const;

type ProjectedCanvasProps = {
  projection: CustomProjection;
  darkMode: boolean;
  viewState: CustomProjectionViewState;
  onViewStateChange: (viewState: CustomProjectionViewState) => void;
  layers: Layer[];
  widgets: Widget[];
};

/**
 * A planar map in an arbitrary projected CRS (deck.gl's experimental
 * CustomProjectionView), over Natural Earth land for world projections or a
 * local GeoJSON file for regional ones. Flow and location positions stay in
 * WGS84: the view converts them to the target CRS on the CPU. Changing `crs`
 * keeps this Deck and its layers, and refreshes the projected positions.
 */
export default function ProjectedCanvas({
  projection,
  darkMode,
  viewState,
  onViewStateChange,
  layers,
  widgets,
}: ProjectedCanvasProps) {
  const basemapUrl =
    projection.basemap === 'regional'
      ? `${import.meta.env.BASE_URL}${projection.basemapUrl}`
      : LAND_URL;
  const features = useFeatures(basemapUrl);
  const views = useMemo(
    () =>
      new CustomProjectionView({
        id: 'projected',
        crs: projection.crs,
        // Subdivide world basemap edges so they follow the projection. Edges
        // of small regional features are short enough already.
        resolution: projection.basemap === 'world' ? 180 : undefined,
        controller: {dragRotate: false, touchRotate: false},
        // The basemap is drawn in this canvas, so flows blend against it there.
        // Non-accumulating blending also needs an opaque color around it.
        clear: true,
        clearColor: darkMode ? [10, 10, 20, 255] : [236, 241, 246, 255],
      }),
    [projection.crs, projection.basemap, darkMode],
  );
  const basemap = useMemo(
    () => getBasemapLayers(projection, features, darkMode),
    [projection, features, darkMode],
  );

  return (
    <DeckGL
      deviceProps={WEBGL}
      views={views}
      viewState={viewState}
      onViewStateChange={({viewState}) =>
        onViewStateChange(viewState as CustomProjectionViewState)
      }
      layers={[...basemap, ...layers]}
      widgets={widgets}
    />
  );
}

function getBasemapLayers(
  projection: CustomProjection,
  collection: FeatureCollection | undefined,
  darkMode: boolean,
): Layer[] {
  if (projection.basemap === 'regional') {
    return [
      new GeoJsonLayer({
        id: 'projected-regions',
        data: (collection ?? EMPTY) as any,
        getFillColor: darkMode ? [45, 52, 64] : [246, 246, 242],
        getLineColor: darkMode ? [90, 100, 115] : [190, 195, 200],
        lineWidthUnits: 'pixels',
        getLineWidth: 1,
      }),
    ];
  }
  const features = collection?.features.flatMap((feature) =>
    clipToNorthOf(feature, projection.minLatitude),
  );
  return [
    new SolidPolygonLayer({
      id: 'projected-ocean',
      data: [projection.getOutline()],
      getPolygon: (ring) => ring,
      getFillColor: darkMode ? [17, 24, 39] : [214, 226, 236],
    }),
    new GeoJsonLayer({
      id: 'projected-land',
      data: {type: 'FeatureCollection', features: features ?? []} as any,
      stroked: false,
      getFillColor: darkMode ? [45, 52, 64] : [246, 246, 242],
    }),
  ];
}

const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []};

function useFeatures(url: string) {
  const [loaded, setLoaded] = useState<{
    url: string;
    collection: FeatureCollection;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, {signal: controller.signal})
      .then((response) => response.json())
      .then((collection: FeatureCollection) => setLoaded({url, collection}))
      .catch(() => {
        // Flows still render without the basemap.
      });
    return () => controller.abort();
  }, [url]);
  // Never draw one projection's basemap in another.
  return loaded?.url === url ? loaded.collection : undefined;
}

type Position = number[];
type Ring = Position[];

/**
 * Cut polygons at the projection's usable domain. Large features must be
 * clipped rather than dropped: the Americas are one Natural Earth polygon that
 * reaches -54°, so dropping it would remove both continents from a polar map.
 */
function clipToNorthOf(feature: Feature, latitude: number): Feature[] {
  const {geometry} = feature;
  if (latitude <= -90 || !geometry) return [feature];
  const polygons =
    geometry.type === 'Polygon'
      ? [geometry.coordinates as Ring[]]
      : geometry.type === 'MultiPolygon'
        ? (geometry.coordinates as Ring[][])
        : [];
  const clipped = polygons.flatMap((rings) => {
    const [outer, ...holes] = rings.map((ring) => clipRing(ring, latitude));
    return outer
      ? [[outer, ...holes.filter((ring) => ring !== undefined)]]
      : [];
  });
  if (clipped.length === 0) return [];
  return [
    {
      ...feature,
      geometry: {type: 'MultiPolygon', coordinates: clipped},
    },
  ];
}

/** Sutherland–Hodgman clip of a closed ring to the half-plane lat >= latitude. */
function clipRing(ring: Ring, latitude: number): Ring | undefined {
  const output: Ring = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i];
    const b = ring[i + 1];
    const aInside = a[1] >= latitude;
    const bInside = b[1] >= latitude;
    if (aInside) output.push(a);
    if (aInside !== bInside) {
      const t = (latitude - a[1]) / (b[1] - a[1]);
      output.push([a[0] + t * (b[0] - a[0]), latitude]);
    }
  }
  if (output.length < 3) return undefined;
  output.push(output[0]);
  return output;
}
