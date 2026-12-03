// Camera framing / view helpers (extracted from useRoomScene.ts, Phase 3).
// Plain helpers (not a hook): the name follows the ticket.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomSettings } from '../../shared/room/roomSettings';
import type { SceneRefs } from './roomSceneSetup';

export type Framing = 'face' | 'upperBody' | 'full';

export const FRAME_H: Record<Framing, number>  = { face: 0.42, upperBody: 0.95, full: 1.75 };

export const FRAME_CY: Record<Framing, number> = { face: 1.45, upperBody: 1.15, full: 0.85 };

export const TARGET_H = 1.6;

export const DEFAULT_FOV = 45;

export const CHAR_LAYER = 1;

export function applyFraming(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  framing: Framing,
  fovDeg: number,
): number {
  const frameH = FRAME_H[framing] ?? 0.95;
  const cy = FRAME_CY[framing] ?? 1.15;
  const dist = (frameH / 2) / Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) + 0.15;
  camera.fov = fovDeg;
  camera.updateProjectionMatrix();
  camera.position.set(0, cy, dist);
  camera.lookAt(0, cy, 0);
  controls.target.set(0, cy, 0);
  controls.update();
  return cy;
}

export function applyCustomView(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  cv: { pos: [number, number, number]; target: [number, number, number] },
): void {
  camera.position.set(...cv.pos);
  controls.target.set(...cv.target);
  camera.lookAt(...cv.target);
  controls.update();
}

export function applyView(refs: SceneRefs, settings: RoomSettings): void {
  const fov = settings.fovDeg ?? DEFAULT_FOV;
  if (settings.customView) {
    refs.camera.fov = fov;
    refs.camera.updateProjectionMatrix();
    applyCustomView(refs.camera, refs.controls, settings.customView);
  } else {
    applyFraming(refs.camera, refs.controls, settings.framing, fov);
  }
  refs.camBase.copy(refs.camera.position);
  refs.tgtBase.copy(refs.controls.target);
}

export function fitSceneClipRange(camera: THREE.PerspectiveCamera, controls: OrbitControls, scene: THREE.Object3D): void {
  const bounds = new THREE.Box3().setFromObject(scene);
  if (bounds.isEmpty()) return;
  const diagonal = bounds.getSize(new THREE.Vector3()).length();
  const center = bounds.getCenter(new THREE.Vector3());
  camera.far = Math.max(100, diagonal * 2, camera.position.distanceTo(center) + diagonal);
  camera.updateProjectionMatrix();
  controls.maxDistance = Math.max(15, diagonal * 2);
}

export function lockControls(controls: OrbitControls): void {
  controls.enableRotate = false;
  controls.enableZoom   = false;
  controls.enablePan    = false;
}

export function unlockControls(controls: OrbitControls): void {
  controls.enableRotate = true;
  controls.enableZoom   = true;
  controls.enablePan    = true;
  controls.minAzimuthAngle = -Infinity;
  controls.maxAzimuthAngle =  Infinity;
  controls.minPolarAngle   = 0;
  controls.maxPolarAngle   = Math.PI;
  controls.minDistance     = 0.3;
  controls.maxDistance     = Math.max(15, controls.maxDistance);
}
