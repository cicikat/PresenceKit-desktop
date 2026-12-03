import { loadScreenDriver, type ScreenDriver } from '../../shared/room3d/screenDriver';
import { getCallActivity } from './callActivity';
import { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { MOOD_TABLE } from '../../shared/state/store';
import type { Mood } from '../../shared/state/store';
import { getCallDirective } from '../../shared/room3d/callDirectiveLayers';
import { saveRoomSettings, getCharacterCfg } from '../../shared/room/roomSettings';
import { CharacterPerformer } from '../../shared/character/performer';
import { setupCharacter } from './characterSetup';
import { collectSceneCameraPresets, placementFromSceneCamera } from './sceneCameraPresets';
import type { SceneCameraPreset } from './sceneCameraPresets';
import { MotionLibrary, setActiveMotionLibrary, type MotionStatus } from '../../shared/character/motionLibrary';
import { buildCharacterDiagnostics, publishCharacterDiagnostics } from '../../shared/character/diagnostics';
import type { BindingReport } from '../../shared/character/toonMaterial';
import type { MappingReport } from '../../shared/room3d/morphController';
import { loadRoomModel, loadCharacterMaterials, loadCharacterToonTextures, loadSceneMaterials, loadSceneToonTextures, loadCharacterExpressions, loadAvatarMotions, loadMotionFileUrl } from '../../shared/room/roomAssets';
import { applyToonBindings } from '../../shared/character/toonMaterial';
import type { RoomSettings } from '../../shared/room/roomSettings';
import {
  updateSpringChains,
  applySpringSettings,
  resetSpringChains,
  DEFAULT_SPRING_PARAMS,
} from '../../shared/room3d/springBones';
import type { SpringChain } from '../../shared/room3d/springBones';
import { startIdleClip } from '../../shared/room3d/clipPlayer';
import { useCharacterBehavior } from '../../shared/character/useCharacterBehavior';
import { editableIdEquals } from './sceneOutline';
import { syncFixedLights, setEditVisuals, disposeModel, estimateVramBytes, addRoomFallback, addCharFallback, collectGlbLights, VRAM_LARGE_SCENE_BYTES, type SceneRefs } from './roomSceneSetup';
import { normalizeAndPosition, resetModelTransform, enableCharLayer, useRoomAssetLoader } from './roomCharacterRig';
import { applyFraming, applyCustomView, applyView, fitSceneClipRange, lockControls, unlockControls, CHAR_LAYER, DEFAULT_FOV, TARGET_H } from './useRoomCamera';
import { useRoomSceneSetup } from './useRoomSceneSetup';
import { useRoomInteraction } from './useRoomInteraction';
import type { EditableId, LightKey } from './sceneOutline';
import type { LightCfg, RoomProp, RoomLights } from '../../shared/room/roomSettings';
import { DEFAULT_GRADE } from '../../shared/room/gradeConfig';
import { GradeRenderer } from './gradePass';
import { RoomToonValidation, supportsRoomToon } from './roomToonValidation';
import { resolveCel } from '../../shared/room/celConfig';
import { ExtraLightRig, LightHelperSet, fitDirectionalShadow } from './extraLights';
import { extraLightKey, extraLightId, isExtraLightKey, getLightCfg } from './sceneOutline';

// ─── types ───────────────────────────────────────────────────────────────────



/** Pushes the fixed lights (ambient/key/charFill) from settings onto the three.js objects. */

/** Edit-mode-only visuals: direction/cone helpers and the extra lights' pick proxies. */

// ─── constants ────────────────────────────────────────────────────────────────

// Beyond this estimate the model needs a small-scene seamless path; above it we unload
// the old scene first to avoid two large scenes peaking in memory at once.

// ─── helpers ─────────────────────────────────────────────────────────────────















/**
 * Deletes tracks for bones the performer and physics own, then starts the clip looping.
 * Clip selection happens earlier (the performer needs to know whether a clip exists at
 * all before it can resolve the body route), and which bones are excluded depends on the
 * routes the performer resolved — so the two steps cannot be collapsed back together.
 */
// ─── hook ─────────────────────────────────────────────────────────────────────

export interface RoomSceneAPI {
  freeLook: boolean;
  toggleFreeLook: () => void;
  saveCurrentView: () => void;
  placementMode: boolean;
  togglePlacementMode: () => void;
  applyCameraPreset: (id: string) => boolean;
  bringCharacterToView: () => boolean;
  /** Single source of truth for "what's selected" — unifies the old selectedLightRef /
   * selectedPropIdxRef pair so the panel (work order 2) and the raycaster can't disagree. */
  selection: EditableId | null;
  /** Attaches the gizmo to the given id (placement mode only). Returns false when there's
   * nothing to attach — not in placement mode, or the id has no gizmo (ambient/scene). */
  selectById: (id: EditableId | null) => boolean;
  /** Lifts the G/R/S key handling into a method so panel buttons (work order 2) and the
   * keyboard shortcut share one implementation. No-op outside placement mode. */
  setGizmoMode: (mode: 'translate' | 'rotate' | 'scale') => void;
  /** Current gizmo mode, mirrored for the panel's toolbar highlight (work order 2). */
  gizmoMode: 'translate' | 'rotate' | 'scale';
  /** Writes a light param straight to the three.js object (and mirrors it into settings).
   * Needed because the settings→scene sync effect is skipped during placement mode. */
  applyLightPatch: (key: LightKey, patch: Partial<LightCfg>) => void;
  /** Toggles a prop's visibility straight on the three.js object, same reasoning as
   * applyLightPatch — the props-reload effect is skipped during placement mode. */
  setPropHidden: (index: number, hidden: boolean) => void;
  /** Placement-mode direct writes for the panel's number fields (see applyLightPatch). */
  applyPropPatch: (index: number, patch: Partial<RoomProp>) => void;
  removeProp: (index: number) => void;
  applyCharacterPatch: (patch: { yawDeg?: number; scaleMul?: number }) => void;
  /** Applies lights+grade from a look preset while editing (see applyLightPatch). */
  applyLookSettings: (next: RoomSettings) => void;
  /** Current axis lock, mirrored for the panel's X/Y/Z buttons (work order 2). */
  axisLock: 'X' | 'Y' | 'Z' | null;
  setAxisConstraint: (axis: 'X' | 'Y' | 'Z' | null) => void;
}

export function useRoomScene(
  mountRef: React.RefObject<HTMLDivElement | null>,
  mood: Mood,
  talking: boolean,
  settings: RoomSettings,
  onCameraPresetsChange: (presets: SceneCameraPreset[]) => void,
): RoomSceneAPI {
  const behavior = useCharacterBehavior('room');
  const refsRef            = useRef<SceneRefs | null>(null);
  const moodRef            = useRef(mood);
  const screenRef = useRef<ScreenDriver | null>(null);
  const performerRef       = useRef<CharacterPerformer | null>(null);
  const talkingRef         = useRef(talking);
  const settingsRef        = useRef<RoomSettings>(settings);
  const charGroupRef       = useRef<THREE.Group | null>(null);
  const roomGroupRef       = useRef<THREE.Group | null>(null);
  const propsGroupRef      = useRef<THREE.Group | null>(null);
  const glbSceneLightsRef  = useRef<THREE.Light[]>([]);
  const cameraPresetsRef = useRef<SceneCameraPreset[]>([]);
  const onCameraPresetsChangeRef = useRef(onCameraPresetsChange);
  onCameraPresetsChangeRef.current = onCameraPresetsChange;
  const disposedRef        = useRef(false);
  const gradeRef           = useRef<GradeRenderer | null>(null);
  const toonRef = useRef<RoomToonValidation | null>(null);
  const toonRequested = useRef(new URLSearchParams(window.location.search).get('roomToon') === '1');
  const applyShadowsRef    = useRef<(() => void) | null>(null);
  const freeLookRef        = useRef(false);
  const [freeLook, setFreeLook] = useState(false);
  const springChainsRef    = useRef<SpringChain[]>([]);
  const motionRef          = useRef<MotionLibrary | null>(null);
  const mixerRef           = useRef<THREE.AnimationMixer | null>(null);
  const animatedBoneNamesRef = useRef<Set<string>>(new Set());

  // Placement mode
  const placementModeRef      = useRef(false);
  const [placementMode, setPlacementMode] = useState(false);
  // Single-truth selection — replaces the old selectedLightRef/selectedPropIdxRef pair.
  // The character is now an explicit `{ kind: 'character' }` id, not an implicit else-branch.
  const selectionRef          = useRef<EditableId | null>(null);
  const [selection, setSelection] = useState<EditableId | null>(null);
  const axisLockRef           = useRef<'X' | 'Y' | 'Z' | null>(null);
  const [axisLock, setAxisLock] = useState<'X' | 'Y' | 'Z' | null>(null);
  const [gizmoMode, setGizmoModeState] = useState<'translate' | 'rotate' | 'scale'>('translate');
  const charBaseScaleRef      = useRef<number>(1);
  const placementKeyHandlerRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  const intensityLabelRef     = useRef<HTMLDivElement | null>(null);

  const registerSceneCameras = useCallback((scene: THREE.Object3D, refs: SceneRefs) => {
    cameraPresetsRef.current = collectSceneCameraPresets(scene);
    onCameraPresetsChangeRef.current(cameraPresetsRef.current);
    fitSceneClipRange(refs.camera, refs.controls, scene);
  }, []);

  // Keeps selectionRef (read by the render-loop-adjacent closures below) and the `selection`
  // state (read by the panel, work order 2) in lockstep — the two must never disagree about
  // what's currently picked.
  const setSelectionBoth = useCallback((id: EditableId | null) => {
    selectionRef.current = id;
    setSelection(id);
  }, []);

  // keep settingsRef current
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // sync mood → light targets
  useEffect(() => {
    moodRef.current = mood;
    const s = refsRef.current;
    if (!s) return;
    const entry = MOOD_TABLE[mood];
    if (!entry) return;
    const hue = (entry.auraHue as number) / 360;
    const intensity = 0.3 + (entry.auraIntensity as number) * 0.7;
    s.targetLightColor.setHSL(hue, 0.35, 0.72);
    s.targetLightIntensity = Math.max(0.3, Math.min(1.2, intensity));
  }, [mood]);

  // keep talkingRef current so the render-loop tick always reads the latest VN presenter state
  useEffect(() => {
    talkingRef.current = talking;
  }, [talking]);

  // re-apply framing/params when settings change (skip in placement mode)
  useEffect(() => {
    if (placementModeRef.current) return;
    const refs = refsRef.current;
    const charGroup = charGroupRef.current;
    if (!refs || !charGroup || charGroup.children.length === 0 || freeLookRef.current) return;
    const model = charGroup.children[0];
    if (model) {
      resetModelTransform(model);
      normalizeAndPosition(model, settings);
      resetSpringChains(model, springChainsRef.current);
    }
    applyView(refs, settings);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  // sync physics slider/override changes to already-collected spring chains live (not gated on
  // placement mode: dragging the character's scale gizmo shouldn't block the gravity slider).
  useEffect(() => {
    const physicsBones = getCharacterCfg(settings, settings.characterFile).physicsBones;
    applySpringSettings(
      springChainsRef.current,
      physicsBones?.overrides ?? {},
      { ...DEFAULT_SPRING_PARAMS, ...physicsBones?.default },
    );
  }, [settings]);

  // Color grade is screen-level (not part of the placement gizmo state), so unlike lights it
  // stays live while editing; GradeRenderer only builds a composer when the grade is visible.
  useEffect(() => {
    gradeRef.current?.apply(settings.grade ?? DEFAULT_GRADE);
  }, [settings.grade]);

  // User-added lights and shadows. Unlike the fixed lights below this is NOT skipped in
  // placement mode, because the panel adds/removes lights while editing; position is only
  // written when not editing (the proxy owns it mid-drag).
  useEffect(() => {
    const refs = refsRef.current;
    if (!refs) return;
    refs.extraRig.sync(settings.lights.extra, {
      shadows: settings.lights.shadows,
      writePos: !placementModeRef.current,
    });
    applyShadowsRef.current?.();
    const sel = selectionRef.current;
    if (sel?.kind === 'light' && isExtraLightKey(sel.key) && !refs.extraRig.has(extraLightId(sel.key))) {
      refs.transformCtl.detach();
      setSelectionBoth(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.lights.extra, settings.lights.shadows]);

  // sync lights settings to scene objects (skip in placement mode)
  useEffect(() => {
    if (placementModeRef.current) return;
    const refs = refsRef.current;
    if (!refs) return;
    syncFixedLights(refs, settings.lights, glbSceneLightsRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useRoomAssetLoader({
    animatedBoneNamesRef,
    applyShadowsRef,
    cameraPresetsRef,
    charBaseScaleRef,
    charGroupRef,
    disposedRef,
    freeLookRef,
    glbSceneLightsRef,
    mixerRef,
    motionRef,
    onCameraPresetsChangeRef,
    performerRef,
    placementModeRef,
    propsGroupRef,
    refsRef,
    registerSceneCameras,
    roomGroupRef,
    screenRef,
    settings,
    settingsRef,
    springChainsRef,
  });
  useRoomSceneSetup({
    animatedBoneNamesRef,
    applyShadowsRef,
    behavior,
    charBaseScaleRef,
    charGroupRef,
    disposedRef,
    freeLookRef,
    glbSceneLightsRef,
    gradeRef,
    intensityLabelRef,
    mixerRef,
    mountRef,
    moodRef,
    motionRef,
    performerRef,
    placementKeyHandlerRef,
    placementModeRef,
    propsGroupRef,
    refsRef,
    registerSceneCameras,
    roomGroupRef,
    screenRef,
    selection,
    selectionRef,
    setSelectionBoth,
    settingsRef,
    springChainsRef,
    talkingRef,
    toonRef,
    toonRequested,
  });

  const { applyCameraPreset, applyCharacterPatch, applyLightPatch, applyLookSettings, applyPropPatch, bringCharacterToView, removeProp, saveCurrentView, selectById, setAxisConstraint, setGizmoMode, setPropHidden, toggleFreeLook, togglePlacementMode } = useRoomInteraction({
    applyShadowsRef,
    axisLockRef,
    cameraPresetsRef,
    charBaseScaleRef,
    charGroupRef,
    freeLookRef,
    glbSceneLightsRef,
    mountRef,
    intensityLabelRef,
    placementKeyHandlerRef,
    placementModeRef,
    propsGroupRef,
    refsRef,
    selection,
    selectionRef,
    setAxisLock,
    setFreeLook,
    setGizmoModeState,
    setPlacementMode,
    setSelectionBoth,
    settingsRef,
    springChainsRef,
  });
  return {
    freeLook, toggleFreeLook, saveCurrentView, placementMode, togglePlacementMode,
    applyCameraPreset, bringCharacterToView,
    selection, selectById, setGizmoMode, gizmoMode, applyLightPatch, setPropHidden,
    applyPropPatch, removeProp, applyCharacterPatch, applyLookSettings,
    axisLock, setAxisConstraint,
  };
}
