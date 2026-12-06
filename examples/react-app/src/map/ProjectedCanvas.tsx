import {
  _CustomProjectionView as CustomProjectionView,
  type CustomProjectionViewState,
  type Layer,
  type Widget,
} from '@deck.gl/core';
import {GeoJsonLayer, SolidPolygonLayer} from '@deck.gl/layers';
import DeckGL from '@deck.gl/react/legacy';
import {
  type BlendingMode,
  getFlowmapCanvasEffects,
  getFlowmapCanvasStyle,
} from '@flowmap.gl/layers';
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

type ProjectedCanvasProps = {
  projection: CustomProjection;
  blendingMode: BlendingMode;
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
  blendingMode,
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
      }),
    [projection.crs, projection.basemap],
  );
  const basemap = useMemo(
    () => getBasemapLayers(projection, features, darkMode),
    [projection, features, darkMode],
  );

  // This is a separate canvas: non-accumulating blending needs an opaque clear
  // and CSS blending against the page, or flows outside the basemap turn black.
  const effects = useMemo(
    () => getFlowmapCanvasEffects({blendingMode, darkMode}),
    [blendingMode, darkMode],
  );
  const canvasStyle = useMemo(
    () => getFlowmapCanvasStyle({blendingMode, darkMode}),
    [blendingMode, darkMode],
  );

  return (
    <DeckGL
      views={views}
      effects={effects}
      style={canvasStyle}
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
  const features = collection?.features.filter((feature) =>
    isNorthOf(feature, projection.minLatitude),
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

/** Omit features that reach outside the projection's usable domain. */
function isNorthOf(feature: Feature, latitude: number) {
  if (latitude <= -90) return true;
  let south = Infinity;
  const visit = (coords: unknown): void => {
    if (Array.isArray(coords) && typeof coords[1] === 'number') {
      south = Math.min(south, coords[1]);
    } else if (Array.isArray(coords)) {
      coords.forEach(visit);
    }
  };
  visit(feature.geometry?.coordinates);
  return south >= latitude;
}
