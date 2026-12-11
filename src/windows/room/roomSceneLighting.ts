import * as THREE from "three";
import { MOOD_TABLE } from "../../shared/state/store";
import type { RoomSettings } from "../../shared/room/roomSettings";
import { ExtraLightRig, LightHelperSet, fitDirectionalShadow } from "./extraLights";
import { CHAR_LAYER } from "./useRoomCamera";

export function createRoomSceneLighting(scene: THREE.Scene, lights: RoomSettings["lights"], mood: string) {
  const sceneAmbient = new THREE.AmbientLight(lights.ambient.color, lights.ambient.intensity);
  sceneAmbient.visible = lights.ambient.on;
  scene.add(sceneAmbient);

  const keyLight = new THREE.DirectionalLight(lights.key.color, lights.key.intensity);
  keyLight.visible = lights.key.on;
  if (lights.key.pos) keyLight.position.set(...lights.key.pos);
  scene.add(keyLight);

  const charFill = new THREE.DirectionalLight(lights.charFill.color, lights.charFill.intensity);
  charFill.visible = lights.charFill.on;
  if (lights.charFill.pos) charFill.position.set(...lights.charFill.pos);
  charFill.layers.set(CHAR_LAYER);
  scene.add(charFill);

  const targetLightColor = new THREE.Color().copy(keyLight.color);
  let targetLightIntensity = keyLight.intensity;
  const initEntry = MOOD_TABLE[mood];
  if (initEntry) {
    const hue = (initEntry.auraHue as number) / 360;
    const intensity = 0.3 + (initEntry.auraIntensity as number) * 0.7;
    targetLightColor.setHSL(hue, 0.35, 0.72);
    targetLightIntensity = Math.max(0.3, Math.min(1.2, intensity));
  }

  const proxyGeo = new THREE.SphereGeometry(0.06, 8, 8);
  const proxyKeyMat = new THREE.MeshBasicMaterial({
    color: 0xffee44,
    transparent: true,
    opacity: 0.75,
    depthTest: false,
  });
  const proxyFillMat = new THREE.MeshBasicMaterial({
    color: 0x44aaff,
    transparent: true,
    opacity: 0.75,
    depthTest: false,
  });
  const proxyKey = new THREE.Mesh(proxyGeo, proxyKeyMat);
  const proxyFill = new THREE.Mesh(proxyGeo, proxyFillMat);
  proxyKey.renderOrder = 999;
  proxyFill.renderOrder = 999;
  proxyKey.visible = false;
  proxyFill.visible = false;
  scene.add(proxyKey);
  scene.add(proxyFill);

  const helpers = new LightHelperSet(scene);
  helpers.track("key", keyLight, 0xffee44);
  helpers.track("charFill", charFill, 0x44aaff);
  const extraRig = new ExtraLightRig(scene, helpers, CHAR_LAYER);
  extraRig.sync(lights.extra, { shadows: lights.shadows, writePos: true });

  return {
    sceneAmbient,
    keyLight,
    charFill,
    targetLightColor,
    targetLightIntensity,
    proxyGeo,
    proxyKeyMat,
    proxyFillMat,
    proxyKey,
    proxyFill,
    helpers,
    extraRig,
  };
}

export function createShadowApplicator(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  keyLight: THREE.DirectionalLight,
  extraRig: ExtraLightRig,
  groups: THREE.Group[],
  isEnabled: () => boolean,
): () => void {
  return () => {
    const on = isEnabled();
    const wasOn = renderer.shadowMap.enabled;
    if (!on && !wasOn) return;
    renderer.shadowMap.enabled = on;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    keyLight.castShadow = on;
    const mark = (group: THREE.Object3D, cast: boolean) =>
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = on && cast;
          obj.receiveShadow = on;
        }
      });
    mark(groups[0], false);
    mark(groups[1], true);
    mark(groups[2], true);
    if (on) {
      const bounds = new THREE.Box3();
      for (const group of groups) {
        const box = new THREE.Box3().setFromObject(group);
        if (!box.isEmpty()) bounds.union(box);
      }
      fitDirectionalShadow(keyLight, bounds);
      extraRig.lights.forEach((light) => {
        if ((light as THREE.DirectionalLight).isDirectionalLight)
          fitDirectionalShadow(light as THREE.DirectionalLight, bounds);
      });
    }
    if (on !== wasOn) {
      // Existing programs were compiled without shadow code; force a rebuild once.
      scene.traverse((obj) => {
        const mats = (obj as THREE.Mesh).material;
        if (mats)
          (Array.isArray(mats) ? mats : [mats]).forEach((material) => {
            material.needsUpdate = true;
          });
      });
    }
  };
}
