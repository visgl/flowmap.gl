/*
 * Copyright (c) Flowmap.gl contributors
 * Copyright (c) 2018-2020 Teralytics
 * SPDX-License-Identifier: Apache-2.0
 */

import type {RGBA} from './colors.js';

export type FlowmapData<L, F> = {
  locations: Iterable<L> | undefined;
  flows: Iterable<F> | undefined;
  clusterLevels?: ClusterLevels;
};

export type ScaleLockDomains = {
  flowMagnitude?: [number, number];
  locationTotals?: [number, number];
};

export type ScaleLock = {
  enabled: boolean;
  domains?: ScaleLockDomains;
};

export type FlowScaleSample = {
  magnitude: number;
  thickness: number;
  color: RGBA;
};

export type ScaleState = {
  locked: boolean;
  domains?: ScaleLockDomains;
  flowThickness?: {
    domain: [number, number];
    thicknessRange: [number, number];
    samples: FlowScaleSample[];
    outOfScale?: {
      color: RGBA;
      magnitude: number;
      thickness: number;
    };
  };
  locationCircles?: {
    domain: [number, number];
    radiusRange: [number, number];
    colors: {
      incoming: RGBA;
      outgoing: RGBA;
      empty: RGBA;
    };
    outOfScale?: {
      color: RGBA;
      magnitude: number;
      radius: number;
    };
  };
};

export interface ViewState {
  latitude: number;
  longitude: number;
  zoom: number;
  bearing?: number;
  pitch?: number;
  altitude?: number;
}

export type FlowAccessor<F, T> = (flow: F) => T; // objectInfo?: AccessorObjectInfo,
export type LocationAccessor<L, T> = (location: L) => T;
export type FlowLinesRenderingMode =
  | 'straight'
  | 'animated-straight'
  | 'curved';

export interface FlowAccessors<F> {
  getFlowOriginId: FlowAccessor<F, string | number>;
  getFlowDestId: FlowAccessor<F, string | number>;
  getFlowMagnitude: FlowAccessor<F, number>;
  getFlowTime?: FlowAccessor<F, Date>; // TODO: use number instead of Date
  // getFlowColor?: FlowAccessor<string | undefined>;
}

export interface LocationAccessors<L> {
  getLocationId: LocationAccessor<L, string | number>;
  getLocationName?: LocationAccessor<L, string>;
  getLocationLat: LocationAccessor<L, number>;
  getLocationLon: LocationAccessor<L, number>;
  getLocationClusterName?: (locationIds: (string | number)[]) => string;
  // getLocationTotalIn?: LocationAccessor<number>;
  // getLocationTotalOut?: LocationAccessor<number>;
  // getLocationTotalInternal?: LocationAccessor<number>;
}

export type FlowmapDataAccessors<L, F> = LocationAccessors<L> &
  FlowAccessors<F>;

export interface LocationTotals {
  incomingCount: number;
  outgoingCount: number;
  internalCount: number;
}

// export interface LocationsTotals {
//   incoming: {[id: string]: number};
//   outgoing: {[id: string]: number};
//   internal: {[id: string]: number};
// }

export interface CountByTime {
  time: Date;
  count: number;
}

export interface ViewportProps {
  /** Serializable globe camera for visibility filtering, including worker providers. */
  globe?: {
    /** Effective zoom for the generated spherical cluster hierarchy. */
    clusterZoom?: number;
    /** Conservative rendered-flow displacement from its great circle, in common units. */
    maxFlowDisplacement?: number;
    cameraPosition: number[];
    viewProjectionMatrix: number[];
  };
  /**
   * Serializable state of a planar deck.gl `CustomProjectionView` viewport.
   * Positions are WGS84; the view converts them to `crs` on the CPU.
   */
  custom?: {
    /**
     * CRS definition (e.g. a PROJ string) accepted by math.gl's projection
     * engine. Data providers resolve it to compute curve offsets in the target
     * projection; without it, they fall back to great-circle lengths.
     */
    crs?: string;
    /**
     * Conservative [west, south, east, north] WGS84 bounds of the visible area
     * (including padding), used for viewport filtering.
     */
    bounds: [number, number, number, number];
  };
  /**
   * Whether a flat map repeats copies of the world horizontally (deck.gl
   * `MapView` `repeat`, or MapLibre's `renderWorldCopies`). Viewport queries
   * then wrap across the antimeridian.
   */
  repeat?: boolean;
  width: number;
  height: number;
  latitude: number;
  longitude: number;
  zoom?: number;
  bearing?: number;
  pitch?: number;
  altitude?: number;
  maxZoom?: number;
  minZoom?: number;
  maxPitch?: number;
  minPitch?: number;
  transitionDuration?: number | 'auto';
  transitionInterpolator?: any;
  transitionInterruption?: any;
  transitionEasing?: any;
}

export interface ClusterNode {
  id: string | number;
  zoom: number;
  lat: number;
  lon: number;
}

export interface ClusterLevel {
  zoom: number;
  nodes: ClusterNode[];
}

export type ClusterLevels = ClusterLevel[];

// non-leaf cluster node
export interface Cluster extends ClusterNode {
  name?: string;
  children: string[];
}

export function isCluster(c: ClusterNode): c is Cluster {
  const {children} = c as Cluster;
  return children && children.length > 0;
}

export function isLocationClusterNode<L>(l: L | ClusterNode): l is ClusterNode {
  const {zoom} = l as ClusterNode;
  return zoom !== undefined;
}

export interface AggregateFlow {
  origin: string | number;
  dest: string | number;
  count: number;
  aggregate: true;
}

export function isAggregateFlow(
  flow: Record<string, any>,
): flow is AggregateFlow {
  return (
    flow &&
    // flow.origin !== undefined &&
    // flow.dest !== undefined &&
    // flow.count !== undefined &&
    (flow.aggregate ? true : false)
  );
}

export interface FlowCountsMapReduce<F, T = any> {
  map: (flow: F) => T;
  reduce: (accumulated: T, val: T) => T;
}

export enum LocationFilterMode {
  ALL = 'ALL',
  INCOMING = 'INCOMING',
  OUTGOING = 'OUTGOING',
  BETWEEN = 'BETWEEN',
}

export interface FlowCirclesLayerAttributes {
  length: number;
  attributes: {
    getPosition: LayersDataAttrValues<Float64Array>;
    getColor: LayersDataAttrValues<Uint8Array>;
    getInRadius: LayersDataAttrValues<Float32Array>;
    getOutRadius: LayersDataAttrValues<Float32Array>;
    getOutOfScale?: LayersDataAttrValues<Float32Array>;
  };
}

export interface FlowLinesLayerAttributes {
  length: number;
  attributes: {
    getSourcePosition: LayersDataAttrValues<Float64Array>;
    getTargetPosition: LayersDataAttrValues<Float64Array>;
    getThickness: LayersDataAttrValues<Float32Array>;
    getColor: LayersDataAttrValues<Uint8Array>;
    getEndpointOffsets: LayersDataAttrValues<Float32Array>;
    getStaggering?: LayersDataAttrValues<Float32Array>;
    getHasReverseFlow?: LayersDataAttrValues<Float32Array>;
    getCurveOffset?: LayersDataAttrValues<Float32Array>;
  };
}

export interface LayersData {
  circleAttributes: FlowCirclesLayerAttributes;
  lineAttributes: FlowLinesLayerAttributes;
  locationLabels?: string[];
  scaleDomains?: ScaleLockDomains;
  scaleState?: ScaleState;
}

export type LayersDataAttrValues<T> = {value: T; size: number};
