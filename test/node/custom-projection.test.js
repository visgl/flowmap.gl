import {FlowmapLayer} from '@flowmap.gl/layers';
import {
  LocalFlowmapDataProvider,
  MAX_FLOW_CURVE_OFFSET_PX,
  getCustomProjector,
  prepareCustomProjection,
} from '@flowmap.gl/data';
import {describe, expect, test} from 'vitest';

const EQUAL_EARTH = '+proj=eqearth +lon_0=0 +datum=WGS84 +units=m';
// Swiss CH1903+ / LV95 (EPSG:2056), a regional projection on another datum.
const SWISS_LV95 =
  '+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +k_0=1 ' +
  '+x_0=2600000 +y_0=1200000 +ellps=bessel ' +
  '+towgs84=674.374,15.056,405.346,0,0,0,0 +units=m +no_defs';
const METERS_PER_COMMON_UNIT = 40075016.6855 / 512;

const accessors = {
  getLocationId: (d) => d.id,
  getLocationLon: (d) => d.lon,
  getLocationLat: (d) => d.lat,
  getFlowOriginId: (d) => d.origin,
  getFlowDestId: (d) => d.dest,
  getFlowMagnitude: (d) => d.count,
};
const data = {
  locations: [
    {id: 'a', lon: -30, lat: 60},
    {id: 'b', lon: 30, lat: 60},
    {id: 'far', lon: 150, lat: -30},
  ],
  flows: [
    {origin: 'a', dest: 'b', count: 100},
    {origin: 'b', dest: 'far', count: 10},
  ],
};

function getState(viewport, settings) {
  return {
    settings: {
      ...FlowmapLayer.defaultProps,
      ...settings,
      clusteringEnabled: false,
      adaptiveScalesEnabled: false,
      flowLinesRenderingMode: 'curved',
    },
    viewport: {
      width: 800,
      height: 600,
      longitude: 0,
      latitude: 60,
      zoom: 1,
      bearing: 0,
      pitch: 0,
      ...viewport,
    },
  };
}

async function getLayersData(viewport, settings = {}) {
  const provider = new LocalFlowmapDataProvider(accessors);
  provider.setFlowmapData(data);
  await provider.setFlowmapState(getState(viewport, settings));
  return provider.getLayersData();
}

describe('custom projection data', () => {
  test('resolves a PROJ definition to a common-space projector', async () => {
    await prepareCustomProjection(EQUAL_EARTH);
    const project = getCustomProjector(EQUAL_EARTH);
    expect(project).toBeTypeOf('function');
    // Common units are 512 per Earth circumference, as in deck.gl.
    const [x] = project(180, 0);
    expect(x).toBeGreaterThan(200);
    expect(x).toBeLessThan(256);
    expect(project(0, 0)).toEqual([0, 0]);
  });

  test('projects WGS84 into a regional CRS with a datum shift', async () => {
    await prepareCustomProjection(SWISS_LV95);
    const project = getCustomProjector(SWISS_LV95);
    // The WGS84 position of the LV95 origin (old Bern observatory).
    const [x, y] = project(7.438632495, 46.951082877).map(
      (d) => d * METERS_PER_COMMON_UNIT,
    );
    expect(x).toBeCloseTo(2600000, 0);
    expect(y).toBeCloseTo(1200000, 0);
  });

  test('keeps unresolvable definitions out of the cache without throwing', async () => {
    await prepareCustomProjection('+proj=not-a-projection');
    expect(getCustomProjector('+proj=not-a-projection')).toBeUndefined();
  });

  test('filters flows with the supplied WGS84 bounds', async () => {
    const layersData = await getLayersData(
      {custom: {crs: EQUAL_EARTH, bounds: [-60, 30, 60, 80]}},
      {flowEndpointsInViewportMode: 'both'},
    );
    expect(layersData.lineAttributes.length).toBe(1);
    const {value} = layersData.lineAttributes.attributes.getTargetPosition;
    expect(value[0]).toBe(30);
  });

  test('measures curve offsets in the projected plane', async () => {
    const offsetFor = async (viewport) => {
      const {attributes} = (await getLayersData(viewport)).lineAttributes;
      const sources = attributes.getSourcePosition.value;
      const index = Array.from(attributes.getCurveOffset.value).findIndex(
        (_, i) => sources[i * 3] === -30,
      );
      return attributes.getCurveOffset.value[index];
    };
    const bounds = [-180, -90, 180, 90];
    const custom = await offsetFor({custom: {crs: EQUAL_EARTH, bounds}});
    const mercator = await offsetFor({});
    // Mercator stretches the 60°N chord by about 2x relative to Equal Earth.
    expect(custom).toBeGreaterThan(0);
    expect(custom).toBeLessThan(mercator);

    const [ax, ay] = getCustomProjector(EQUAL_EARTH)(-30, 60);
    const [bx, by] = getCustomProjector(EQUAL_EARTH)(30, 60);
    const lengthPx = Math.hypot(bx - ax, by - ay) * 2;
    expect(custom).toBeCloseTo(
      MAX_FLOW_CURVE_OFFSET_PX /
        (1 + MAX_FLOW_CURVE_OFFSET_PX / (lengthPx * 0.35)),
      4,
    );
  });

  test('falls back to surface distance without a CRS definition', async () => {
    const layersData = await getLayersData({
      custom: {bounds: [-180, -90, 180, 90]},
    });
    const offsets = layersData.lineAttributes.attributes.getCurveOffset.value;
    expect(offsets.every((offset) => offset > 0)).toBe(true);
  });
});
