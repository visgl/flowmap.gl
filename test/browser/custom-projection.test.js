import {_CustomProjectionView as CustomProjectionView} from '@deck.gl/core';
import {FlowmapLayer} from '@flowmap.gl/layers';
import {getCustomProjector} from '@flowmap.gl/data';
import {assert, test} from 'vitest';
import {captureLayers, frames, setupDeck} from './helpers.js';

const WIDTH = 640;
const HEIGHT = 480;
const EQUAL_EARTH = '+proj=eqearth +lon_0=0 +datum=WGS84 +units=m';
const NORTH_POLAR =
  '+proj=stere +lat_0=90 +lat_ts=71 +lon_0=0 +datum=WGS84 +units=m';
const SWISS_LV95 =
  '+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +k_0=1 ' +
  '+x_0=2600000 +y_0=1200000 +ellps=bessel ' +
  '+towgs84=674.374,15.056,405.346,0,0,0,0 +units=m +no_defs';

const harness = setupDeck({width: WIDTH, height: HEIGHT});

const data = {
  locations: [
    {id: 'a', lon: -40, lat: 55},
    {id: 'b', lon: 40, lat: 60},
    {id: 'c', lon: 140, lat: -30},
  ],
  flows: [
    {origin: 'a', dest: 'b', count: 100},
    {origin: 'b', dest: 'a', count: 40},
  ],
};

const makeLayer = (props = {}) =>
  new FlowmapLayer({
    id: 'custom-projection',
    data,
    pickable: true,
    clusteringEnabled: false,
    adaptiveScalesEnabled: false,
    fadeEnabled: false,
    darkMode: true,
    getLocationId: (d) => d.id,
    getLocationLon: (d) => d.lon,
    getLocationLat: (d) => d.lat,
    getFlowOriginId: (d) => d.origin,
    getFlowDestId: (d) => d.dest,
    getFlowMagnitude: (d) => d.count,
    ...props,
  });

async function setCustomView(deck, crs, viewState) {
  deck.setProps({
    views: new CustomProjectionView({
      id: 'custom',
      crs,
      clear: true,
      clearColor: [0, 0, 0, 255],
    }),
    viewState,
  });
  // The view resolves its CRS descriptor asynchronously.
  for (let i = 0; i < 50; i++) {
    const viewport = deck.getViewports()[0];
    if (viewport?.crs?.signature === crs) return viewport;
    await frames();
  }
  throw new Error(`CustomProjectionView did not resolve ${crs}`);
}

function pixelAt(pixels, [x, y]) {
  const row = HEIGHT - 1 - Math.round(y);
  const offset = (row * WIDTH + Math.round(x)) * 4;
  return Array.from(pixels.subarray(offset, offset + 4));
}

const isDrawn = (pixel) => pixel[0] + pixel[1] + pixel[2] > 60;

test.each([
  ['Equal Earth', EQUAL_EARTH, {center: [0, 45, 0], zoom: 0.5}],
  ['north polar stereographic', NORTH_POLAR, {center: [0, 90, 0], zoom: 0}],
])(
  'draws locations at their projected positions (%s)',
  async (name, crs, viewState) => {
    const deck = harness.deck;
    const viewport = await setCustomView(deck, crs, viewState);
    const pixels = await captureLayers(deck, [
      makeLayer({flowLinesRenderingMode: 'straight'}),
    ]);
    for (const {id, lon, lat} of data.locations.slice(0, 2)) {
      const position = viewport.project([lon, lat]);
      assert(
        position.every(Number.isFinite) &&
          position[0] > 0 &&
          position[0] < WIDTH &&
          position[1] > 0 &&
          position[1] < HEIGHT,
        `${id} should be on screen in ${name}`,
      );
      assert(
        isDrawn(pixelAt(pixels, position)),
        `Expected location ${id} at ${position.map(Math.round)} in ${name}`,
      );
    }
  },
);

test.each(['straight', 'curved', 'animated-straight'])(
  'renders and picks %s flows in the projected plane',
  async (flowLinesRenderingMode) => {
    const deck = harness.deck;
    const viewport = await setCustomView(deck, EQUAL_EARTH, {
      center: [0, 45, 0],
      zoom: 0.5,
    });
    const layer = makeLayer({
      flowLinesRenderingMode,
      locationsEnabled: false,
      // Larger arrows are easier to hit on the projected chord.
      flowLineThicknessScale: 2,
    });
    const pixels = await captureLayers(deck, [layer]);
    const [ax, ay] = viewport.project([-40, 55]);
    const [bx, by] = viewport.project([40, 60]);
    const midpoint = [(ax + bx) / 2, (ay + by) / 2];
    const lit = pixels.some((value, i) => i % 4 !== 3 && value > 30);
    assert(lit, `${flowLinesRenderingMode} drew nothing`);

    const info = deck.pickObject({
      x: midpoint[0],
      y: midpoint[1],
      radius: flowLinesRenderingMode === 'curved' ? 96 : 24,
    });
    assert(info?.picked, `${flowLinesRenderingMode} flow was not picked`);
    assert.equal(info.layer.id, layer.id);
  },
);

