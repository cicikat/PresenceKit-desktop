// Character model rig helpers (extracted from useRoomScene.ts, Phase 3).
import * as THREE from "three";
import { RoomSettings } from "../../shared/room/roomSettings";
import { CHAR_LAYER, TARGET_H } from "./useRoomCamera";

export function normalizeAndPosition(model: THREE.Object3D, s: RoomSettings): void {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (size.y === 0) return;
  const scale = (TARGET_H / size.y) * s.scaleMul;
  model.scale.setScalar(scale);
  model.rotation.y = THREE.MathUtils.degToRad(s.yawDeg);

  if (s.anchorMode === "floor") {
    const box2 = new THREE.Box3().setFromObject(model);
    const center = box2.getCenter(new THREE.Vector3());
    model.position.x += -center.x + s.offset[0];
    model.position.z += -center.z + s.offset[2];
    model.position.y += -box2.min.y + s.offset[1];
  } else {
    const box2 = new THREE.Box3().setFromObject(model);
    const center = box2.getCenter(new THREE.Vector3());
    model.position.x += -center.x + s.offset[0];
    model.position.y += -center.y + s.offset[1];
    model.position.z += -center.z + s.offset[2];
  }
}

export function resetModelTransform(model: THREE.Object3D): void {
  model.scale.setScalar(1);
  model.rotation.set(0, 0, 0);
  model.position.set(0, 0, 0);
}

export function enableCharLayer(model: THREE.Object3D): void {
  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.layers.enable(CHAR_LAYER);
  });
}

// Character/scene asset reload effects extracted from useRoomScene.ts (Phase 3).
import { loadScreenDriver } from "../../shared/room3d/screenDriver";
import { useEffect, useRef } from "react";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { getCharacterCfg, type RoomProp } from "../../shared/room/roomSettings";
import { setupCharacter } from "./characterSetup";
import { MotionLibrary, setActiveMotionLibrary, type MotionStatus } from "../../shared/character/motionLibrary";
import { buildCharacterDiagnostics, publishCharacterDiagnostics } from "../../shared/character/diagnostics";
import { BindingReport } from "../../shared/character/toonMaterial";
import { MappingReport } from "../../shared/room3d/morphController";
import {
  loadRoomModel,
  loadCharacterMaterials,
  loadCharacterToonTextures,
  loadSceneMaterials,
  loadSceneToonTextures,
  loadCharacterExpressions,
  loadAvatarMotions,
  loadMotionFileUrl,
} from "../../shared/room/roomAssets";
import { applyToonBindings } from "../../shared/character/toonMaterial";
import { startIdleClip } from "../../shared/room3d/clipPlayer";
import {
  disposeModel,
  estimateVramBytes,
  addRoomFallback,
  addCharFallback,
  collectGlbLights,
  VRAM_LARGE_SCENE_BYTES,
} from "./roomSceneSetup";
import { applyView } from "./useRoomCamera";

