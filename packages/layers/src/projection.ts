/*
 * Copyright (c) Flowmap.gl contributors
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  GlobeViewport,
  // Experimental (underscore) deck.gl v10 export; re-check on deck.gl upgrades.
  _CustomProjectionViewport as CustomProjectionViewport,
  type Viewport,
} from '@deck.gl/core';

export type ViewportProjection = 'mercator' | 'globe' | 'custom';

export function isGlobeViewport(viewport: Viewport | undefined): boolean {
  return viewport instanceof GlobeViewport;
}

/** Planar `CustomProjectionView` viewport: positions are converted on the CPU. */
export function isCustomProjectionViewport(
  viewport: Viewport | undefined,
): viewport is CustomProjectionViewport {
  return viewport instanceof CustomProjectionViewport;
}

export function getViewportProjection(
  viewport: Viewport | undefined,
): ViewportProjection {
  if (isGlobeViewport(viewport)) return 'globe';
  if (isCustomProjectionViewport(viewport)) return 'custom';
  return 'mercator';
}
