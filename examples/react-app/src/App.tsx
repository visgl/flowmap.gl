/*
 * Copyright (c) Flowmap.gl contributors
 * Copyright (c) 2018-2020 Teralytics
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CustomProjectionViewState,
  GlobeViewState,
  Layer,
} from '@deck.gl/core';
import FlowmapCanvas from './map/FlowmapCanvas';
import ProjectedCanvas from './map/ProjectedCanvas';
import {
  CUSTOM_PROJECTIONS,
  getProjectionDataset,
  getProjectionViewState,
} from './map/projections';
import {FLOWMAP_LABELS_ANCHOR} from './map/basemap-style';
import {fetchGlobeData} from './globe/data';
import {initialConfig, initExampleGui, setWrapLongitudeEnabled} from './ui';
import {
  getViewStateForLocations,
  type FlowmapData,
  type ScaleState,
} from '@flowmap.gl/data';
import {
  fetchData,
  FlowDatum,
  LocationDatum,
  useUI,
} from '@flowmap.gl/examples-common';
import {
  FlowmapLayer,
  type FlowmapLayerProps,
  FlowmapLegendWidget,
  FlowmapLayerPickingInfo,
  PickingType,
} from '@flowmap.gl/layers';
import {setWorkerUrl} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {ReactNode, useEffect, useRef, useState} from 'react';
import type {ViewState as ViewportProps} from 'react-map-gl/maplibre';

setWorkerUrl(maplibreWorkerUrl);

type TooltipState = {
  position: {left: number; top: number};
  content: ReactNode;
};

function App() {
  const [globeViewState, setGlobeViewState] = useState<GlobeViewState>({
    longitude: -25,
    latitude: 25,
    zoom: 1.6,
  });
  const [config, setConfigValue] = useUI(initialConfig, initExampleGui);
  const globe = config.projection === 'globe';
  // Planar projections other than Web Mercator use deck.gl's CustomProjectionView.
  const customProjection = CUSTOM_PROJECTIONS[config.projection];
  const [customViewState, setCustomViewState] =
    useState<CustomProjectionViewState>(
      () =>
        customProjection?.initialViewState ?? {center: [0, 15, 0], zoom: 1.1},
    );
  const interleaved = config.canvasRendering !== 'separate';
  const [viewState, setViewState] = useState<ViewportProps>({
    longitude: 0,
    latitude: 20,
    zoom: 1,
    pitch: 0,
    bearing: 0,
    padding: {top: 0, bottom: 0, left: 0, right: 0},
  });
  const [data, setData] = useState<FlowmapData<LocationDatum, FlowDatum>>();
  const previousDataset = useRef('flights');
  const [dataError, setDataError] = useState<string>();
  const [tooltip, setTooltip] = useState<TooltipState>();
  const [scaleState, setScaleState] = useState<ScaleState>();
  useEffect(() => {
    let cancelled = false;
    setDataError(undefined);
    (async () => {
      try {
        const loadedData = await loadDataset(
          config.dataset,
          config.clusteringMethod,
        );
        if (!cancelled) {
          setData(loadedData);
          if (previousDataset.current !== config.dataset) {
            previousDataset.current = config.dataset;
            if (config.dataset !== 'flights') {
              const camera = getViewStateForLocations(
                loadedData.locations,
                (loc: LocationDatum) => [loc.lon, loc.lat],
                [globalThis.innerWidth, globalThis.innerHeight],
              );
              setViewState((previous) => ({...previous, ...camera}));
              setGlobeViewState(camera);
              const projection = CUSTOM_PROJECTIONS[config.projection];
              setCustomViewState(
                // Leaving a regional dataset also leaves its projection.
                projection?.basemap === 'regional' &&
                  projection.dataset === config.dataset
                  ? getProjectionViewState(
                      projection,
                      globalThis.innerWidth,
                      globalThis.innerHeight,
                      FRAME_PADDING,
                    )
                  : {
                      center: [camera.longitude, camera.latitude, 0],
                      zoom: camera.zoom,
                    },
              );
            } else {
              setGlobeViewState({longitude: -25, latitude: 25, zoom: 1.6});
              const projection = CUSTOM_PROJECTIONS[config.projection];
              if (projection) setCustomViewState(projection.initialViewState);
              setViewState((previous) => ({
                ...previous,
                longitude: 0,
                latitude: 20,
                zoom: 1,
              }));
            }
          }
        }
      } catch (error) {
        if (!cancelled) {
          setDataError(error instanceof Error ? error.message : String(error));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [config.clusteringMethod, config.dataset]);

  // Regional projections only make sense with the dataset they were made for:
  // selecting one loads its dataset, and loading another dataset leaves it.
  // On page load the projection from the URL wins.
  // Compare with the last dataset, so StrictMode's effect replay is a no-op.
  const lastDataset = useRef(config.dataset);
  useEffect(() => {
    if (lastDataset.current === config.dataset) return;
    lastDataset.current = config.dataset;
    const required = getProjectionDataset(config.projection);
    if (required && required !== config.dataset) {
      setConfigValue('projection', 'mercator');
    }
  }, [config.dataset]);
  useEffect(() => {
    const required = getProjectionDataset(config.projection);
    if (required && required !== config.dataset) {
      setConfigValue('dataset', required);
    }
  }, [config.projection]);

  // Frame world projections for world data, and regional ones for their region.
  useEffect(() => {
    const projection = CUSTOM_PROJECTIONS[config.projection];
    if (
      projection &&
      (projection.basemap === 'regional' ||
        previousDataset.current === 'flights')
    ) {
      setCustomViewState(
        getProjectionViewState(
          projection,
          globalThis.innerWidth,
          globalThis.innerHeight,
          FRAME_PADDING,
        ),
      );
    }
  }, [config.projection]);

  useEffect(() => {
    setTooltip(undefined);
  }, [config.projection, config.pickable]);
  useEffect(() => {
    setWrapLongitudeEnabled(config.projection === 'mercator');
  }, [config.projection]);
  const handleViewStateChange = ({viewState}: any) => {
    if (globe) setGlobeViewState(viewState);
    else setViewState(viewState);
    setTooltip(undefined);
  };
  const layers: Layer[] = [];
  const widgets = [];
  if (data) {
    // Set draw order on the original layer: cloning would wrap its picking handlers twice.
    const layerProps: FlowmapLayerProps<LocationDatum, FlowDatum> & {
      beforeId: string;
    } = {
      beforeId: FLOWMAP_LABELS_ANCHOR,
      // deck.gl requires a new layer ID when moving between MapView/GlobeView
      // and CustomProjectionView. Custom CRS changes keep the same layer.
      id: customProjection ? 'my-flowmap-layer-projected' : 'my-flowmap-layer',
      data,
      opacity: config.opacity,
      blendingMode: config.blendingMode,
      pickable: config.pickable,
      darkMode: config.darkMode,
      colorScheme: config.colorScheme,
      fadeAmount: config.fadeAmount,
      fadeEnabled: config.fadeEnabled,
      fadeOpacityEnabled: config.fadeOpacityEnabled,
      locationsEnabled: config.locationsEnabled,
      locationTotalsEnabled: config.locationTotalsEnabled,
      locationLabelsEnabled: config.locationLabelsEnabled,
      locationLabelProps: {
        characterSet: 'auto',
        getSize: 12,
        maxWidth: 14,
        wordBreak: 'break-word',
        lineHeight: 1.2,
        getColor: config.darkMode ? [255, 255, 255, 255] : [35, 55, 65, 255],
        outlineColor: config.darkMode
          ? [20, 25, 30, 255]
          : [255, 255, 255, 255],
        outlineWidth: 2,
      },
      flowLinesRenderingMode: config.flowLinesRenderingMode,
      clusteringEnabled: config.clusteringEnabled,
      clusteringAuto: config.clusteringAuto,
      clusteringLevel: config.clusteringLevel,
      adaptiveScalesEnabled: config.adaptiveScalesEnabled,
      highlightColor: config.highlightColor,
      maxTopFlowsDisplayNum: config.maxTopFlowsDisplayNum,
      flowEndpointsInViewportMode: config.flowEndpointsInViewportMode,
      flowLineThicknessScale: config.flowLineThicknessScale,
      flowLineCurviness: config.flowLineCurviness,
      wrapLongitude: config.wrapLongitude,
      scaleLock: {enabled: config.scaleLockEnabled},
      onScaleChange: setScaleState,
      getLocationId: (loc) => loc.id,
      getLocationLat: (loc) => loc.lat,
      getLocationLon: (loc) => loc.lon,
      getFlowOriginId: (flow) => flow.origin,
      getLocationName: (loc) => loc.name,
      getFlowDestId: (flow) => flow.dest,
      getFlowMagnitude: (flow) => flow.count,
      onHover: (info) => setTooltip(getTooltipState(info)),
      onClick: (info) =>
        console.log('clicked', info.object?.type, info.object, info),
    };
    layers.push(new FlowmapLayer<LocationDatum, FlowDatum>(layerProps));
  }
  if (scaleState?.flowThickness || scaleState?.locationCircles) {
    widgets.push(
      new FlowmapLegendWidget({
        scaleState,
        darkMode: config.darkMode,
        placement: 'bottom-left',
        style: {
          marginLeft: '15px',
          marginBottom: '44px',
        },
        sections: ['flowThickness', 'locationCircles'],
        showLockControl: true,
        onToggleLock: (locked) => setConfigValue('scaleLockEnabled', locked),
      }),
    );
  }
  if (!data) {
    return (
      <div className="basemap-status" role={dataError ? 'alert' : 'status'}>
        {dataError ? `Unable to load data: ${dataError}` : 'Loading data…'}
      </div>
    );
  }
  return (
    <div
      className={`flowmap-container ${config.darkMode ? 'dark' : 'light'} ${globe ? 'globe' : customProjection ? 'projected' : 'flat'} ${interleaved ? 'interleaved' : 'separate-canvas'}`}
      style={{position: 'relative'}}
    >
      {dataError && (
        <div className="basemap-status" role="alert">
          Unable to load data: {dataError}
        </div>
      )}
      {customProjection ? (
        <ProjectedCanvas
          projection={customProjection}
          darkMode={config.darkMode}
          viewState={customViewState}
          onViewStateChange={(viewState) => {
            setCustomViewState(viewState);
            setTooltip(undefined);
          }}
          layers={layers}
          widgets={widgets}
        />
      ) : (
        <FlowmapCanvas
          key={`${globe ? 'globe' : 'flat'}-${interleaved}`}
          projection={globe ? 'globe' : 'mercator'}
          interleaved={interleaved}
          blendingMode={config.blendingMode}
          darkMode={config.darkMode}
          labelsEnabled={config.basemapLabels}
          initialViewState={globe ? globeViewState : viewState}
          onMove={handleViewStateChange}
          layers={layers}
          widgets={widgets}
        />
      )}
      {tooltip && (
        <div className="tooltip" style={tooltip.position}>
          {tooltip.content}
        </div>
      )}
    </div>
  );
}

// Keep framed data clear of the legend (bottom left) and the controls (right).
const FRAME_PADDING = {top: 30, right: 290, bottom: 30, left: 190};

const SWISS_MIGRATION_URL = `${import.meta.env.BASE_URL}data/swiss-migration`;

function loadDataset(dataset: string, clusteringMethod: string) {
  switch (dataset) {
    case 'bixi':
      return fetchData(clusteringMethod);
    case 'swiss':
      // Intercantonal migration in Switzerland, by canton of origin and destination.
      return fetchData(clusteringMethod, SWISS_MIGRATION_URL);
    default:
      return fetchGlobeData(clusteringMethod);
  }
}

function getTooltipState(
  info: FlowmapLayerPickingInfo<LocationDatum, FlowDatum> | undefined,
): TooltipState | undefined {
  if (!info) return undefined;
  const {x, y, object} = info;
  const position = {left: x, top: y};
  switch (object?.type) {
    case PickingType.LOCATION:
      return {
        position,
        content: (
          <>
            <div>{object.name}</div>
            <div>Incoming trips: {object.totals.incomingCount}</div>
            <div>Outgoing trips: {object.totals.outgoingCount}</div>
            <div>Internal or round trips: {object.totals.internalCount}</div>
          </>
        ),
      };
    case PickingType.FLOW:
      return {
        position,
        content: (
          <>
            <div>
              {object.origin.id} → {object.dest.id}
            </div>
            <div>{object.count}</div>
          </>
        ),
      };
  }
  return undefined;
}

export default App;
