// Scene setup helpers (extracted from useRoomScene.ts, Phase 3).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomLights } from '../../shared/room/roomSettings';
import { ExtraLightRig, LightHelperSet } from './extraLights';

export interface SceneRefs {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  transformCtl: TransformControls;
  clock: THREE.Clock;
  sceneAmbient: THREE.AmbientLight;
  keyLight: THREE.DirectionalLight;
  charFill: THREE.DirectionalLight;
  rafId: number;
  resizeObs: ResizeObserver;
  targetLightColor: THREE.Color;
  targetLightIntensity: number;
  camBase: THREE.Vector3;
  /** Orbit target at rest; breathing shifts it with the camera so the view direction never drifts. */
  tgtBase: THREE.Vector3;
  proxyKey: THREE.Mesh;
  proxyFill: THREE.Mesh;
  helpers: LightHelperSet;
  extraRig: ExtraLightRig;
}

export function syncFixedLights(refs: SceneRefs, lights: RoomLights, glbLights: THREE.Light[]): void {
  glbLights.forEach(l => { l.visible = lights.useSceneLights; });

  refs.sceneAmbient.visible = lights.ambient.on;
  refs.sceneAmbient.color.set(lights.ambient.color);
  refs.sceneAmbient.intensity = lights.ambient.intensity;

  refs.keyLight.visible = lights.key.on;
  if (!lights.moodTint) {
    refs.keyLight.color.set(lights.key.color);
    refs.keyLight.intensity = lights.key.intensity;
  }
  if (lights.key.pos) refs.keyLight.position.set(...lights.key.pos);

  refs.charFill.visible = lights.charFill.on;
  refs.charFill.color.set(lights.charFill.color);
  refs.charFill.intensity = lights.charFill.intensity;
  if (lights.charFill.pos) refs.charFill.position.set(...lights.charFill.pos);

  // Pick proxies follow the lights so a look applied mid-edit doesn't leave them behind.
  refs.proxyKey.position.copy(refs.keyLight.position);
  refs.proxyFill.position.copy(refs.charFill.position);
}

export function setEditVisuals(refs: SceneRefs, on: boolean): void {
  refs.helpers.setActive(on);
  refs.extraRig.setPlacement(on);
}

export function disposeModel(obj: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) geos.add(mesh.geometry);
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => mats.add(m));
    }
  });
  for (const m of mats) Object.values(m).forEach((v) => { if (v instanceof THREE.Texture) texs.add(v); });
  for (const g of geos) g.dispose();
  for (const t of texs) t.dispose();
  for (const m of mats) m.dispose();
}

export function estimateVramBytes(root: THREE.Object3D): number {
  let bytes = 0;
  const seenTex = new Set<THREE.Texture>();
  const seenGeo = new Set<THREE.BufferGeometry>();
  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (geo && !seenGeo.has(geo)) {
      seenGeo.add(geo);
      const pos = geo.getAttribute('position');
      if (pos) bytes += pos.count * 3 * 4 * 1.33; // + mipmap/法线冗余
      const idx = geo.getIndex();
      bytes += (idx ? idx.count : (pos?.count ?? 0)) * 4;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) for (const v of Object.values(m)) {
      if (v instanceof THREE.Texture && !seenTex.has(v)) {
        seenTex.add(v);
        const img = v.image as { width?: number; height?: number } | undefined;
        if (img?.width && img.height) bytes += img.width * img.height * 4 * 1.33;
      }
    }
  });
  return bytes;
}

export function addRoomFallback(parent: THREE.Object3D): void {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshLambertMaterial({ color: 0xd4c5aa }),
  );
  floor.rotation.x = -Math.PI / 2;
  parent.add(floor);

  const wallMat = new THREE.MeshLambertMaterial({ color: 0xe8dfd0 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.15), wallMat);
  backWall.position.set(0, 2, -3);
  parent.add(backWall);
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.15, 4, 6), wallMat);
  leftWall.position.set(-3, 2, 0);
  parent.add(leftWall);
  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.15, 4, 6), wallMat);
  rightWall.position.set(3, 2, 0);
  parent.add(rightWall);
}

export function addCharFallback(parent: THREE.Object3D): void {
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x7aa3cc });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 1.0, 8), bodyMat);
  body.position.set(0, 0.5, 0);
  parent.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), bodyMat);
  head.position.set(0, 1.25, 0);
  parent.add(head);
}

export function collectGlbLights(root: THREE.Object3D, visible: boolean): THREE.Light[] {
  const found: THREE.Light[] = [];
  root.traverse(obj => {
    if ((obj as THREE.Light).isLight) {
      found.push(obj as THREE.Light);
      (obj as THREE.Light).visible = visible;
    }
  });
  return found;
}

export const VRAM_LARGE_SCENE_BYTES = 120 * 1024 * 1024;

/** Separate world, performer and prop branches are shared by initial loads and editor swaps. */
export function createRoomGroups(scene: THREE.Scene) {
  const roomGroup = new THREE.Group();
  const charGroup = new THREE.Group();
  const propsGroup = new THREE.Group();
  scene.add(roomGroup, charGroup, propsGroup);
  return { roomGroup, charGroup, propsGroup };
}
