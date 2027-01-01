import {LayerExtension} from '@deck.gl/core';
import type {ShaderPlugin} from '@luma.gl/shaders';

/** Discards fragments on the far side of the globe; luma.gl declares the varying. */
const globeOcclusionPlugin: ShaderPlugin = {
  name: 'flowmap-globe-occlusion',
  interStageVariables: {flowmapGlobeVisibility: {type: 'f32'}},
  injections: {
    'glsl:vs:DECKGL_FILTER_GL_POSITION': `
      flowmapGlobeVisibility = 1.0;
      if (project.projectionMode == PROJECTION_MODE_GLOBE) {
        vec3 position = geometry.position.xyz;
        flowmapGlobeVisibility = dot(normalize(position), project.cameraPosition - position);
      }
    `,
    'glsl:fs:DECKGL_FILTER_COLOR': `
      if (flowmapGlobeVisibility < 0.0) discard;
    `,
  },
};

/** Clip the hidden hemisphere in both the color and picking passes. */
export default class GlobeOcclusionExtension extends LayerExtension {
  static extensionName = 'FlowmapGlobeOcclusion';

  getShaders() {
    return {plugins: [globeOcclusionPlugin]};
  }
}
