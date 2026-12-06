/*
 * Copyright (c) Flowmap.gl contributors
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Planar custom projections (deck.gl `CustomProjectionView`).
 *
 * The data provider can run in a worker, so `ViewportProps` carries only the
 * serializable CRS definition. It is resolved with math.gl's projection engine
 * (asynchronously, once per definition) before layer data is computed.
 */

/** deck.gl's CustomProjectionViewport common-space normalization. */
const EARTH_CIRCUMFERENCE = 40075016.6855;
const COMMON_UNITS_PER_METER = 512 / EARTH_CIRCUMFERENCE;

/** Projects WGS84 longitude/latitude to deck.gl common units at zoom 0. */
export type CustomProjector = (
  longitude: number,
  latitude: number,
) => [number, number];

type Entry = {
  promise: Promise<void>;
  projector?: CustomProjector;
  error?: unknown;
};

const cache = new Map<string, Entry>();

/** Resolve a CRS definition once. Failures are retained and never thrown. */
export function prepareCustomProjection(crs: string): Promise<void> {
  let entry = cache.get(crs);
  if (!entry) {
    const created: Entry = {promise: Promise.resolve()};
    created.promise = (async () => {
      try {
        const {projectionEngine} =
          await import('@math.gl/geospatial/projection');
        const descriptor = await projectionEngine.getCRS(crs);
        created.projector = createProjector(descriptor);
      } catch (error) {
        created.error = error;
      }
    })();
    cache.set(crs, created);
    entry = created;
  }
  return entry.promise;
}

/** Returns the projector if `prepareCustomProjection` has completed. */
export function getCustomProjector(
  crs: string | undefined,
): CustomProjector | undefined {
  return crs ? cache.get(crs)?.projector : undefined;
}

function createProjector(descriptor: any): CustomProjector | undefined {
  const converter = descriptor?.converter?.WGS84;
  const scaleX = descriptor?.xUnit?.metersPerUnit;
  const scaleY = descriptor?.yUnit?.metersPerUnit;
  if (
    !converter ||
    !(Number.isFinite(scaleX) && scaleX > 0) ||
    !(Number.isFinite(scaleY) && scaleY > 0)
  ) {
    return undefined;
  }
  return (longitude, latitude) => {
    const [x, y] = converter.from(
      converter.normalize([longitude, latitude, 0]),
    );
    return [
      x * scaleX * COMMON_UNITS_PER_METER,
      y * scaleY * COMMON_UNITS_PER_METER,
    ];
  };
}
