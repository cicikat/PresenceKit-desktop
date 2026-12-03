// Main scene setup effect extracted from useRoomScene.ts (Phase 3).
import { loadScreenDriver } from '../../shared/room3d/screenDriver';
import { getCallActivity } from './callActivity';
import { useEffect } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { MOOD_TABLE } from '../../shared/state/store';
import { getCallDirective } from '../../shared/room3d/callDirectiveLayers';
import { saveRoomSettings, getCharacterCfg } from '../../shared/room/roomSettings';
import type { RoomSettings } from '../../shared/room/roomSettings';
import { setupCharacter } from './characterSetup';
import { MotionLibrary, setActiveMotionLibrary } from '../../shared/character/motionLibrary';
import { buildCharacterDiagnostics, publishCharacterDiagnostics } from '../../shared/character/diagnostics';
import { loadRoomModel, loadSceneMaterials, loadSceneToonTextures, loadAvatarMotions, loadMotionFileUrl } from '../../shared/room/roomAssets';
import { applyToonBindings } from '../../shared/character/toonMaterial';
import { updateSpringChains } from '../../shared/room3d/springBones';
import { startIdleClip } from '../../shared/room3d/clipPlayer';
import { disposeModel, addRoomFallback, addCharFallback, collectGlbLights, type SceneRefs } from './roomSceneSetup';
import { normalizeAndPosition, enableCharLayer } from './roomCharacterRig';
import { applyView, lockControls, CHAR_LAYER, DEFAULT_FOV } from './useRoomCamera';
import { DEFAULT_GRADE } from '../../shared/room/gradeConfig';
import { GradeRenderer } from './gradePass';
import { RoomToonValidation, supportsRoomToon } from './roomToonValidation';
import { resolveCel } from '../../shared/room/celConfig';
import { ExtraLightRig, LightHelperSet, fitDirectionalShadow } from './extraLights';
import { extraLightKey, extraLightId, isExtraLightKey } from './sceneOutline';
export function useRoomSceneSetup(ctx: any) {
// ── main scene setup (once) ───────────────────────────────────────────────
useEffect(() => {
  const mount = ctx.mountRef.current;
  if (!mount) return;

  ctx.disposedRef.current = false;

  // ── renderer ──
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const { clientWidth: w, clientHeight: h } = mount;
  renderer.setSize(w, h);
  mount.appendChild(renderer.domElement);

  // ── scene & camera ──
  const scene  = new THREE.Scene();
  const initSettings: RoomSettings = ctx.settingsRef.current;
  const camera = new THREE.PerspectiveCamera(initSettings.fovDeg ?? DEFAULT_FOV, w / h, 0.1, 100);
  camera.position.set(0, 1.15, 2.0);
  camera.lookAt(0, 1.15, 0);

  // ── lights (from settings) ──
  const initLights = initSettings.lights;

  const sceneAmbient = new THREE.AmbientLight(initLights.ambient.color, initLights.ambient.intensity);
  sceneAmbient.visible = initLights.ambient.on;
  scene.add(sceneAmbient);

  const keyLight = new THREE.DirectionalLight(initLights.key.color, initLights.key.intensity);
  keyLight.visible = initLights.key.on;
  if (initLights.key.pos) keyLight.position.set(...initLights.key.pos);
  scene.add(keyLight);

  const charFill = new THREE.DirectionalLight(initLights.charFill.color, initLights.charFill.intensity);
  charFill.visible = initLights.charFill.on;
  if (initLights.charFill.pos) charFill.position.set(...initLights.charFill.pos);
  charFill.layers.set(CHAR_LAYER);
  scene.add(charFill);

  const targetLightColor = new THREE.Color().copy(keyLight.color);
  let targetLightIntensity = keyLight.intensity;

  const initEntry = MOOD_TABLE[ctx.moodRef.current];
  if (initEntry) {
    const hue = (initEntry.auraHue as number) / 360;
    const intensity = 0.3 + (initEntry.auraIntensity as number) * 0.7;
    targetLightColor.setHSL(hue, 0.35, 0.72);
    targetLightIntensity = Math.max(0.3, Math.min(1.2, intensity));
  }

  // ── orbit controls ──
  const controls = new OrbitControls(camera, renderer.domElement);
  lockControls(controls);

  // ── proxy spheres for light placement ──
  const proxyGeo = new THREE.SphereGeometry(0.06, 8, 8);
  const proxyKeyMat  = new THREE.MeshBasicMaterial({ color: 0xffee44, transparent: true, opacity: 0.75, depthTest: false });
  const proxyFillMat = new THREE.MeshBasicMaterial({ color: 0x44aaff, transparent: true, opacity: 0.75, depthTest: false });
  const proxyKey  = new THREE.Mesh(proxyGeo, proxyKeyMat);
  const proxyFill = new THREE.Mesh(proxyGeo, proxyFillMat);
  proxyKey.renderOrder  = 999;
  proxyFill.renderOrder = 999;
  proxyKey.visible  = false;
  proxyFill.visible = false;
  scene.add(proxyKey);
  scene.add(proxyFill);

  // Edit-mode helpers (direction/cone lines) and the user-added lights.
  const helpers = new LightHelperSet(scene);
  helpers.track('key', keyLight, 0xffee44);
  helpers.track('charFill', charFill, 0x44aaff);
  const extraRig = new ExtraLightRig(scene, helpers, CHAR_LAYER);
  extraRig.sync(initLights.extra, { shadows: initLights.shadows, writePos: true });

  // ── TransformControls ──
  const transformCtl = new TransformControls(camera, renderer.domElement);
  transformCtl.addEventListener('dragging-changed', (event) => {
    controls.enabled = !(event as unknown as { value: boolean }).value;
  });

  let objChangeThrottle: ReturnType<typeof setTimeout> | null = null;
  transformCtl.addEventListener('objectChange', () => {
    if (objChangeThrottle) clearTimeout(objChangeThrottle);
    objChangeThrottle = setTimeout(() => {
      const s = ctx.settingsRef.current;
      const sel = ctx.selectionRef.current;
      if (!sel) return;

      switch (sel.kind) {
        case 'light': {
          if (sel.key === 'key') {
            keyLight.position.copy(proxyKey.position);
            const pos: [number, number, number] = [proxyKey.position.x, proxyKey.position.y, proxyKey.position.z];
            saveRoomSettings({ ...s, lights: { ...s.lights, key: { ...s.lights.key, pos } } });
          } else if (sel.key === 'charFill') {
            charFill.position.copy(proxyFill.position);
            const pos: [number, number, number] = [proxyFill.position.x, proxyFill.position.y, proxyFill.position.z];
            saveRoomSettings({ ...s, lights: { ...s.lights, charFill: { ...s.lights.charFill, pos } } });
          }
          else if (isExtraLightKey(sel.key)) {
            const id = extraLightId(sel.key);
            const proxy = extraRig.getProxy(id);
            const light = extraRig.getLight(id);
            if (proxy && light) {
              light.position.copy(proxy.position);
              const pos: [number, number, number] = [proxy.position.x, proxy.position.y, proxy.position.z];
              saveRoomSettings({
                ...s,
                lights: { ...s.lights, extra: s.lights.extra.map(e => (e.id === id ? { ...e, pos } : e)) },
              });
            }
          }
          // ambient has no position/gizmo, so there's nothing to react to here.
          ctx.applyShadowsRef.current?.();
          break;
        }
        case 'prop': {
          const propObj = ctx.propsGroupRef.current?.children.find(c => c.userData.__propIdx === sel.index);
          if (propObj) {
            const updatedProps = (s.props ?? []).map((p, i) =>
              i === sel.index
                ? {
                    ...p,
                    pos: [propObj.position.x, propObj.position.y, propObj.position.z] as [number, number, number],
                    rot: [propObj.rotation.x, propObj.rotation.y, propObj.rotation.z] as [number, number, number],
                    scale: propObj.scale.x,
                  }
                : p,
            );
            saveRoomSettings({ ...s, props: updatedProps });
          }
          break;
        }
        case 'character': {
          const model = ctx.charGroupRef.current?.children[0];
          if (!model) return;
          const newYawDeg = THREE.MathUtils.radToDeg(model.rotation.y);
          const worldBox = new THREE.Box3().setFromObject(model);
          const worldCenter = worldBox.getCenter(new THREE.Vector3());
          const newOffset: [number, number, number] = s.anchorMode === 'floor'
            ? [worldCenter.x, worldBox.min.y, worldCenter.z]
            : [worldCenter.x, worldCenter.y, worldCenter.z];
          const newScaleMul = ctx.charBaseScaleRef.current > 0
            ? model.scale.x / ctx.charBaseScaleRef.current
            : s.scaleMul;
          saveRoomSettings({ ...s, offset: newOffset, yawDeg: newYawDeg, scaleMul: Math.max(0.2, Math.min(3, newScaleMul)) });
          break;
        }
        case 'scene':
          // Scene root isn't individually placeable; no gizmo attaches to it.
          break;
      }
    }, 150);
  });
  scene.add(transformCtl.getHelper());

  // ── raycaster for placement ctx.selection (click) ──
  const raycaster = new THREE.Raycaster();
  const mouse2d = new THREE.Vector2();
  renderer.domElement.addEventListener('click', (e) => {
    if (!ctx.placementModeRef.current) return;
    const rect = renderer.domElement.getBoundingClientRect();
    mouse2d.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(mouse2d, camera);

    // Proxies first
    const proxyHits = raycaster.intersectObjects([proxyKey, proxyFill, ...extraRig.proxies]);
    if (proxyHits.length > 0) {
      const hit = proxyHits[0].object;
      transformCtl.setMode('translate');
      const extraId = hit.userData.__extraId as string | undefined;
      if (extraId) {
        ctx.setSelectionBoth({ kind: 'light', key: extraLightKey(extraId) });
        transformCtl.attach(hit);
      } else if (hit === proxyKey) {
        ctx.setSelectionBoth({ kind: 'light', key: 'key' });
        transformCtl.attach(proxyKey);
      } else {
        ctx.setSelectionBoth({ kind: 'light', key: 'charFill' });
        transformCtl.attach(proxyFill);
      }
      return;
    }

    // Props
    const pg = ctx.propsGroupRef.current;
    if (pg && pg.children.length > 0) {
      const propHits = raycaster.intersectObjects(pg.children, true);
      if (propHits.length > 0) {
        let root = propHits[0].object;
        while (root.parent && root.parent !== pg) root = root.parent;
        const idx = (root.userData.__propIdx as number | undefined) ?? null;
        if (idx !== null) {
          ctx.setSelectionBoth({ kind: 'prop', index: idx });
          transformCtl.setMode('translate');
          transformCtl.attach(root);
          return;
        }
      }
    }

    // Character
    const charModel = ctx.charGroupRef.current?.children[0];
    if (charModel) {
      const charHits = raycaster.intersectObject(charModel, true);
      if (charHits.length > 0) {
        ctx.setSelectionBoth({ kind: 'character' });
        transformCtl.setMode('translate');
        transformCtl.attach(charModel);
        return;
      }
    }

    // Deselect on empty click
    transformCtl.detach();
    ctx.setSelectionBoth(null);
  });

  // ── shared refs ──
  const refs: SceneRefs = {
    renderer, scene, camera, controls, transformCtl,
    clock: new THREE.Clock(),
    sceneAmbient, keyLight, charFill,
    rafId: 0,
    resizeObs: (() => {
      let resizeTimer: ReturnType<typeof setTimeout> | null = null;
      const ro = new ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          const { clientWidth: nw, clientHeight: nh } = mount;
          if (nw === 0 || nh === 0) return;
          camera.aspect = nw / nh;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);
          ctx.gradeRef.current?.setSize(nw, nh);
          ctx.toonRef.current?.setSize(nw, nh);
        }, 120);
      });
      return ro;
    })(),
    targetLightColor,
    targetLightIntensity,
    camBase: new THREE.Vector3(0, 1.15, 2.0),
    tgtBase: new THREE.Vector3(0, 1.15, 0),
    proxyKey,
    proxyFill,
    helpers,
    extraRig,
  };
  refs.resizeObs.observe(mount);
  ctx.refsRef.current = refs;

  const grade = new GradeRenderer(renderer, scene, camera, w, h);
  grade.apply(initSettings.grade ?? DEFAULT_GRADE);
  ctx.gradeRef.current = grade;

  // ── groups ──
  const roomGroup = new THREE.Group();
  scene.add(roomGroup);
  ctx.roomGroupRef.current = roomGroup;

  const charGroup = new THREE.Group();
  scene.add(charGroup);
  ctx.charGroupRef.current = charGroup;

  const propsGroup = new THREE.Group();
  scene.add(propsGroup);
  ctx.propsGroupRef.current = propsGroup;
  if (ctx.toonRequested.current) ctx.toonRef.current = new RoomToonValidation(renderer, scene, camera, w, h);

  // Shadows are opt-in (settings.lights.shadows). Also refits directional shadow frusta to the
  // current scene bounds, and is re-run after any model finishes loading. A no-op while off
  // and never turned on, so the default path costs nothing.
  ctx.applyShadowsRef.current = () => {
    const on = ctx.settingsRef.current.lights.shadows;
    const wasOn = renderer.shadowMap.enabled;
    if (!on && !wasOn) return;
    renderer.shadowMap.enabled = on;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    keyLight.castShadow = on;
    const mark = (group: THREE.Object3D, cast: boolean) => group.traverse(obj => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = on && cast;
        obj.receiveShadow = on;
      }
    });
    mark(roomGroup, false);
    mark(charGroup, true);
    mark(propsGroup, true);
    if (on) {
      const bounds = new THREE.Box3();
      for (const g of [roomGroup, charGroup, propsGroup]) {
        const b = new THREE.Box3().setFromObject(g);
        if (!b.isEmpty()) bounds.union(b);
      }
      fitDirectionalShadow(keyLight, bounds);
      extraRig.lights.forEach(l => {
        if ((l as THREE.DirectionalLight).isDirectionalLight) fitDirectionalShadow(l as THREE.DirectionalLight, bounds);
      });
    }
    if (on !== wasOn) {
      // Existing programs were compiled without shadow code; force a rebuild once.
      scene.traverse(obj => {
        const mats = (obj as THREE.Mesh).material;
        if (mats) (Array.isArray(mats) ? mats : [mats]).forEach(m => { m.needsUpdate = true; });
      });
    }
  };
  ctx.applyShadowsRef.current();

  // ── placeholder note ──
  let placeholderNote: HTMLDivElement | null = null;
  let roomLoaded = false;
  let charLoaded = false;

  function maybeRemovePlaceholder() {
    if (roomLoaded && charLoaded && placeholderNote) {
      placeholderNote.remove();
      placeholderNote = null;
    }
  }

  function showPlaceholderNote() {
    if (placeholderNote) return;
    placeholderNote = document.createElement('div');
    Object.assign(placeholderNote.style, {
      position: 'absolute', bottom: '72px', left: '50%', transform: 'translateX(-50%)',
      background: 'oklch(0.15 0.02 60 / 0.65)', color: 'oklch(0.90 0.02 60)',
      fontSize: '11px', padding: '4px 10px', borderRadius: '6px',
      fontFamily: 'var(--font-mono, monospace)', pointerEvents: 'none', zIndex: '10',
      backdropFilter: 'blur(4px)',
    });
    placeholderNote.textContent = '占位模型——把 glb 放进 public/room/ 即可替换';
    mount.style.position = 'relative';
    mount.appendChild(placeholderNote);
  }

  const loader = new GLTFLoader();

  // ── load room ──
  loadRoomModel(loader, 'scene', initSettings.sceneFile,
    (gltf) => {
      if (ctx.disposedRef.current) { disposeModel(gltf.scene); return; }
      roomGroup.add(gltf.scene);
      ctx.applyShadowsRef.current?.();
      ctx.glbSceneLightsRef.current = collectGlbLights(gltf.scene, ctx.settingsRef.current.lights.useSceneLights);
      ctx.registerSceneCameras(gltf.scene, refs);
      roomLoaded = true;
      maybeRemovePlaceholder();
      const sceneFile = initSettings.sceneFile;
      void loadSceneMaterials(sceneFile).then(async (cfg) => {
        if (!cfg || ctx.disposedRef.current) return;
        const textures = await loadSceneToonTextures(sceneFile, cfg);
        if (ctx.disposedRef.current) { Object.values(textures).forEach((t) => t.dispose()); return; }
        applyToonBindings(gltf.scene, cfg, { textures });
      });
    },
    undefined,
    () => { addRoomFallback(roomGroup); roomLoaded = true; showPlaceholderNote(); maybeRemovePlaceholder(); },
  );

  // ── load character ──
  loadRoomModel(loader, 'character', initSettings.characterFile,
    (gltf) => {
      if (ctx.disposedRef.current) return;
      if (ctx.settingsRef.current.characterFile !== initSettings.characterFile) {
        charLoaded = true;
        maybeRemovePlaceholder();
        return;
      }
      const activeSettings = ctx.settingsRef.current;
      const model = gltf.scene;
      normalizeAndPosition(model, activeSettings);
      enableCharLayer(model);
      charGroup.add(model);
      ctx.applyShadowsRef.current?.();
      const sm = activeSettings.scaleMul;
      ctx.charBaseScaleRef.current = sm > 0 ? model.scale.x / sm : model.scale.x;
      const setup = setupCharacter(
        model, gltf.animations, getCharacterCfg(activeSettings, activeSettings.characterFile),
        activeSettings.idleClip, startIdleClip,
      );
      ctx.performerRef.current = setup.performer;
      void loadAvatarMotions(activeSettings.characterFile).then(async cfg => {
        if (ctx.disposedRef.current || ctx.performerRef.current !== setup.performer) return;
        const lib = new MotionLibrary(model, setup.performer, gltf.animations);
        await lib.load(cfg, loadMotionFileUrl);
        if (ctx.disposedRef.current || ctx.performerRef.current !== setup.performer) { lib.dispose(); return; }
        ctx.motionRef.current = lib;
        setActiveMotionLibrary(lib);
        publishCharacterDiagnostics(buildCharacterDiagnostics(setup.performer, { motions: lib.status }));
      });
      void loadScreenDriver(activeSettings.characterFile, model,
        () => !ctx.disposedRef.current && ctx.performerRef.current === setup.performer).then(driver => {
        if (ctx.disposedRef.current || ctx.performerRef.current !== setup.performer) driver?.dispose();
        else ctx.screenRef.current = driver;
      });
      ctx.springChainsRef.current = setup.springChains;
      ctx.mixerRef.current = setup.mixer;
      ctx.animatedBoneNamesRef.current = setup.animatedBoneNames;
      applyView(refs, activeSettings);
      charLoaded = true;
      maybeRemovePlaceholder();
    },
    undefined,
    () => {
      if (ctx.disposedRef.current) return;
      addCharFallback(charGroup);
      charLoaded = true;
      showPlaceholderNote();
      maybeRemovePlaceholder();
    },
  );

  // ── render loop ──
  const lerpColor = new THREE.Color();
  const lerpSpeed = 0.03;

  let frameVisible = true;
  const onVisibilityChange = () => {
    frameVisible = !document.hidden;
    if (!frameVisible) {
      cancelAnimationFrame(refs.rafId);
      refs.rafId = 0;
      refs.clock.getDelta(); // discard accumulated dt
    } else if (refs.rafId === 0) {
      tick();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  function tick() {
    refs.rafId = requestAnimationFrame(tick);
    if (!frameVisible || document.hidden) return;

    const dt  = refs.clock.getDelta();
    const t   = refs.clock.elapsedTime;
    const now = performance.now();
    const currentMood = ctx.moodRef.current;

    const directive = getCallDirective(now);
    const frame = ctx.behavior.frame(Date.now(), currentMood, getCallActivity() === 'thinking', directive?.expression);
    const activity = ctx.talkingRef.current ? 'speaking' : frame.activity;
    ctx.screenRef.current?.update(now, frame.expression, activity);

    ctx.performerRef.current?.prepareFrame();
    ctx.motionRef.current?.prepareFrame();
    ctx.mixerRef.current?.update(dt);
    ctx.motionRef.current?.drivePresentation(now, activity, directive);

    // All morph/bone performance layers live in the shared performer (CA-02) so Room and
    // Pet cannot drift apart. Room keeps only its own stage concerns: the physics chains
    // below, camera breathing, and mood light tinting.
    ctx.motionRef.current?.update(dt);
    ctx.performerRef.current?.update({
      t, now,
      mood: currentMood,
      directive,
      talking: activity === 'speaking', activity,
      animatedBoneNames: ctx.animatedBoneNamesRef.current,
      charGroup: ctx.charGroupRef.current,
      hairDrivenByPhysics: ctx.springChainsRef.current.length > 0,
    });

    // Physics spring chains (hair/tail/ribbons) — must run after head/gaze/micro-anim so it
    // inherits the final bone orientations for this frame. Head/breath/shoulder edits above
    // only touch local transforms, so force a matrixWorld pass first or the chain would read
    // last frame's parent.matrixWorld and lag/microjitter by one frame.
    ctx.charGroupRef.current?.updateMatrixWorld(true);
    updateSpringChains(ctx.springChainsRef.current, dt);

    // camera breathing — paused in free look and placement mode
    if (!ctx.freeLookRef.current && !ctx.placementModeRef.current) {
      const bx = Math.sin(t * 0.18) * 0.010;
      const by = Math.sin(t * 0.24) * 0.008;
      camera.position.set(refs.camBase.x + bx, refs.camBase.y + by, refs.camBase.z);
      controls.target.set(refs.tgtBase.x + bx, refs.tgtBase.y + by, refs.tgtBase.z);
    }

    if (ctx.settingsRef.current.lights.moodTint) {
      lerpColor.copy(refs.keyLight.color);
      lerpColor.lerp(refs.targetLightColor, lerpSpeed);
      refs.keyLight.color.copy(lerpColor);
      refs.keyLight.intensity += (refs.targetLightIntensity - refs.keyLight.intensity) * lerpSpeed;
    }

    controls.update();
    if (ctx.placementModeRef.current) helpers.update();
    const cel = resolveCel(ctx.settingsRef.current.toon, ctx.toonRequested.current);
    if (cel.mode !== 'original' && supportsRoomToon(ctx.settingsRef.current.characterFile) && charGroup.children.length) {
      if (!ctx.toonRef.current) ctx.toonRef.current = new RoomToonValidation(renderer, scene, camera, mount.clientWidth, mount.clientHeight);
      ctx.toonRef.current.apply(cel);
      ctx.toonRef.current.render(charGroup, roomGroup);
    } else (ctx.gradeRef.current ?? { render: () => renderer.render(scene, camera) }).render();
  }

  refs.clock.getDelta();
  tick();

  return () => {
    ctx.disposedRef.current = true;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    ctx.screenRef.current?.dispose(); ctx.screenRef.current = null;
    cancelAnimationFrame(refs.rafId);
    refs.rafId = 0;
    refs.resizeObs.disconnect();

    if (ctx.placementKeyHandlerRef.current) {
      window.removeEventListener('keydown', ctx.placementKeyHandlerRef.current);
      ctx.placementKeyHandlerRef.current = null;
    }
    ctx.intensityLabelRef.current?.remove();
    ctx.intensityLabelRef.current = null;

    scene.remove(transformCtl.getHelper());
    transformCtl.detach();
    transformCtl.dispose();
    proxyGeo.dispose();
    proxyKeyMat.dispose();
    proxyFillMat.dispose();

    refs.controls.dispose();
    ctx.performerRef.current = null;
    ctx.springChainsRef.current = [];
    if (ctx.mixerRef.current) {
      ctx.mixerRef.current.stopAllAction();
      ctx.mixerRef.current = null;
    }
    ctx.animatedBoneNamesRef.current = new Set();

    if (objChangeThrottle) clearTimeout(objChangeThrottle);

    ctx.toonRef.current?.dispose();
    ctx.toonRef.current = null;
    refs.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m: THREE.Material) => {
          Object.values(m).forEach((v) => {
            if (v instanceof THREE.Texture) v.dispose();
          });
          m.dispose();
        });
      }
    });

    ctx.motionRef.current = null;
    setActiveMotionLibrary(null);
    ctx.gradeRef.current?.dispose();
    ctx.gradeRef.current = null;
    helpers.dispose();
    extraRig.dispose();
    ctx.applyShadowsRef.current = null;
    refs.renderer.dispose();
    try { refs.renderer.forceContextLoss(); } catch {}
    refs.renderer.domElement.remove();
    if (placeholderNote) placeholderNote.remove();
    ctx.refsRef.current = null;
    ctx.charGroupRef.current = null;
    ctx.roomGroupRef.current = null;
    ctx.propsGroupRef.current = null;
    ctx.glbSceneLightsRef.current = [];
  };
// eslint-disable-next-line react-hooks/exhaustive-deps
}, []);
}
