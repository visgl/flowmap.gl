/** Map projections offered by the demo. */
export type ProjectionName =
  | 'globe'
  | 'mercator'
  | 'equal-earth'
  | 'robinson'
  | 'north-polar';

export const PROJECTION_NAMES: ProjectionName[] = [
  'globe',
  'mercator',
  'equal-earth',
  'robinson',
  'north-polar',
];

export type CustomProjection = {
  /** PROJ definition resolved by math.gl in deck.gl's CustomProjectionView. */
  crs: string;
  /** Basemap features south of this latitude are omitted (projection domain). */
  minLatitude: number;
  /** Outline of the projection's domain, drawn as the ocean. */
  getOutline: () => [number, number][];
  initialViewState: {center: [number, number, number]; zoom: number};
};

const EDGE = 179.999;

/** Sample the world's boundary for whole-world, pole-line projections. */
function worldOutline(): [number, number][] {
  const ring: [number, number][] = [];
  for (let lat = -90; lat <= 90; lat += 2) ring.push([-EDGE, lat]);
  for (let lng = -EDGE; lng <= EDGE; lng += 2) ring.push([lng, 90]);
  for (let lat = 90; lat >= -90; lat -= 2) ring.push([EDGE, lat]);
  for (let lng = EDGE; lng >= -EDGE; lng -= 2) ring.push([lng, -90]);
  return ring;
}

function latitudeCircle(latitude: number): [number, number][] {
  const ring: [number, number][] = [];
  for (let lng = -180; lng < 180; lng += 2) ring.push([lng, latitude]);
  ring.push(ring[0]);
  return ring;
}

/**
 * Planar projections rendered with deck.gl's experimental CustomProjectionView.
 * Tiled basemaps are not supported there, so the demo draws Natural Earth land.
 */
export const CUSTOM_PROJECTIONS: Partial<
  Record<ProjectionName, CustomProjection>
> = {
  'equal-earth': {
    crs: '+proj=eqearth +lon_0=0 +datum=WGS84 +units=m',
    minLatitude: -90,
    getOutline: worldOutline,
    initialViewState: {center: [0, 15, 0], zoom: 1.1},
  },
  robinson: {
    crs: '+proj=robin +lon_0=0 +datum=WGS84 +units=m',
    minLatitude: -90,
    getOutline: worldOutline,
    initialViewState: {center: [0, 15, 0], zoom: 1.1},
  },
  'north-polar': {
    crs: '+proj=stere +lat_0=90 +lat_ts=71 +lon_0=0 +datum=WGS84 +units=m',
    // The southern hemisphere expands rapidly toward the antipodal singularity.
    minLatitude: -40,
    getOutline: () => latitudeCircle(-40),
    initialViewState: {center: [0, 90, 0], zoom: 1},
  },
};

export function isCustomProjection(name: ProjectionName): boolean {
  return name in CUSTOM_PROJECTIONS;
}
