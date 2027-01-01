/*
 * Copyright (c) Flowmap.gl contributors
 * Copyright (c) 2018-2020 Teralytics
 * SPDX-License-Identifier: Apache-2.0
 */
import {CompositeLayer, log, type Viewport} from '@deck.gl/core';
import GlobeOcclusionExtension from './GlobeOcclusionExtension.js';
import {
  getViewportProjection,
  isCustomProjectionViewport,
  isGlobeViewport,
} from './projection.js';

import {ScatterplotLayer} from '@deck.gl/layers';
import LocationLabelsLayer, {
  getLocationLabelProps,
  type LocationLabelProps,
} from './LocationLabelsLayer.js';
import {
  FilterState,
  FlowEndpointsInViewportMode,
  FlowLinesLayerAttributes,
  FlowLinesRenderingMode,
  FlowmapAggregateAccessors,
  FlowmapData,
  FlowmapDataAccessors,
  FlowmapDataProvider,
  LayersData,
  LocalFlowmapDataProvider,
  ScaleLock,
  ScaleLockDomains,
  ScaleState,
  ViewportProps,
  colorAsRgba,
  getFlowLineAttributesByIndex,
  getFlowmapColors,
  getLocationCoordsByIndex,
  getOuterCircleRadiusByIndex,
  isFlowmapData,
  isFlowmapDataProvider,
} from '@flowmap.gl/data';
import {NO_DEPTH_TEST, type BlendingMode} from './flowBlending.js';
import AnimatedFlowLinesLayer from './AnimatedFlowLinesLayer/index.js';
import CurvedFlowLinesLayer from './CurvedFlowLinesLayer/index.js';
import {getGlobeFlowMaxDisplacementPixels} from './CurvedFlowLinesLayer/globe-flow.glsl.js';
import FlowCirclesLayer from './FlowCirclesLayer/index.js';
import FlowLinesLayer from './FlowLinesLayer/index.js';
import {
  FlowmapLayerPickingInfo,
  LayerProps,
  PickingInfo,
  PickingType,
} from './types.js';

const globeOcclusion = new GlobeOcclusionExtension();

export type FlowmapLayerProps<
  L extends Record<string, any>,
  F extends Record<string, any>,
> = {
  data?: FlowmapData<L, F>;
  dataProvider?: FlowmapDataProvider<L, F>;
  /** Bind to one view. Unset retains legacy drawing in every flat view. */
  viewId?: string;
  filter?: FilterState;
  locationsEnabled?: boolean;
  locationTotalsEnabled?: boolean;
  locationLabelsEnabled?: boolean;
  /** TextLayer styling and accessors for generated location/cluster labels. */
  locationLabelProps?: LocationLabelProps;
  adaptiveScalesEnabled?: boolean;
  flowLineThicknessScale?: number;
  flowLineCurviness?: number;
  flowLinesRenderingMode?: FlowLinesRenderingMode;
  /**
   * On flat maps, draw routes spanning more than 180° of longitude the shorter
   * way, across the antimeridian, like deck.gl's `wrapLongitude`. Globe routes
   * always follow great circles. Default false.
   */
  wrapLongitude?: boolean;
  animationEnabled?: boolean;
  clusteringEnabled?: boolean;
  clusteringLevel?: number;
  blendingMode?: BlendingMode;
  fadeEnabled?: boolean;
  fadeOpacityEnabled?: boolean;
  clusteringAuto?: boolean;
  darkMode?: boolean;
  fadeAmount?: number;
  colorScheme?: string | string[];
  highlightColor?: string | number[];
  maxTopFlowsDisplayNum?: number;
  flowEndpointsInViewportMode?: FlowEndpointsInViewportMode;
  scaleLock?: ScaleLock;
  onScaleChange?: (scaleState: ScaleState | undefined) => void;
  onHover?: (
    info: FlowmapLayerPickingInfo<L, F> | undefined,
    event: SourceEvent,
  ) => void;
  onClick?: (info: FlowmapLayerPickingInfo<L, F>, event: SourceEvent) => void;
} & Partial<FlowmapDataAccessors<L, F>> &
  LayerProps;

