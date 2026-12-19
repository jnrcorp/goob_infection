import * as THREE from 'three';

// Shared clock for every wobbling goob surface.
export const goobTime = { value: 0 };

// Green goob that wobbles slowly in place. It's glossy (a sharp highlight
// from each light), the rim glows where you see it edge-on (a cheap stand-in
// for light scattering inside it), darker veins drift through it, and the
// surface normals churn slowly so the shading crawls. The wobble phase comes
// from each instance's position, so neighboring blobs don't pulse in sync.
export function createGoobMaterial({ color = 0x2cb814, emissive = 0x0c4205, amplitude = 0.07, shine = 1 } = {}) {
  const material = new THREE.MeshPhongMaterial({
    color, emissive, emissiveIntensity: 1,
    specular: new THREE.Color(0xc8ffb0).multiplyScalar(0.55 * shine), shininess: 70,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = goobTime;
    shader.vertexShader = 'uniform float uTime;\nvarying vec3 vGoob;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 goobOrigin = instanceMatrix[3].xyz;
      #else
        vec3 goobOrigin = vec3(0.0);
      #endif
      float goobPhase = goobOrigin.x * 3.1 + goobOrigin.z * 2.3 + goobOrigin.y * 1.7;
      // A slow swell plus a quicker ripple running over the surface.
      float goobWave = sin(uTime * 2.2 + goobPhase + position.y * 7.0 + position.x * 5.0)
        + 0.45 * sin(uTime * 5.3 - goobPhase * 1.3 + position.z * 11.0 + position.x * 9.0)
        + 0.3 * sin(uTime * 0.9 + goobPhase);
      transformed += normal * goobWave * ${(amplitude * 0.75).toFixed(4)};
      vGoob = position * 9.0 + goobOrigin;`,
    );
    shader.fragmentShader = 'uniform float uTime;\nvarying vec3 vGoob;\n' + shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Darker veins and lighter pockets drifting through it.
        float goobVein = sin(vGoob.x * 0.9 + sin(vGoob.z * 1.3 + uTime * 0.7) * 1.6 + uTime * 0.4)
          * sin(vGoob.z * 0.8 + sin(vGoob.y * 1.1 - uTime * 0.5) * 1.4);
        diffuseColor.rgb *= 0.82 + 0.3 * goobVein;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 churn = vec3(
          sin(vGoob.x * 2.3 + uTime * 1.9) + sin(vGoob.z * 3.1 - uTime * 1.3),
          sin(vGoob.y * 2.7 + uTime * 1.6),
          sin(vGoob.z * 2.1 + uTime * 2.2) + sin(vGoob.x * 3.3 + uTime * 1.1));
        normal = normalize(normal + churn * 0.1);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float goobFacing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float goobRim = pow(1.0 - goobFacing, 2.5);
        totalEmissiveRadiance += vec3(0.2, 0.85, 0.1) * goobRim * 0.55;
        // A soft glow from inside where it's thickest (facing you).
        totalEmissiveRadiance += vec3(0.05, 0.22, 0.02) * pow(goobFacing, 3.0) * (0.7 + 0.3 * sin(uTime * 1.7 + vGoob.y));`,
      );
  };
  material.customProgramCacheKey = () => `goob2-${amplitude}-${shine}`;
  return material;
}