export function useRoomAssetLoader(ctx: any) {
  const loadTokenRef = useRef(0);

  // reload character when file changes (skip first render — main effect handles initial load)
  const charFileTracked = useRef(ctx.settings.characterFile);
  useEffect(() => {
    if (charFileTracked.current === ctx.settings.characterFile) return;
    charFileTracked.current = ctx.settings.characterFile;
    const loadToken = ++loadTokenRef.current;

    const refs = ctx.refsRef.current;
    const charGroup = ctx.charGroupRef.current;
    if (!refs || !charGroup || ctx.disposedRef.current) return;

    const oldModel = charGroup.children[0] ?? null;
    if (ctx.mixerRef.current) {
      ctx.mixerRef.current.stopAllAction();
      if (oldModel) ctx.mixerRef.current.uncacheRoot(oldModel);
      ctx.mixerRef.current = null;
    }
    ctx.animatedBoneNamesRef.current = new Set();

    ctx.screenRef.current?.dispose();
    ctx.screenRef.current = null;
    for (const child of [...charGroup.children]) {
      charGroup.remove(child);
      disposeModel(child);
    }
    ctx.performerRef.current = null;
    ctx.motionRef.current = null;
    setActiveMotionLibrary(null);
    ctx.springChainsRef.current = [];

    let cancelled = false;
    const loader = new GLTFLoader();
    const s = ctx.settingsRef.current;
    loadRoomModel(
      loader,
      "character",
      s.characterFile,
      (gltf) => {
        if (cancelled || ctx.disposedRef.current || loadToken !== loadTokenRef.current) {
          disposeModel(gltf.scene);
          return;
        }
        const model = gltf.scene;
        if (estimateVramBytes(model) > VRAM_LARGE_SCENE_BYTES) {
          console.warn("[room] 角色显存估算较大（>120MB），将先卸载旧资源以降低峰值");
        }
        normalizeAndPosition(model, s);
        enableCharLayer(model);
        charGroup.add(model);
        ctx.applyShadowsRef.current?.();
        const diagExtra: {
          expressions?: MappingReport;
          materials?: BindingReport[];
          motions?: MotionStatus[];
        } = {};
        const publishDiag = () => {
          if (!cancelled && !ctx.disposedRef.current && ctx.performerRef.current)
            publishCharacterDiagnostics(buildCharacterDiagnostics(ctx.performerRef.current, diagExtra));
        };
        const materialReady = loadCharacterMaterials(s.characterFile).then(async (materials) => {
          if (!materials) return;
          const textures = await loadCharacterToonTextures(s.characterFile, materials);
          if (cancelled || ctx.disposedRef.current) {
            Object.values(textures).forEach((t) => t.dispose());
            return;
          }
          diagExtra.materials = applyToonBindings(model, materials, {
            textures,
          });
          publishDiag();
        });
        ctx.charBaseScaleRef.current = s.scaleMul > 0 ? model.scale.x / s.scaleMul : model.scale.x;
        const setup = setupCharacter(
          model,
          gltf.animations,
          getCharacterCfg(s, s.characterFile),
          s.idleClip,
          startIdleClip,
        );
        ctx.performerRef.current = setup.performer;
        void materialReady
          .catch((error) => console.warn("[screen] material preparation failed:", error))
          .then(() =>
            loadScreenDriver(
              s.characterFile,
              model,
              () => !cancelled && !ctx.disposedRef.current && ctx.performerRef.current === setup.performer,
            ),
          )
          .then((driver) => {
            if (cancelled || ctx.disposedRef.current || ctx.performerRef.current !== setup.performer) driver?.dispose();
            else ctx.screenRef.current = driver;
          });
        void loadCharacterExpressions(s.characterFile).then((cfg) => {
          if (cfg && !cancelled && !ctx.disposedRef.current && ctx.performerRef.current === setup.performer) {
            diagExtra.expressions = setup.performer.applyExpressions(cfg);
            publishDiag();
          }
        });
        void loadAvatarMotions(s.characterFile).then(async (cfg) => {
          if (!cfg || cancelled || ctx.disposedRef.current || ctx.performerRef.current !== setup.performer) return;
          const lib = new MotionLibrary(model, setup.performer, gltf.animations);
          await lib.load(cfg, loadMotionFileUrl);
          if (cancelled || ctx.disposedRef.current || ctx.performerRef.current !== setup.performer) {
            lib.dispose();
            return;
          }
          ctx.motionRef.current = lib;
          setActiveMotionLibrary(lib);
          diagExtra.motions = lib.status;
          publishDiag();
        });
        publishDiag();
        ctx.springChainsRef.current = setup.springChains;
        ctx.mixerRef.current = setup.mixer;
        ctx.animatedBoneNamesRef.current = setup.animatedBoneNames;
        if (!ctx.freeLookRef.current && !ctx.placementModeRef.current) applyView(refs, s);
      },
      undefined,
      () => {
        if (cancelled || ctx.disposedRef.current) return;
        addCharFallback(charGroup);
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.settings.characterFile]);

  // reload scene when file changes (skip first render)
  const sceneFileTracked = useRef(ctx.settings.sceneFile);
  useEffect(() => {
    if (sceneFileTracked.current === ctx.settings.sceneFile) return;
    sceneFileTracked.current = ctx.settings.sceneFile;

    const refs = ctx.refsRef.current;
    const roomGroup = ctx.roomGroupRef.current;
    if (!refs || !roomGroup || ctx.disposedRef.current) return;

    for (const child of [...roomGroup.children]) {
      roomGroup.remove(child);
      disposeModel(child);
    }
    ctx.glbSceneLightsRef.current = [];
    ctx.cameraPresetsRef.current = [];
    ctx.onCameraPresetsChangeRef.current([]);
    refs.camera.far = 100;
    refs.camera.updateProjectionMatrix();

    let cancelled = false;
    const loader = new GLTFLoader();
    loadRoomModel(
      loader,
      "scene",
      ctx.settingsRef.current.sceneFile,
      (gltf) => {
        if (cancelled || ctx.disposedRef.current) {
          disposeModel(gltf.scene);
          return;
        }
        if (estimateVramBytes(gltf.scene) > VRAM_LARGE_SCENE_BYTES) {
          console.warn("[room] 场景显存估算较大（>120MB），已先卸载旧场景以降低峰值");
        }
        roomGroup.add(gltf.scene);
        ctx.applyShadowsRef.current?.();
        ctx.glbSceneLightsRef.current = collectGlbLights(gltf.scene, ctx.settingsRef.current.lights.useSceneLights);
        ctx.registerSceneCameras(gltf.scene, refs);
        const sceneFile = ctx.settingsRef.current.sceneFile;
        void loadSceneMaterials(sceneFile).then(async (cfg) => {
          if (!cfg || cancelled || ctx.disposedRef.current) return;
          const textures = await loadSceneToonTextures(sceneFile, cfg);
          if (cancelled || ctx.disposedRef.current) {
            Object.values(textures).forEach((t) => t.dispose());
            return;
          }
          applyToonBindings(gltf.scene, cfg, { textures });
        });
      },
      undefined,
      () => {
        if (cancelled || ctx.disposedRef.current) return;
        addRoomFallback(roomGroup);
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.settings.sceneFile]);

  // reload props when ctx.settings.props changes (skip in placement mode)
  useEffect(() => {
    if (ctx.placementModeRef.current) return;
    const propsGroup = ctx.propsGroupRef.current;
    if (!propsGroup || ctx.disposedRef.current) return;

    for (const child of [...propsGroup.children]) {
      propsGroup.remove(child);
      disposeModel(child);
    }

    const propList = ctx.settings.props ?? [];
    if (propList.length === 0) return;

    let cancelled = false;
    const loader = new GLTFLoader();
    propList.forEach((prop: RoomProp, idx: number) => {
      loader.load(
        `/room/props/${encodeURIComponent(prop.file)}`,
        (gltf) => {
          if (cancelled || ctx.disposedRef.current) return;
          const obj = gltf.scene;
          obj.position.set(prop.pos[0], prop.pos[1], prop.pos[2]);
          obj.rotation.set(prop.rot[0], prop.rot[1], prop.rot[2]);
          obj.scale.setScalar(prop.scale);
          obj.visible = !prop.hidden;
          obj.userData.__propIdx = idx;
          propsGroup.add(obj);
          ctx.applyShadowsRef.current?.();
        },
        undefined,
        () => {
          /* graceful: skip missing prop */
        },
      );
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.settings.props]);
}