test('passes serializable viewport bounds and resolves the CRS for data', async () => {
  const deck = harness.deck;
  await setCustomView(deck, EQUAL_EARTH, {center: [10, 50, 0], zoom: 3.5});
  const layer = makeLayer({flowLinesRenderingMode: 'curved'});
  deck.setProps({layers: [layer]});
  await frames();

  const {viewport} = layer.state.dataProvider.getFlowmapState();
  assert.isUndefined(viewport.globe);
  assert.equal(viewport.custom.crs, EQUAL_EARTH);
  // The state must survive a worker boundary.
  assert.deepEqual(JSON.parse(JSON.stringify(viewport)), viewport);
  const [west, south, east, north] = viewport.custom.bounds;
  assert(west < 10 && east > 10 && south < 50 && north > 50);
  assert(east - west < 180, 'Zoomed-in bounds should not span the world');
  assert.closeTo(viewport.zoom, 3.5, 1e-9);
  assert.isFunction(getCustomProjector(EQUAL_EARTH));

  // Locations outside the visible bounds are filtered out (Australia).
  const circlePositions =
    layer.state.layersData.circleAttributes.attributes.getPosition.value;
  for (let i = 0; i < circlePositions.length; i += 3) {
    assert.notEqual(circlePositions[i], 140, 'Off-screen location was drawn');
  }

  // Curve offsets are computed from the projected chord.
  const offsets =
    layer.state.layersData.lineAttributes.attributes.getCurveOffset.value;
  assert(offsets.length > 0 && offsets.every((d) => d > 0));
});

test('widens longitude bounds only for views crossing the antimeridian', async () => {
  const deck = harness.deck;
  for (const [crs, longitude, crosses] of [
    [EQUAL_EARTH, 0, false],
    [EQUAL_EARTH.replace('+lon_0=0', '+lon_0=180'), 180, true],
  ]) {
    await setCustomView(deck, crs, {center: [longitude, 0, 0], zoom: 1.7});
    const layer = makeLayer();
    deck.setProps({layers: [layer]});
    await frames();
    const {viewport} = layer.state.dataProvider.getFlowmapState();
    const [west, , east] = viewport.custom.bounds;
    assert(east - west > 180, 'The view should span more than a hemisphere');
    assert.equal(west === -180 && east === 180, crosses, crs);
  }
});

test('falls back to world bounds when the projection domain edge is visible', async () => {
  const deck = harness.deck;
  await setCustomView(deck, EQUAL_EARTH, {center: [0, 0, 0], zoom: -1});
  const layer = makeLayer();
  deck.setProps({layers: [layer]});
  await frames();
  const {viewport} = layer.state.dataProvider.getFlowmapState();
  assert.deepEqual(viewport.custom.bounds, [-180, -90, 180, 90]);
  // Every location having flows is retained.
  assert.equal(layer.state.layersData.circleAttributes.length, 2);
});

test('moves rendered positions when the CRS changes at runtime', async () => {
  const deck = harness.deck;
  let viewport = await setCustomView(deck, EQUAL_EARTH, {
    center: [0, 60, 0],
    zoom: 0.5,
  });
  const layer = makeLayer({flowLinesRenderingMode: 'straight'});
  await captureLayers(deck, [layer]);
  const before = viewport.project([40, 60]);

  viewport = await setCustomView(deck, NORTH_POLAR, {
    center: [0, 90, 0],
    zoom: 0,
  });
  const pixels = await captureLayers(deck, [makeLayer()]);
  const after = viewport.project([40, 60]);
  assert(
    Math.hypot(after[0] - before[0], after[1] - before[1]) > 20,
    'Test positions should differ between the projections',
  );
  assert(
    isDrawn(pixelAt(pixels, after)),
    'Location should move to its polar stereographic position',
  );
});

test('renders, picks and bounds flows in a regional projection (Swiss LV95)', async () => {
  const deck = harness.deck;
  const viewport = await setCustomView(deck, SWISS_LV95, {
    center: [8.23, 46.81, 0],
    zoom: 7,
  });
  const swiss = {
    locations: [
      {id: 'ZH', lon: 8.655, lat: 47.413},
      {id: 'GE', lon: 6.131, lat: 46.217},
      {id: 'BE', lon: 7.625, lat: 46.822},
      {id: 'NYC', lon: -74, lat: 40.7},
    ],
    flows: [
      {origin: 'ZH', dest: 'GE', count: 100},
      {origin: 'GE', dest: 'BE', count: 50},
      {origin: 'NYC', dest: 'ZH', count: 10},
    ],
  };
  const layer = makeLayer({
    data: swiss,
    flowLinesRenderingMode: 'straight',
    flowEndpointsInViewportMode: 'both',
  });
  const pixels = await captureLayers(deck, [layer]);
  for (const {id, lon, lat} of swiss.locations.slice(0, 3)) {
    const position = viewport.project([lon, lat]);
    assert(
      isDrawn(pixelAt(pixels, position)),
      `Expected ${id} at ${position.map(Math.round)}`,
    );
  }

  const {viewport: state} = layer.state.dataProvider.getFlowmapState();
  const [west, south, east, north] = state.custom.bounds;
  assert(west > 0 && east < 20 && south > 40 && north < 55, 'Swiss bounds');
  // The transatlantic flow has an endpoint outside the visible area.
  assert.equal(layer.state.layersData.lineAttributes.length, 2);

  const [ax, ay] = viewport.project([8.655, 47.413]);
  const [bx, by] = viewport.project([6.131, 46.217]);
  const info = deck.pickObject({x: (ax + bx) / 2, y: (ay + by) / 2, radius: 8});
  assert(info?.picked, 'Swiss flow was not picked');
  assert.equal(info.layer.id, layer.id);
});
