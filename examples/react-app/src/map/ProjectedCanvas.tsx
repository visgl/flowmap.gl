import {
  _CustomProjectionView as CustomProjectionView,
  type CustomProjectionViewState,
  type Layer,
  type Widget,
} from '@deck.gl/core';
import {GeoJsonLayer, SolidPolygonLayer} from '@deck.gl/layers';
import DeckGL from '@deck.gl/react/legacy';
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
  darkMode: boolean;
  viewState: CustomProjectionViewState;
  onViewStateChange: (viewState: CustomProjectionViewState) => void;
  layers: Layer[];
  widgets: Widget[];
};

/**
 * A planar map in an arbitrary projected CRS (deck.gl's experimental
 * CustomProjectionView). Flow and location positions stay in WGS84: the view
 * converts them to the target CRS on the CPU. Changing `crs` keeps this Deck
 * and its layers, and refreshes the projected positions.
 */
export default function ProjectedCanvas({
  projection,
  darkMode,
  viewState,
  onViewStateChange,
  layers,
  widgets,
}: ProjectedCanvasProps) {
  const land = useLand();
  const views = useMemo(
    () =>
      new CustomProjectionView({
        id: 'projected',
        crs: projection.crs,
        // Subdivide basemap polygon edges so they follow the projection.
        resolution: 180,
        controller: {dragRotate: false, touchRotate: false},
      }),
    [projection.crs],
  );
  const outline = useMemo(() => [projection.getOutline()], [projection]);
  const basemap = useMemo(() => {
    const features = land?.features.filter((feature) =>
      isNorthOf(feature, projection.minLatitude),
    );
    return [
      new SolidPolygonLayer({
        id: 'projected-ocean',
        data: outline,
        getPolygon: (ring) => ring,
        getFillColor: darkMode ? [17, 24, 39] : [214, 226, 236],
      }),
      new GeoJsonLayer({
        id: 'projected-land',
        data: {
          type: 'FeatureCollection',
          features: features ?? [],
        } as FeatureCollection as any,
        stroked: false,
        getFillColor: darkMode ? [45, 52, 64] : [246, 246, 242],
      }),
    ];
  }, [land, projection, outline, darkMode]);

  return (
    <DeckGL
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

function useLand() {
  const [land, setLand] = useState<FeatureCollection>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(LAND_URL, {signal: controller.signal})
      .then((response) => response.json())
      .then((collection: FeatureCollection) => setLand(collection))
      .catch(() => {
        // Flows still render without the basemap.
      });
    return () => controller.abort();
  }, []);
  return land;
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