const PROPS_TO_CAUSE_LAYER_DATA_UPDATE: string[] = [
  'filter',
  'viewId',
  'locationsEnabled',
  'locationTotalsEnabled',
  'locationLabelsEnabled',
  'adaptiveScalesEnabled',
  'flowLinesRenderingMode',
  'animationEnabled',
  'clusteringEnabled',
  'clusteringLevel',
  'blendingMode',
  'fadeEnabled',
  'fadeOpacityEnabled',
  'clusteringAuto',
  'darkMode',
  'fadeAmount',
  'colorScheme',
  'highlightColor',
  'maxTopFlowsDisplayNum',
  'flowEndpointsInViewportMode',
  'flowLineThicknessScale',
  'wrapLongitude',
];

const DEFAULT_FLOW_LINES_RENDERING_MODE: FlowLinesRenderingMode = 'straight';

enum HighlightType {
  LOCATION = 'location',
  FLOW = 'flow',
}

type HighlightedLocationObject = {
  type: HighlightType.LOCATION;
  coords: [number, number];
  radius: number;
};

type HighlightedFlowObject = {
  type: HighlightType.FLOW;
  lineAttributes: FlowLinesLayerAttributes;
};

type HighlightedObject = HighlightedLocationObject | HighlightedFlowObject;

type State<L extends Record<string, any>, F extends Record<string, any>> = {
  accessors: FlowmapAggregateAccessors<L, F>;
  dataProvider: FlowmapDataProvider<L, F>;
  layersData: LayersData | undefined;
  highlightedObject: HighlightedObject | undefined;
  pickingInfo: FlowmapLayerPickingInfo<L, F> | undefined;
  lockedScaleDomains: ScaleLockDomains | undefined;
  lastHoverTime: number | undefined;
  lastClickTime: number | undefined;
};

export type SourceEvent = {srcEvent: MouseEvent};

export default class FlowmapLayer<
  L extends Record<string, any>,
  F extends Record<string, any>,
