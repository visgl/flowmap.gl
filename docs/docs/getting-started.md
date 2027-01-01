---
sidebar_position: 2
---

# Getting Started

This guide will help you get up and running with flowmap.gl quickly.

## Installation

Install flowmap.gl packages along with the required peer dependencies:

```bash
# Using npm
npm install @flowmap.gl/layers@next @flowmap.gl/data@next deck.gl

# Using pnpm
pnpm add @flowmap.gl/layers@next @flowmap.gl/data@next deck.gl
```

### Peer Dependencies

flowmap.gl requires the following peer dependencies:

| Package | Version | Purpose |
|---------|---------|---------|
| `deck.gl` | ^10.0.0 | WebGL-powered visualization framework |
| `@luma.gl/core`, `@luma.gl/engine`, `@luma.gl/shaders` | ^10.0.7 | GPU rendering used by flowmap layers |
| `react` | ^19.2.0 | Required for React integration |
| `react-dom` | ^19.2.0 | Required for React integration |
| `mapbox-gl` or `maplibre-gl` | ^2.0.0 | Background map (optional) |

## Quick Start

:::note WebGL2 is required
deck.gl v10 prefers WebGPU for a standalone `Deck` or `DeckGL`, but flowmap.gl layers
only support WebGL2. Pass `deviceProps: {type: 'webgl'}`, as in the example below. The
Mapbox and MapLibre overlays always use WebGL2 and don't need it.
:::

Here's a minimal example to render a flow map:

```tsx
import {FlowmapLayer} from '@flowmap.gl/layers';
import {DeckGL} from '@deck.gl/react';

// Define your location and flow data
const locations = [
  {id: 'NYC', name: 'New York', lat: 40.7128, lon: -74.0060},
  {id: 'LA', name: 'Los Angeles', lat: 34.0522, lon: -118.2437},
  {id: 'CHI', name: 'Chicago', lat: 41.8781, lon: -87.6298},
];

const flows = [
  {origin: 'NYC', dest: 'LA', count: 1200},
  {origin: 'NYC', dest: 'CHI', count: 850},
  {origin: 'LA', dest: 'CHI', count: 500},
];

function App() {
  const layers = [
    new FlowmapLayer({
      id: 'flowmap-layer',
      data: {locations, flows},
      getLocationId: (loc) => loc.id,
      getLocationLat: (loc) => loc.lat,
      getLocationLon: (loc) => loc.lon,
      getFlowOriginId: (flow) => flow.origin,
      getFlowDestId: (flow) => flow.dest,
      getFlowMagnitude: (flow) => flow.count,
    }),
  ];

  return (
    <DeckGL
      deviceProps={{type: 'webgl'}}
      initialViewState={{
        longitude: -95,
        latitude: 39,
        zoom: 4,
      }}
      controller={true}
      layers={layers}
    />
  );
}
```

## Understanding the Data

flowmap.gl requires two pieces of data:

1. **Locations**: Geographic points with unique IDs and coordinates
2. **Flows**: Movement records between locations with magnitude

See the [Data Format](./data-format.md) guide for detailed information about structuring your data.

## Next Steps

- [Data Format](./data-format.md) - Learn how to structure your data
- [FlowmapLayer API](./api/flowmap-layer.md) - Complete props reference
- [React Integration](./guides/react-integration.md) - Full React example with tooltips
- [Color Schemes](./api/color-schemes.md) - Customize your flow map appearance
