// The room owns its imported GLTF material instances; never touch avatar, Pet, overlays or camera.
// Quantize light incidence in each punctual light's existing BRDF evaluation. Distance, light
// color, shadow attenuation, ambient, alpha/texture detail, emission and the grade pass survive.
import * as THREE from 'three';

const litChunk = THREE.ShaderChunk.lights_fragment_begin.replace(
  /RE_Direct\( directLight,/g,
  /* glsl */ `if (pkBackdropCel) {
    float nl = max(dot(geometryNormal, directLight.direction), 0.0);
    float aa = clamp(fwidth(nl), 0.002, 0.035);
    float band = 0.30 * smoothstep(0.14-aa, 0.14+aa, nl)
               + 0.36 * smoothstep(0.43-aa, 0.43+aa, nl)
               + 0.34 * smoothstep(0.75-aa, 0.75+aa, nl);
    directLight.color *= band / max(nl, 0.001);
  }
  RE_Direct( directLight,`,
);

export function attachBackdropLighting(room: THREE.Group) {
  const enabled = { value: true };
  const seen = new WeakSet<THREE.Material>();
  function install(root: THREE.Object3D) {
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        // Preserve authored unlit signage, transmissive glass, custom shaders and sidecar toon.
        const lit = m as THREE.MeshPhysicalMaterial & THREE.MeshPhongMaterial & THREE.MeshLambertMaterial;
        if (!(lit.isMeshStandardMaterial || lit.isMeshLambertMaterial || lit.isMeshPhongMaterial) ||
            lit.transmission > 0 || seen.has(m)) continue;
        seen.add(m);
        const compile = m.onBeforeCompile, originalKey = m.customProgramCacheKey();
        m.onBeforeCompile = (shader, renderer) => {
          compile.call(m, shader, renderer);
          shader.uniforms.pkBackdropCel = enabled;
          shader.fragmentShader = 'uniform bool pkBackdropCel;\n' +
            shader.fragmentShader.replace('#include <lights_fragment_begin>', litChunk);
        };
        m.customProgramCacheKey = () => originalKey + ':pk-room-bands-v1';
        m.needsUpdate = true;
      }
    });
  }
  // All initial loads, editor scene swaps, and fallback geometry attach to this same group.
  // No material/texture copies or per-frame scene traversal.
  const added = (event: { child: THREE.Object3D }) => install(event.child);
  room.addEventListener('childadded', added);
  install(room);
  return { enabled, detach: () => room.removeEventListener('childadded', added) };
}
