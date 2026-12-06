/*
 * Copyright (c) Flowmap.gl contributors
 * Copyright (c) 2018-2020 Teralytics
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Cluster,
  ClusterNode,
  FlowmapData,
  FlowmapDataAccessors,
  FlowmapDataProvider,
  LayersData,
  LocationTotals,
  ViewportProps,
  FlowmapState,
  AggregateFlow,
  LocalFlowmapDataProvider,
} from '@flowmap.gl/data';
import {load} from '@loaders.gl/core';
import {CSVLoader} from '@loaders.gl/tables/csv';
import {getClusterLevelsH3} from '@flowmap.gl/examples-common/src/h3-clustering.js';

const LOADERS = [CSVLoader];
// loaders.gl v5 parses CSV to Arrow tables by default.
const LOAD_OPTIONS = {csv: {shape: 'object-row-table'}} as const;

function getRows(table: {data: unknown}) {
  return table.data as Array<Record<string, unknown>>;
}

export type WorkerDataProviderProps = {
  clusteringMethod?: string;
  flows: {
    url: string;
    columns: {
      originId: string;
      destId: string;
      count: string;
    };
  };
  locations: {
    url: string;
    columns: {
      id: string;
      name: string;
      lat: string;
      lon: string;
    };
  };
};

export type LocationDatum = Record<string, unknown>;
export type FlowDatum = Record<string, unknown>;

export default class WorkerFlowmapDataProvider implements FlowmapDataProvider<
  LocationDatum,
  FlowDatum
> {
  private props: WorkerDataProviderProps;
  private localProvider: LocalFlowmapDataProvider<LocationDatum, FlowDatum>;

  constructor(props: WorkerDataProviderProps) {
    this.props = props;
    this.localProvider = new LocalFlowmapDataProvider({
      getFlowOriginId: (flow) => flow[props.flows.columns.originId] as string,
      getFlowDestId: (flow) => flow[props.flows.columns.destId] as string,
      getFlowMagnitude: (flow) => flow[props.flows.columns.count] as number,
      // getFlowTime: (flow) => flow.time,
      getLocationLat: (location) =>
        location[props.locations.columns.lat] as number,
      getLocationLon: (location) =>
        location[props.locations.columns.lon] as number,
      getLocationName: (location) =>
        location[props.locations.columns.name] as string,
      getLocationId: (location) =>
        location[props.locations.columns.id] as string,
    });
  }

  async loadData() {
    const [locations, flows] = await Promise.all([
      load(this.props.locations.url, LOADERS, LOAD_OPTIONS),
      load(this.props.flows.url, LOADERS, LOAD_OPTIONS),
    ]);
    this.localProvider.setFlowmapData({
      locations: getRows(locations) as LocationDatum[],
      flows: getRows(flows) as FlowDatum[],
      clusterLevels:
        this.props.clusteringMethod === 'H3'
          ? getClusterLevelsH3(
              getRows(locations).map((location) => ({
                id: location[this.props.locations.columns.id] as string,
                name: location[this.props.locations.columns.name] as string,
                lat: Number(location[this.props.locations.columns.lat]),
                lon: Number(location[this.props.locations.columns.lon]),
              })),
            )
          : undefined,
    });
  }

  setAccessors(_accessors: FlowmapDataAccessors<LocationDatum, FlowDatum>) {
    throw new Error('Not supported');
  }

  async setFlowmapData(
    _flowmapData: FlowmapData<LocationDatum, FlowDatum>,
  ): Promise<void> {
    throw new Error('Not supported');
  }

  async setFlowmapState(flowmapState: FlowmapState): Promise<void> {
    await this.localProvider.setFlowmapState(flowmapState);
  }

  async getFlowByIndex(
    idx: number,
  ): Promise<FlowDatum | AggregateFlow | undefined> {
    return this.localProvider.getFlowByIndex(idx);
  }

  async getLocationByIndex(
    idx: number,
  ): Promise<LocationDatum | ClusterNode | undefined> {
    return this.localProvider.getLocationByIndex(idx);
  }

  async getLayersData(): Promise<LayersData | undefined> {
    return await this.localProvider.getLayersData();
  }

  async getLocationById(
    id: string | number,
  ): Promise<LocationDatum | Cluster | undefined> {
    return this.localProvider.getLocationById(id);
  }

  async getTotalsForLocation(
    id: string | number,
  ): Promise<LocationTotals | undefined> {
    return this.localProvider.getTotalsForLocation(id);
  }

  getViewportForLocations(
    dims: [number, number],
  ): Promise<ViewportProps | undefined> {
    return this.localProvider.getViewportForLocations(dims);
  }

  async updateLayersData(
    setLayersData: (layersData: LayersData | undefined) => void,
  ) {
    setLayersData(await this.getLayersData());
  }
}