> extends CompositeLayer {
  private _didWarnAboutAnimationEnabledDeprecation = false;
  private _didWarnAboutAnimationEnabledConflict = false;

  static defaultProps = {
    darkMode: true,
    blendingMode: 'normal' as BlendingMode,
    fadeAmount: 50,
    locationsEnabled: true,
    locationTotalsEnabled: true,
    locationLabelsEnabled: false,
    clusteringEnabled: true,
    fadeEnabled: true,
    fadeOpacityEnabled: false,
    clusteringAuto: true,
    clusteringLevel: undefined,
    adaptiveScalesEnabled: true,
    flowLineThicknessScale: 1,
    flowLineCurviness: 1,
    colorScheme: 'Teal',
    highlightColor: 'orange',
    maxTopFlowsDisplayNum: 5000,
    flowEndpointsInViewportMode: 'any',
  };
  state!: State<L, F>;

  private get typedProps(): FlowmapLayerProps<L, F> {
    return this.props as unknown as FlowmapLayerProps<L, F>;
  }

  public constructor(props: FlowmapLayerProps<L, F>) {
    super({
      ...props,
      onHover: ((info: PickingInfo<any>, event: SourceEvent) => {
        const startTime = Date.now();
        this.setState({
          highlightedObject: this._getHighlightedObject(info),
          lastHoverTime: startTime,
        });

        const {onHover} = props;
        if (onHover) {
          this._getFlowmapLayerPickingInfo(info).then((info) => {
            if ((this.state?.lastHoverTime ?? 0) <= startTime) {
              this.setState({pickingInfo: info});
              onHover(info, event);
            } else {
              // Skipping, because this is not the latest hover event
            }
          });
        }
      }) as any,
      onClick: ((info: PickingInfo<any>, event: SourceEvent) => {
        const {onClick} = props;
        const startTime = Date.now();
        this.setState({
          lastClickTime: startTime,
        });
        if (onClick) {
          this._getFlowmapLayerPickingInfo(info).then((info) => {
            if ((this.state?.lastClickTime ?? 0) <= startTime) {
              this.setState({pickingInfo: info});
              if (info) {
                onClick(info, event);
              }
            } else {
              // Skipping, because this is not the latest hover event
            }
          });
        }
      }) as any,
    } as any);
  }

  initializeState() {
    if (this.context.device.type === 'webgpu') {
      throw new Error(
        "FlowmapLayer requires WebGL2. Pass deviceProps: {type: 'webgl'} to Deck or DeckGL.",
      );
    }
    this.state = {
      accessors: new FlowmapAggregateAccessors<L, F>(
        this.typedProps as FlowmapDataAccessors<L, F>,
      ),
      dataProvider: this._getOrMakeDataProvider(),
      layersData: undefined,
      highlightedObject: undefined,
      pickingInfo: undefined,
      lockedScaleDomains: this.typedProps.scaleLock?.domains,
      lastHoverTime: undefined,
      lastClickTime: undefined,
    };
  }

  getPickingInfo({info}: Record<string, any>) {
    // This is for onHover event handlers set on the <DeckGL> component
    if (!info.object) {
      const object = this.state?.pickingInfo?.object;
      if (object) {
        return {
          ...info,
          object,
          picked: true,
        };
      }
    }
    return info;
  }

  // private _updateAccessors() {
  //   this.state?.dataProvider?.setAccessors(this.props);
  //   this.setState({accessors: new FlowmapAggregateAccessors(this.props)});
  // }

  private _getOrMakeDataProvider() {
    const {data, dataProvider} = this.typedProps;
    if (dataProvider && isFlowmapDataProvider<L, F>(dataProvider as any)) {
      return dataProvider;
    } else if (data && isFlowmapData<L, F>(data as any)) {
      const dataProvider = new LocalFlowmapDataProvider<L, F>(
        this.typedProps as FlowmapDataAccessors<L, F>,
      );
      dataProvider.setFlowmapData(data);
      return dataProvider;
    }
    throw new Error(
      'FlowmapLayer: data must be a FlowmapDataProvider or FlowmapData',
    );
  }

  private _updateDataProvider() {
    this.setState({dataProvider: this._getOrMakeDataProvider()});
  }

  shouldUpdateState(params: any): boolean {
    const {changeFlags} = params;
    // if (this._viewportChanged()) {
    //   return true;
    // }
    if (changeFlags.viewportChanged) {
      return true;
    }
    return super.shouldUpdateState(params);
    // TODO: be smarter on when to update
    // (e.g. ignore viewport changes when adaptiveScalesEnabled and clustering are false)
  }

  updateState(params: any): void {
    super.updateState(params);
    const {oldProps, props, changeFlags} = params;
    const nextLockedScaleDomains = this._getNextLockedScaleDomains(
      oldProps,
      props,
    );
    if (nextLockedScaleDomains !== this.state?.lockedScaleDomains) {
      this.setState({lockedScaleDomains: nextLockedScaleDomains});
    }
    if (changeFlags.propsChanged) {
      // this._updateAccessors();
    }
    if (changeFlags.dataChanged) {
      this._updateDataProvider();
    }
    if (changeFlags.viewportChanged || changeFlags.dataChanged) {
      this.setState({highlightedObject: undefined});
    }
    if (oldProps.pickable !== props.pickable) {
      this.setState({highlightedObject: undefined, pickingInfo: undefined});
    }

    if (
      changeFlags.viewportChanged ||
      changeFlags.dataChanged ||
      (changeFlags.propsChanged &&
        (PROPS_TO_CAUSE_LAYER_DATA_UPDATE.some(
          (prop) => oldProps[prop] !== props[prop],
        ) ||
          !areScaleLocksEqual(oldProps.scaleLock, props.scaleLock) ||
          // Curviness only changes the shader bow on flat maps, but on the
          // globe it widens the route bound used for viewport culling.
          (oldProps.flowLineCurviness !== props.flowLineCurviness &&
            this._isGlobe() &&
            this._getResolvedFlowLinesRenderingMode() === 'curved')))
    ) {
      const {dataProvider} = this.state || {};
      if (dataProvider) {
        dataProvider.setFlowmapState(
          this._getFlowmapState(nextLockedScaleDomains),
        );
        dataProvider.updateLayersData((layersData: LayersData | undefined) => {
          props.onScaleChange?.(layersData?.scaleState);
          const capturedScaleDomains =
            this._shouldCaptureScaleDomainsFromLayersData() &&
            layersData?.scaleDomains
              ? layersData.scaleDomains
              : undefined;
          this.setState({
            layersData,
            highlightedObject: undefined,
            ...(capturedScaleDomains
              ? {lockedScaleDomains: capturedScaleDomains}
              : {}),
          });
        }, changeFlags);
      }
    }
  }

  private _getSettingsState(lockedScaleDomains?: ScaleLockDomains) {
    const props = this.typedProps;
    const defaults = FlowmapLayer.defaultProps;
    const {
      locationsEnabled,
      locationTotalsEnabled,
      locationLabelsEnabled,
      adaptiveScalesEnabled,
      flowLinesRenderingMode,
      clusteringEnabled,
      clusteringLevel,
      blendingMode,
      fadeEnabled,
      fadeOpacityEnabled,
      clusteringAuto,
      darkMode,
      fadeAmount,
      colorScheme,
      highlightColor,
      maxTopFlowsDisplayNum,
      flowEndpointsInViewportMode,
      flowLineThicknessScale,
      scaleLock,
    } = props;
    return {
      locationsEnabled: locationsEnabled ?? defaults.locationsEnabled,
      locationTotalsEnabled:
        locationTotalsEnabled ?? defaults.locationTotalsEnabled,
      locationLabelsEnabled:
        locationLabelsEnabled ?? defaults.locationLabelsEnabled,
      adaptiveScalesEnabled:
        adaptiveScalesEnabled ?? defaults.adaptiveScalesEnabled,
      flowLinesRenderingMode: this._getResolvedFlowLinesRenderingMode(),
      clusteringEnabled: clusteringEnabled ?? defaults.clusteringEnabled,
      clusteringLevel,
      blendingMode: blendingMode ?? defaults.blendingMode,
      fadeEnabled: fadeEnabled ?? defaults.fadeEnabled,
      fadeOpacityEnabled: fadeOpacityEnabled ?? defaults.fadeOpacityEnabled,
      clusteringAuto: clusteringAuto ?? defaults.clusteringAuto,
      darkMode: darkMode ?? defaults.darkMode,
      fadeAmount: fadeAmount ?? defaults.fadeAmount,
      colorScheme,
      highlightColor: highlightColor ?? defaults.highlightColor,
      maxTopFlowsDisplayNum:
        maxTopFlowsDisplayNum ?? defaults.maxTopFlowsDisplayNum,
      flowEndpointsInViewportMode: (flowEndpointsInViewportMode ??
        defaults.flowEndpointsInViewportMode) as FlowEndpointsInViewportMode,
      flowLineThicknessScale:
        flowLineThicknessScale ?? defaults.flowLineThicknessScale,
      wrapLongitude: Boolean(props.wrapLongitude),
      scaleLock: scaleLock?.enabled
        ? {
            enabled: true,
            domains: scaleLock.domains ?? lockedScaleDomains,
          }
        : scaleLock,
    };
  }

  private _getViewports(): Viewport[] {
    return this.context.deck?.getViewports() ?? [this.context.viewport];
  }

  private _getViewport(): Viewport {
    const viewports = this._getViewports();
    const viewId = this.typedProps.viewId;
    if (viewId !== undefined) {
      const viewport = viewports.find((view) => view.id === viewId);
      if (viewport) return viewport;
      log.warn(
        `FlowmapLayer: view "${viewId}" was not found; layer is hidden`,
      )();
    } else if (hasNonMercatorViewport(viewports)) {
      // Mixed projections cannot share one set of clustered/rendered data.
      return viewports[0];
    }
    // Preserve the original flat-only viewport state, and tolerate a view list
    // that is temporarily empty during setup. Missing explicit bindings are
    // still excluded from every draw and picking pass by filterSubLayer.
    return this.context.viewport;
  }

  filterSubLayer({viewport}: {viewport: Viewport}): boolean {
    const viewId = this.typedProps.viewId;
    if (viewId !== undefined) return viewport.id === viewId;
    const viewports = this._getViewports();
    return (
      !hasNonMercatorViewport(viewports) || viewport.id === viewports[0].id
    );
  }

  private _isGlobe(): boolean {
    return isGlobeViewport(this._getViewport());
  }

  protected getSubLayerProps(props: Record<string, any> = {}): any {
    const sublayerProps = super.getSubLayerProps(props);
    const globe = this._isGlobe();
    return {
      ...sublayerProps,
      extensions: globe
        ? [...(sublayerProps.extensions ?? []), globeOcclusion]
        : sublayerProps.extensions,
      parameters: {
        // Flow geometry is two-sided, including when GlobeView falls back to
        // Mercator at high zoom but retains its default back-face culling.
        cullMode: 'none',
        // Globe occlusion is handled in the shader, without a depth buffer.
        ...(globe ? NO_DEPTH_TEST : {}),
        ...(this.typedProps.parameters as Record<string, unknown>),
        ...sublayerProps.parameters,
      },
    };
  }

  private _getResolvedFlowLinesRenderingMode(): FlowLinesRenderingMode {
    const {animationEnabled, flowLinesRenderingMode} = this.typedProps;
    if (flowLinesRenderingMode !== undefined) {
      if (
        animationEnabled !== undefined &&
        !this._didWarnAboutAnimationEnabledConflict
      ) {
        this._didWarnAboutAnimationEnabledConflict = true;
        console.warn(
          'FlowmapLayer: `animationEnabled` is deprecated and ignored when `flowLinesRenderingMode` is provided.',
        );
      }
      return flowLinesRenderingMode;
    }
    if (animationEnabled !== undefined) {
      if (!this._didWarnAboutAnimationEnabledDeprecation) {
        this._didWarnAboutAnimationEnabledDeprecation = true;
        console.warn(
          'FlowmapLayer: `animationEnabled` is deprecated; use `flowLinesRenderingMode` instead.',
        );
      }
      return animationEnabled ? 'animated-straight' : 'straight';
    }
    return DEFAULT_FLOW_LINES_RENDERING_MODE;
  }

  private _getFlowmapState(lockedScaleDomains?: ScaleLockDomains) {
    const props = this.typedProps;
    const viewport = this._getViewport();
    const viewportProps = pickViewportProps(viewport);
    if (viewportProps.globe) {
      viewportProps.globe.maxFlowDisplacement =
        getGlobeFlowMaxDisplacementPixels(
          props.flowLineThicknessScale ??
            FlowmapLayer.defaultProps.flowLineThicknessScale,
          this._getResolvedFlowLinesRenderingMode() === 'curved'
            ? (props.flowLineCurviness ??
                FlowmapLayer.defaultProps.flowLineCurviness)
            : 0,
        ) / viewport.scale;
    }
    return {
      viewport: viewportProps,
      filter: props.filter,
      settings: this._getSettingsState(lockedScaleDomains),
    };
  }

  private _getNextLockedScaleDomains(
    oldProps: FlowmapLayerProps<L, F>,
    props: FlowmapLayerProps<L, F>,
  ): ScaleLockDomains | undefined {
    const scaleLock = props.scaleLock;
    if (!scaleLock?.enabled) {
      return undefined;
    }
    if (scaleLock.domains) {
      return scaleLock.domains;
    }
    if (!oldProps.scaleLock?.enabled) {
      return this.state?.layersData?.scaleDomains;
    }
    return this.state?.lockedScaleDomains;
  }

  private _shouldCaptureScaleDomainsFromLayersData(): boolean {
    const scaleLock = this.typedProps.scaleLock;
    return Boolean(
      scaleLock?.enabled &&
      !scaleLock.domains &&
      !this.state?.lockedScaleDomains,
    );
  }

  private async _getFlowmapLayerPickingInfo(
    info: Record<string, any>,
  ): Promise<FlowmapLayerPickingInfo<L, F> | undefined> {
    const {index, sourceLayer} = info;
    const {dataProvider, accessors} = this.state || {};
    if (!dataProvider || !accessors) {
      return undefined;
    }
    const commonInfo = {
      ...info,
      picked: info.picked,
      layer: info.layer,
      index: info.index,
      x: info.x,
      y: info.y,
      coordinate: info.coordinate,
      event: info.event,
    };
    if (
      sourceLayer instanceof FlowLinesLayer ||
      sourceLayer instanceof AnimatedFlowLinesLayer ||
      sourceLayer instanceof CurvedFlowLinesLayer
    ) {
      const flow =
        index === -1 ? undefined : await dataProvider.getFlowByIndex(index);
      if (flow) {
        const origin = await dataProvider.getLocationById(
          accessors.getFlowOriginId(flow),
        );
        const dest = await dataProvider.getLocationById(
          accessors.getFlowDestId(flow),
        );
        if (origin && dest) {
          return {
            ...commonInfo,
            object: {
              type: PickingType.FLOW,
              flow,
              origin: origin,
              dest: dest,
              count: accessors.getFlowMagnitude(flow),
            },
          };
        }
      }
    } else if (sourceLayer instanceof FlowCirclesLayer) {
      const location =
        index === -1 ? undefined : await dataProvider.getLocationByIndex(index);

      if (location) {
        const id = accessors.getLocationId(location);
        const name = accessors.getLocationName(location);
        const totals = await dataProvider.getTotalsForLocation(id);
        const {circleAttributes} = this.state?.layersData || {};
        if (totals && circleAttributes) {
          const circleRadius = getOuterCircleRadiusByIndex(
            circleAttributes,
            info.index,
          );
          return {
            ...commonInfo,
            object: {
              type: PickingType.LOCATION,
              location,
              id,
              name,
              totals,
              circleRadius: circleRadius,
            },
          };
        }
      }
    }

    return undefined;
  }

  private _getHighlightedObject(
    info: Record<string, any>,
  ): HighlightedObject | undefined {
    const {index, sourceLayer} = info;
    if (index < 0) return undefined;
    if (
      sourceLayer instanceof FlowLinesLayer ||
      sourceLayer instanceof AnimatedFlowLinesLayer ||
      sourceLayer instanceof CurvedFlowLinesLayer
    ) {
      const {lineAttributes} = this.state?.layersData || {};
      if (lineAttributes) {
        let attrs = getFlowLineAttributesByIndex(lineAttributes, index);
        if (this.typedProps.fadeOpacityEnabled) {
          attrs = {
            ...attrs,
            attributes: {
              ...attrs.attributes,
              getColor: {
                ...attrs.attributes.getColor,
                value: new Uint8Array([
                  ...attrs.attributes.getColor.value.slice(0, 3),
                  255, // the highlight color should be always opaque
                ]),
              },
            },
          };
        }
        return {
          type: HighlightType.FLOW,
          lineAttributes: attrs,
        };
      }
    } else if (sourceLayer instanceof FlowCirclesLayer) {
      const {circleAttributes} = this.state?.layersData || {};
      if (circleAttributes) {
        return {
          type: HighlightType.LOCATION,
          coords: getLocationCoordsByIndex(circleAttributes, index),
          radius: getOuterCircleRadiusByIndex(circleAttributes, index),
        };
      }
    }
    return undefined;
  }

  renderLayers(): Array<any> {
    const props = this.typedProps;
    const flowLinesRenderingMode = this._getResolvedFlowLinesRenderingMode();
    const globe = this._isGlobe();
    // Globe routes need enough segments to follow the sphere.
    const numSegments = globe ? 96 : 24;
    const locationsEnabled =
      props.locationsEnabled ?? FlowmapLayer.defaultProps.locationsEnabled;
    const highlightColor =
      props.highlightColor ?? FlowmapLayer.defaultProps.highlightColor;
    const flowLineThicknessScale =
      props.flowLineThicknessScale ??
      FlowmapLayer.defaultProps.flowLineThicknessScale;
    const flowLineCurviness =
      props.flowLineCurviness ?? FlowmapLayer.defaultProps.flowLineCurviness;
    const layers = [];
    if (this.state?.layersData) {
      const {layersData, highlightedObject} = this.state;
      const {circleAttributes, lineAttributes, locationLabels} =
        layersData || {};
      if (circleAttributes && lineAttributes) {
        const flowmapColors = getFlowmapColors(this._getSettingsState());
        const outlineColor = colorAsRgba(
          flowmapColors.outlineColor || (props.darkMode ? '#000' : '#fff'),
        );
        const parameters = {
          ...NO_DEPTH_TEST,
          ...(props.parameters as Record<string, unknown> | undefined),
        };
        const commonLineLayerProps = {
          data: lineAttributes,
          blendingMode: props.blendingMode,
          darkMode: props.darkMode,
          parameters,
        };
        switch (flowLinesRenderingMode) {
          case 'animated-straight':
            layers.push(
              // @ts-ignore
              new AnimatedFlowLinesLayer({
                ...this.getSubLayerProps({
                  ...commonLineLayerProps,
                  id: 'animated-flow-lines',
                  drawOutline: false,
                  thicknessUnit: 12 * flowLineThicknessScale,
                  numSegments: globe ? numSegments : 1,
                }),
              }),
            );
            break;
          case 'curved':
            layers.push(
              new CurvedFlowLinesLayer({
                ...this.getSubLayerProps({
                  ...commonLineLayerProps,
                  id: 'curved-flow-lines',
                  drawOutline: true,
                  outlineColor: outlineColor,
                  thicknessUnit: 12 * flowLineThicknessScale,
                  curviness: flowLineCurviness,
                  numSegments,
                }),
              }),
            );
            break;
          case 'straight':
          default:
            if (globe) {
              // A great circle is the straight route on a globe. Draw it with
              // the segmented curved arrows, without a bow.
              layers.push(
                new CurvedFlowLinesLayer({
                  ...this.getSubLayerProps({
                    ...commonLineLayerProps,
                    id: 'globe-flow-lines',
                    drawOutline: true,
                    outlineColor: outlineColor,
                    thicknessUnit: 12 * flowLineThicknessScale,
                    curviness: 0,
                    numSegments,
                  }),
                }),
              );
              break;
            }
            layers.push(
              new FlowLinesLayer({
                ...this.getSubLayerProps({
                  ...commonLineLayerProps,
                  id: 'flow-lines',
                  drawOutline: true,
                  outlineColor: outlineColor,
                  thicknessUnit: 12 * flowLineThicknessScale,
                }),
              }),
            );
            break;
        }
        if (locationsEnabled) {
          layers.push(
            new FlowCirclesLayer(
              this.getSubLayerProps({
                id: 'circles',
                data: circleAttributes,
                parameters,
                emptyColor: props.darkMode
                  ? [0, 0, 0, 255]
                  : [255, 255, 255, 255],
                outlineEmptyMix: 0.4,
              }),
            ),
          );
        }
        if (highlightedObject) {
          switch (highlightedObject.type) {
            case HighlightType.LOCATION:
              if (locationsEnabled) {
                layers.push(
                  new ScatterplotLayer({
                    ...this.getSubLayerProps({
                      id: 'location-highlight',
                      data: [highlightedObject],
                      pickable: false,
                      antialiasing: true,
                      stroked: true,
                      filled: false,
                      lineWidthUnits: 'pixels',
                      getLineWidth: 2,
                      radiusUnits: 'pixels',
                      getRadius: (d: HighlightedLocationObject) => d.radius,
                      getLineColor: colorAsRgba(highlightColor),
                      getPosition: (d: HighlightedLocationObject) => d.coords,
                    }),
                  }),
                );
              }
              break;
            case HighlightType.FLOW:
              if (flowLinesRenderingMode === 'curved' || globe) {
                layers.push(
                  new CurvedFlowLinesLayer({
                    ...this.getSubLayerProps({
                      // Distinct from the FlowLinesLayer highlight id: deck.gl
                      // matches sublayers by id, even across layer classes.
                      id: 'curved-flow-highlight',
                      data: highlightedObject.lineAttributes,
                      drawOutline: true,
                      pickable: false,
                      outlineColor: colorAsRgba(highlightColor),
                      outlineThickness: 1.5,
                      thicknessUnit: 12 * flowLineThicknessScale,
                      // Without a globe path in FlowLinesLayer, other globe
                      // modes highlight the great circle without a bow.
                      curviness:
                        flowLinesRenderingMode === 'curved'
                          ? flowLineCurviness
                          : 0,
                      numSegments,
                      parameters,
                    }),
                  }),
                );
              } else {
                layers.push(
                  new FlowLinesLayer({
                    ...this.getSubLayerProps({
                      id: 'flow-highlight',
                      data: highlightedObject.lineAttributes,
                      drawOutline: true,
                      pickable: false,
                      outlineColor: colorAsRgba(highlightColor),
                      outlineThickness: 1.5,
                      thicknessUnit: 12 * flowLineThicknessScale,
                      parameters,
                    }),
                  }),
                );
              }
              break;
          }
        }
      }
      if (locationsEnabled && locationLabels) {
        const labelProps = getLocationLabelProps(
          locationLabels,
          circleAttributes,
          props.locationLabelProps,
        );
        layers.push(
          new LocationLabelsLayer(
            this.getSubLayerProps({
              ...labelProps,
              id: 'location-labels',
              data: locationLabels,
              extensions: [
                ...this.props.extensions,
                ...(labelProps.extensions ?? []),
              ],
              collisionGroup:
                labelProps.collisionGroup ?? `${this.id}-location-labels`,
            }),
          ),
        );
      }
    }

    return layers;
  }
}

