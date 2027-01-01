/** Map projections offered by the demo. */
export type ProjectionName =
  | 'globe'
  | 'mercator'
  | 'equal-earth'
  | 'robinson'
  | 'north-polar'
  | 'swiss-lv95';

export const PROJECTION_NAMES: ProjectionName[] = [
  'globe',
  'mercator',
  'equal-earth',
  'robinson',
  'north-polar',
  'swiss-lv95',
];

export type CustomViewState = {center: [number, number, number]; zoom: number};

type ProjectionBase = {
  /** PROJ definition resolved by math.gl in deck.gl's CustomProjectionView. */
  crs: string;
  initialViewState: CustomViewState;
};

/** A projection of the whole world, drawn over Natural Earth land. */
export type WorldProjection = ProjectionBase & {
  basemap: 'world';
  /** Basemap features south of this latitude are omitted (projection domain). */
  minLatitude: number;
  /** Outline of the projection's domain, drawn as the ocean. */
  getOutline: () => [number, number][];
};

/**
 * A regional projection, only meaningful for the dataset it was made for.
 * Selecting it loads that dataset, and its basemap is a local GeoJSON file.
 */
export type RegionalProjection = ProjectionBase & {
  basemap: 'regional';
  dataset: string;
  basemapUrl: string;
  /** WGS84 bounds [west, south, east, north] framed initially. */
  bounds: [number, number, number, number];
};

export type CustomProjection = WorldProjection | RegionalProjection;

const EDGE = 179.999;

/**
 * Sample the boundary of the band north of `south`. Polygons are triangulated
 * in longitude/latitude, so a cap around a pole must be a band, not a circle
 * of latitude (which has no area there).
 */
function worldOutline(south = -90): [number, number][] {
  const ring: [number, number][] = [];
  for (let lat = south; lat <= 90; lat += 2) ring.push([-EDGE, lat]);
  for (let lng = -EDGE; lng <= EDGE; lng += 2) ring.push([lng, 90]);
  for (let lat = 90; lat >= south; lat -= 2) ring.push([EDGE, lat]);
  for (let lng = EDGE; lng >= -EDGE; lng -= 2) ring.push([lng, south]);
  return ring;
}

/**
 * Planar projections rendered with deck.gl's experimental CustomProjectionView.
 * MapLibre cannot draw them, so the demo draws Natural Earth land instead.
 */
export const CUSTOM_PROJECTIONS: Partial<
  Record<ProjectionName, CustomProjection>
> = {
  'equal-earth': {
    basemap: 'world',
    crs: '+proj=eqearth +lon_0=0 +datum=WGS84 +units=m',
    minLatitude: -90,
    getOutline: () => worldOutline(),
    initialViewState: {center: [0, 15, 0], zoom: 1.1},
  },
  robinson: {
    basemap: 'world',
    crs: '+proj=robin +lon_0=0 +datum=WGS84 +units=m',
    minLatitude: -90,
    getOutline: () => worldOutline(),
    initialViewState: {center: [0, 15, 0], zoom: 1.1},
  },
  'north-polar': {
    basemap: 'world',
    crs: '+proj=stere +lat_0=90 +lat_ts=71 +lon_0=0 +datum=WGS84 +units=m',
    // The southern hemisphere expands rapidly toward the antipodal singularity.
    minLatitude: -40,
    getOutline: () => worldOutline(-40),
    initialViewState: {center: [0, 90, 0], zoom: 1},
  },
  // Swiss CH1903+ / LV95 (EPSG:2056): oblique Mercator on the Bessel ellipsoid.
  // math.gl does not resolve this EPSG code without a registry, so use PROJ syntax.
  'swiss-lv95': {
    basemap: 'regional',
    crs:
      '+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +k_0=1 ' +
      '+x_0=2600000 +y_0=1200000 +ellps=bessel ' +
      '+towgs84=674.374,15.056,405.346,0,0,0,0 +units=m +no_defs',
    dataset: 'swiss',
    basemapUrl: 'data/swiss-migration/cantons.geojson',
    bounds: [5.95, 45.82, 10.49, 47.81],
    initialViewState: {center: [8.23, 46.81, 0], zoom: 7.3},
  },
};

const EARTH_CIRCUMFERENCE = 40075016.6855;
const METERS_PER_DEGREE = EARTH_CIRCUMFERENCE / 360;

/** Screen space kept clear of data, in pixels. */
export type FramePadding = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

/**
 * Frame a projection for a canvas size. Regional projections fit their
 * bounds inside the padding; CustomProjectionView zoom is in meters (512 units
 * per Earth circumference at zoom 0), so the fit uses ground distances, not
 * Mercator.
 */
export function getProjectionViewState(
  projection: CustomProjection,
  width: number,
  height: number,
  padding: FramePadding = {top: 40, right: 40, bottom: 40, left: 40},
): CustomViewState {
  if (projection.basemap !== 'regional') return projection.initialViewState;
  const [west, south, east, north] = projection.bounds;
  const latitude = (south + north) / 2;
  const metersPerDegreeLng =
    METERS_PER_DEGREE * Math.cos((latitude * Math.PI) / 180);
  // Keep at least half of a narrow screen for the region.
  const shrink = Math.min(1, width / 2 / (padding.left + padding.right));
  const left = padding.left * shrink;
  const right = padding.right * shrink;
  const pixelsPerMeter = Math.min(
    Math.max(width - left - right, 1) / ((east - west) * metersPerDegreeLng),
    Math.max(height - padding.top - padding.bottom, 1) /
      ((north - south) * METERS_PER_DEGREE),
  );
  // Move the center so the bounds sit in the middle of the unpadded area.
  const offsetX = (right - left) / 2 / pixelsPerMeter;
  const offsetY = (padding.bottom - padding.top) / 2 / pixelsPerMeter;
  return {
    center: [
      (west + east) / 2 + offsetX / metersPerDegreeLng,
      latitude - offsetY / METERS_PER_DEGREE,
      0,
    ],
    zoom: Math.log2((pixelsPerMeter * EARTH_CIRCUMFERENCE) / 512),
  };
}

/** The dataset a regional projection requires, if any. */
export function getProjectionDataset(name: ProjectionName): string | undefined {
  const projection = CUSTOM_PROJECTIONS[name];
  return projection?.basemap === 'regional' ? projection.dataset : undefined;
}