/** Globe and custom projections cannot share data with other views. */
function hasNonMercatorViewport(viewports: Viewport[]): boolean {
  return viewports.some((view) => getViewportProjection(view) !== 'mercator');
}

/** Screen padding (in pixels) included in custom-projection viewport bounds. */
const CUSTOM_BOUNDS_PADDING = 64;
/** Grid samples per screen axis when inverting a custom projection. */
const CUSTOM_BOUNDS_SAMPLES = 17;

/**
 * Conservative WGS84 bounds of a custom-projection viewport. The inverse is
 * sampled over a padded screen grid: a projection's bounds are not a validity
 * domain, so an invalid sample or a visible pole widens the result.
 */
function getCustomProjectionViewportBounds(
  viewport: Viewport,
  padding = CUSTOM_BOUNDS_PADDING,
): [number, number, number, number] {
  const {width, height} = viewport;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let invalid = false;
  let crossesAntimeridian = false;
  const n = CUSTOM_BOUNDS_SAMPLES - 1;
  const previousColumn: number[] = [];
  for (let i = 0; i <= n; i++) {
    let above: number | undefined;
    for (let j = 0; j <= n; j++) {
      const x = -padding + ((width + 2 * padding) * i) / n;
      const y = -padding + ((height + 2 * padding) * j) / n;
      const [lng, lat] = viewport.unproject([x, y]);
      if (
        !Number.isFinite(lng) ||
        !Number.isFinite(lat) ||
        Math.abs(lat) > 90
      ) {
        invalid = true;
        continue;
      }
      // Longitudes only jump between neighboring samples at the antimeridian.
      crossesAntimeridian ||=
        Math.abs(lng - (above ?? lng)) > 180 ||
        Math.abs(lng - (previousColumn[j] ?? lng)) > 180;
      above = previousColumn[j] = lng;
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  if (invalid || !(west <= east && south <= north)) {
    // The domain edge is visible (or nothing could be inverted).
    return [-180, -90, 180, 90];
  }
  const isOnScreen = ([x, y]: number[]) =>
    x >= -padding &&
    x <= width + padding &&
    y >= -padding &&
    y <= height + padding;
  for (const pole of [90, -90]) {
    const pixel = viewport.project([0, pole]);
    if (pixel.every(Number.isFinite) && isOnScreen(pixel)) {
      // Every meridian converges at a visible pole.
      west = -180;
      east = 180;
      if (pole > 0) north = 90;
      else south = -90;
    }
  }
  if (crossesAntimeridian) {
    west = -180;
    east = 180;
  }
  return [west, south, east, north];
}

function pickViewportProps(viewport: Viewport): ViewportProps {
  if (isCustomProjectionViewport(viewport)) {
    const {width, height, zoom, pitch, bearing} = viewport;
    const [longitude, latitude] = viewport.unproject([width / 2, height / 2]);
    const crs = viewport.crs?.signature;
    return {
      custom: {
        crs: typeof crs === 'string' ? crs : undefined,
        bounds: getCustomProjectionViewportBounds(viewport),
      },
      width,
      height,
      // Fall back if the inverse is invalid at the screen center.
      longitude: Number.isFinite(longitude) ? longitude : 0,
      latitude: Number.isFinite(latitude) ? latitude : 0,
      // Common space is meters * 512 / circumference, so zoom matches the
      // Mercator cluster levels' equatorial scale.
      zoom,
      pitch,
      bearing,
    };
  }
  const {width, height, longitude, latitude, zoom, pitch, bearing} =
    viewport as Viewport & Record<string, any>;
  return {
    ...(isGlobeViewport(viewport)
      ? {
          globe: {
            // A sphere of radius 1/(2π) matches Mercator's equatorial units.
            // Use the actual viewport scale to account for latitude zoom adjustment.
            clusterZoom: Math.log2(viewport.scale * Math.PI),
            cameraPosition: Array.from(viewport.cameraPosition),
            viewProjectionMatrix: Array.from(
              viewport.viewProjectionMatrix,
            ) as number[],
          },
        }
      : // Repeated worlds show locations beyond ±180° (null if not repeating).
        {repeat: Boolean((viewport as any).subViewports)}),
    width,
    height,
    longitude,
    latitude,
    zoom,
    pitch,
    bearing,
  };
}

function areScaleLocksEqual(
  a: ScaleLock | undefined,
  b: ScaleLock | undefined,
): boolean {
  const aEnabled = a?.enabled ?? false;
  const bEnabled = b?.enabled ?? false;
  if (aEnabled !== bEnabled) return false;
  if (!aEnabled) return true;
  return areScaleDomainsEqual(a?.domains, b?.domains);
}

function areScaleDomainsEqual(
  a: ScaleLockDomains | undefined,
  b: ScaleLockDomains | undefined,
): boolean {
  return (
    areScaleDomainEqual(a?.flowMagnitude, b?.flowMagnitude) &&
    areScaleDomainEqual(a?.locationTotals, b?.locationTotals)
  );
}

function areScaleDomainEqual(
  a: [number, number] | undefined,
  b: [number, number] | undefined,
): boolean {
  return a === b || Boolean(a && b && a[0] === b[0] && a[1] === b[1]);
}
