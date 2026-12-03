// Public interaction / editing API callbacks extracted from useRoomScene.ts// (Phase 3). Receives the scene scope via ctx; logic is verbatim.
import { useRef, useCallback } from "react";
import * as THREE from "three";
import { saveRoomSettings } from "../../shared/room/roomSettings";
import { placementFromSceneCamera, type SceneCameraPreset } from "./sceneCameraPresets";
import { RoomSettings } from "../../shared/room/roomSettings";
import { resetSpringChains } from "../../shared/room3d/springBones";
import { syncFixedLights, setEditVisuals, disposeModel } from "./roomSceneSetup";
import { normalizeAndPosition, resetModelTransform } from "./roomCharacterRig";
import { applyView, lockControls, unlockControls, TARGET_H } from "./useRoomCamera";
import { EditableId, LightKey } from "./sceneOutline";
import { LightCfg, RoomProp } from "../../shared/room/roomSettings";
import { extraLightId, isExtraLightKey, getLightCfg } from "./sceneOutline";

export function useRoomInteraction(ctx: any) {
  // ── free look API ─────────────────────────────────────────────────────────

  const toggleFreeLook = useCallback(() => {
    const refs = ctx.refsRef.current;
    if (ctx.freeLookRef.current) {
      ctx.freeLookRef.current = false;
      ctx.setFreeLook(false);
      if (refs) {
        lockControls(refs.controls);
        applyView(refs, ctx.settingsRef.current);
      }
    } else {
      // Exit placement mode first if active
      if (ctx.placementModeRef.current) {
        ctx.placementModeRef.current = false;
        ctx.setPlacementMode(false);
        if (refs) {
          refs.proxyKey.visible = false;
          refs.proxyFill.visible = false;
          setEditVisuals(refs, false);
          refs.transformCtl.detach();
        }
        if (ctx.placementKeyHandlerRef.current) {
          window.removeEventListener("keydown", ctx.placementKeyHandlerRef.current);
          ctx.placementKeyHandlerRef.current = null;
        }
        ctx.intensityLabelRef.current?.remove();
        ctx.intensityLabelRef.current = null;
        ctx.setSelectionBoth(null);
      }
      ctx.freeLookRef.current = true;
      ctx.setFreeLook(true);
      if (refs) unlockControls(refs.controls);
    }
  }, []);

  const saveCurrentView = useCallback(() => {
    const refs = ctx.refsRef.current;
    if (!refs) return;
    const pos: [number, number, number] = [refs.camera.position.x, refs.camera.position.y, refs.camera.position.z];
    const target: [number, number, number] = [refs.controls.target.x, refs.controls.target.y, refs.controls.target.z];
    refs.camBase.copy(refs.camera.position);
    refs.tgtBase.copy(refs.controls.target);
    const next = { ...ctx.settingsRef.current, customView: { pos, target } };
    ctx.settingsRef.current = next;
    saveRoomSettings(next);
  }, []);

  const togglePlacementMode = useCallback(() => {
    const refs = ctx.refsRef.current;

    if (ctx.placementModeRef.current) {
      // Exit
      ctx.placementModeRef.current = false;
      ctx.setPlacementMode(false);
      if (refs) {
        saveCurrentView();
        lockControls(refs.controls);
        refs.proxyKey.visible = false;
        refs.proxyFill.visible = false;
        setEditVisuals(refs, false);
        refs.transformCtl.detach();
      }
      if (ctx.placementKeyHandlerRef.current) {
        window.removeEventListener("keydown", ctx.placementKeyHandlerRef.current);
        ctx.placementKeyHandlerRef.current = null;
      }
      ctx.intensityLabelRef.current?.remove();
      ctx.intensityLabelRef.current = null;
      ctx.setSelectionBoth(null);
      // A scale-mode gizmo drag while in placement mode changes model world scale directly,
      // bypassing the settings effect (which is skipped in placement mode) — re-measure so
      // spring chains don't clamp hair to a now-stale rest length.
      const exitedModel = ctx.charGroupRef.current?.children[0];
      if (exitedModel) resetSpringChains(exitedModel, ctx.springChainsRef.current);
    } else {
      // Exit free look first
      if (ctx.freeLookRef.current) {
        ctx.freeLookRef.current = false;
        ctx.setFreeLook(false);
        if (refs) {
          lockControls(refs.controls);
          applyView(refs, ctx.settingsRef.current);
        }
      }

      ctx.placementModeRef.current = true;
      ctx.setPlacementMode(true);

      if (refs) {
        unlockControls(refs.controls);
        refs.proxyKey.position.copy(refs.keyLight.position);
        refs.proxyFill.position.copy(refs.charFill.position);
        refs.proxyKey.visible = true;
        refs.proxyFill.visible = true;
        setEditVisuals(refs, true);
      }

      ctx.axisLockRef.current = null;
      ctx.setAxisLock(null);
      ctx.setGizmoModeState("translate");

      const handler = (e: KeyboardEvent) => {
        const refs = ctx.refsRef.current;
        if (!refs || !ctx.placementModeRef.current) return;
        const tc = refs.transformCtl;
        const sel = ctx.selectionRef.current;
        const lightKey: LightKey | null = sel?.kind === "light" ? sel.key : null;

        // Arrow keys: adjust selected light intensity
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          if (!lightKey) return;
          const cfg = getLightCfg(ctx.settingsRef.current.lights, lightKey);
          if (!cfg) return;
          const delta = e.key === "ArrowRight" ? 0.1 : -0.1;
          const newIntensity = Math.max(0, Math.min(4, cfg.intensity + delta));
          applyLightPatchRef.current(lightKey, { intensity: newIntensity });
          // Show intensity label
          const mount = ctx.mountRef.current;
          if (mount) {
            if (!ctx.intensityLabelRef.current) {
              const el = document.createElement("div");
              Object.assign(el.style, {
                position: "absolute",
                top: "10px",
                right: "14px",
                background: "oklch(0.15 0.03 240 / 0.80)",
                color: "oklch(0.88 0.04 240)",
                fontSize: "11px",
                padding: "3px 9px",
                borderRadius: "5px",
                fontFamily: "var(--font-mono, monospace)",
                letterSpacing: "0.8px",
                pointerEvents: "none",
                zIndex: "8",
                backdropFilter: "blur(4px)",
              });
              mount.appendChild(el);
              ctx.intensityLabelRef.current = el;
            }
            const name =
              lightKey === "key"
                ? "key"
                : lightKey === "charFill"
                  ? "fill"
                  : lightKey === "ambient"
                    ? "ambient"
                    : "extra";
            ctx.intensityLabelRef.current.textContent = `${name} ▸ ${newIntensity.toFixed(1)}`;
          }
          e.preventDefault();
          return;
        }

        switch (e.key.toLowerCase()) {
          case "g":
            setGizmoModeRef.current("translate");
            setAxisConstraintRef.current(null);
            break;
          case "r":
            setGizmoModeRef.current("rotate");
            setAxisConstraintRef.current(null);
            break;
          case "s":
            setGizmoModeRef.current("scale");
            setAxisConstraintRef.current(null);
            break;
          case "x":
            setAxisConstraintRef.current(ctx.axisLockRef.current === "X" ? null : "X");
            break;
          case "y":
            setAxisConstraintRef.current(ctx.axisLockRef.current === "Y" ? null : "Y");
            break;
          case "z":
            setAxisConstraintRef.current(ctx.axisLockRef.current === "Z" ? null : "Z");
            break;
          case "escape":
            if (tc.object) {
              tc.detach();
              ctx.setSelectionBoth(null);
              ctx.intensityLabelRef.current?.remove();
              ctx.intensityLabelRef.current = null;
            } else {
              // Exit placement mode
              ctx.placementModeRef.current = false;
              ctx.setPlacementMode(false);
              saveCurrentView();
              lockControls(refs.controls);
              refs.proxyKey.visible = false;
              refs.proxyFill.visible = false;
              setEditVisuals(refs, false);
              tc.detach();
              if (ctx.placementKeyHandlerRef.current) {
                window.removeEventListener("keydown", ctx.placementKeyHandlerRef.current);
                ctx.placementKeyHandlerRef.current = null;
              }
              ctx.setSelectionBoth(null);
              ctx.intensityLabelRef.current?.remove();
              ctx.intensityLabelRef.current = null;
              const escModel = ctx.charGroupRef.current?.children[0];
              if (escModel) resetSpringChains(escModel, ctx.springChainsRef.current);
            }
            break;
        }
      };

      ctx.placementKeyHandlerRef.current = handler;
      window.addEventListener("keydown", handler);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveCurrentView]);

  const applyCameraPreset = useCallback(
    (id: string): boolean => {
      const preset = ctx.cameraPresetsRef.current.find((item: SceneCameraPreset) => item.id === id);
      const refs = ctx.refsRef.current;
      if (!preset || !refs) return false;
      if (ctx.placementModeRef.current) togglePlacementMode();
      if (ctx.freeLookRef.current) toggleFreeLook();
      const next = {
        ...ctx.settingsRef.current,
        ...placementFromSceneCamera(preset, TARGET_H * ctx.settingsRef.current.scaleMul),
        sceneCameraByScene: {
          ...ctx.settingsRef.current.sceneCameraByScene,
          [ctx.settingsRef.current.sceneFile]: id,
        },
      };
      ctx.settingsRef.current = next;
      saveRoomSettings(next);
      applyView(refs, next);
      return true;
    },
    [togglePlacementMode, toggleFreeLook],
  );

  const bringCharacterToView = useCallback((): boolean => {
    const refs = ctx.refsRef.current;
    if (!refs) return false;
    const position = refs.camera.getWorldPosition(new THREE.Vector3());
    const direction = refs.camera.getWorldDirection(new THREE.Vector3()).normalize();
    const placement = placementFromSceneCamera(
      {
        id: "current",
        name: "current",
        position: position.toArray() as [number, number, number],
        direction: direction.toArray() as [number, number, number],
        fovDeg: refs.camera.fov,
      },
      TARGET_H * ctx.settingsRef.current.scaleMul,
    );
    const next = { ...ctx.settingsRef.current, ...placement };
    ctx.settingsRef.current = next;
    const model = ctx.charGroupRef.current?.children[0];
    if (model) {
      resetModelTransform(model);
      normalizeAndPosition(model, next);
      resetSpringChains(model, ctx.springChainsRef.current);
    }
    applyView(refs, next);
    saveRoomSettings(next);
    return true;
  }, []);

  const setGizmoMode = useCallback((mode: "translate" | "rotate" | "scale") => {
    const tc = ctx.refsRef.current?.transformCtl;
    if (!tc || !ctx.placementModeRef.current) return;
    tc.setMode(mode);
    ctx.setGizmoModeState(mode);
  }, []);

  const setAxisConstraint = useCallback((axis: "X" | "Y" | "Z" | null) => {
    const tc = ctx.refsRef.current?.transformCtl;
    if (!tc || !ctx.placementModeRef.current) return;
    ctx.axisLockRef.current = axis;
    ctx.setAxisLock(axis);
    tc.showX = !axis || axis === "X";
    tc.showY = !axis || axis === "Y";
    tc.showZ = !axis || axis === "Z";
  }, []);
  // Same reasoning as setGizmoModeRef: the placement-mode keydown handler is built inside
  // togglePlacementMode's closure and must not become dependent on setAxisConstraint's
  // identity, so it calls through this ref instead.
  const setAxisConstraintRef = useRef(setAxisConstraint);
  setAxisConstraintRef.current = setAxisConstraint;

  // The props-reload effect is skipped during placement mode, so a panel-driven visibility
  // toggle must flip the live three.js object directly.
  const setPropHidden = useCallback((index: number, hidden: boolean) => {
    const s = ctx.settingsRef.current;
    const nextProps = (s.props ?? []).map((p: RoomProp, i: number) => (i === index ? { ...p, hidden } : p));
    const next = { ...s, props: nextProps };
    ctx.settingsRef.current = next;
    saveRoomSettings(next);

    const propObj = ctx.propsGroupRef.current?.children.find((c: THREE.Object3D) => c.userData.__propIdx === index);
    if (propObj) propObj.visible = !hidden;
  }, []);

  // The "sync lights settings to scene objects" effect bails out early while in placement mode
  // (dragging a light's gizmo would otherwise fight that effect every render). Panel edits made
  // during placement mode must therefore poke the three.js objects directly — this is that
  // direct write path, mirrored into settings so it isn't lost on the next real sync.
  // Same reasoning for the numeric prop/character edits: the props and placement-settings
  // effects don't run during placement mode, so the panel's number fields write the live
  // three.js objects here and mirror the result into settings.
  const applyPropPatch = useCallback((index: number, patch: Partial<RoomProp>) => {
    const s = ctx.settingsRef.current;
    const next = {
      ...s,
      props: (s.props ?? []).map((p: RoomProp, i: number) => (i === index ? { ...p, ...patch } : p)),
    };
    ctx.settingsRef.current = next;
    saveRoomSettings(next);
    const obj = ctx.propsGroupRef.current?.children.find((c: THREE.Object3D) => c.userData.__propIdx === index);
    if (!obj) return;
    if (patch.pos) obj.position.set(...patch.pos);
    if (patch.rot) obj.rotation.set(...patch.rot);
    if (patch.scale !== undefined) obj.scale.setScalar(patch.scale);
  }, []);

  const removeProp = useCallback(
    (index: number) => {
      const refs = ctx.refsRef.current;
      const group = ctx.propsGroupRef.current;
      const s = ctx.settingsRef.current;
      const next = {
        ...s,
        props: (s.props ?? []).filter((_: RoomProp, i: number) => i !== index),
      };
      ctx.settingsRef.current = next;
      saveRoomSettings(next);
      if (!group) return;
      const obj = group.children.find((c: THREE.Object3D) => c.userData.__propIdx === index);
      if (obj) {
        if (refs?.transformCtl.object === obj) refs.transformCtl.detach();
        group.remove(obj);
        disposeModel(obj);
      }
      // Objects after the removed one shift down so __propIdx keeps matching settings.props.
      group.children.forEach((c: THREE.Object3D) => {
        const i = c.userData.__propIdx as number | undefined;
        if (i !== undefined && i > index) c.userData.__propIdx = i - 1;
      });
      const sel = ctx.selectionRef.current;
      if (sel?.kind === "prop") {
        if (sel.index === index) ctx.setSelectionBoth(null);
        else if (sel.index > index) ctx.setSelectionBoth({ kind: "prop", index: sel.index - 1 });
      }
    },
    [ctx.setSelectionBoth],
  );

  const applyCharacterPatch = useCallback((patch: { yawDeg?: number; scaleMul?: number }) => {
    const s = ctx.settingsRef.current;
    const next = { ...s, ...patch };
    ctx.settingsRef.current = next;
    saveRoomSettings(next);
    const model = ctx.charGroupRef.current?.children[0];
    if (!model) return;
    if (patch.yawDeg !== undefined) model.rotation.y = THREE.MathUtils.degToRad(patch.yawDeg);
    if (patch.scaleMul !== undefined) model.scale.setScalar(ctx.charBaseScaleRef.current * patch.scaleMul);
  }, []);

  // Applies a whole new settings object that changes lights/grade at once (look presets). The
  // lights effect is skipped in placement mode, so push the result onto the scene directly.
  const applyLookSettings = useCallback(
    (next: RoomSettings) => {
      ctx.settingsRef.current = next;
      saveRoomSettings(next);
      const refs = ctx.refsRef.current;
      if (!refs) return;
      syncFixedLights(refs, next.lights, ctx.glbSceneLightsRef.current);
      refs.extraRig.sync(next.lights.extra, {
        shadows: next.lights.shadows,
        writePos: true,
      });
      ctx.applyShadowsRef.current?.();
      refs.transformCtl.detach();
      ctx.setSelectionBoth(null);
    },
    [ctx.setSelectionBoth],
  );

  const applyLightPatch = useCallback((key: LightKey, patch: Partial<LightCfg>) => {
    const refs = ctx.refsRef.current;
    const s = ctx.settingsRef.current;
    if (!getLightCfg(s.lights, key)) return;
    const lights = isExtraLightKey(key)
      ? {
          ...s.lights,
          extra: s.lights.extra.map((e: RoomSettings["lights"]["extra"][number]) =>
            e.id === extraLightId(key) ? { ...e, ...patch } : e,
          ),
        }
      : { ...s.lights, [key]: { ...s.lights[key], ...patch } };
    const next = { ...s, lights };
    ctx.settingsRef.current = next;
    saveRoomSettings(next);
    if (!refs) return;

    let light: THREE.Light | null;
    let proxy: THREE.Mesh | null = null;
    if (isExtraLightKey(key)) {
      light = refs.extraRig.getLight(extraLightId(key));
      proxy = refs.extraRig.getProxy(extraLightId(key));
    } else {
      light = key === "ambient" ? refs.sceneAmbient : key === "key" ? refs.keyLight : refs.charFill;
      proxy = key === "key" ? refs.proxyKey : key === "charFill" ? refs.proxyFill : null;
    }
    if (!light) return;
    if (patch.on !== undefined) light.visible = patch.on;
    if (patch.color !== undefined) light.color.set(patch.color);
    if (patch.intensity !== undefined) light.intensity = patch.intensity;
    if (patch.pos !== undefined && key !== "ambient") {
      light.position.set(...patch.pos);
      proxy?.position.set(...patch.pos);
    }
  }, []);
  // The placement-mode keydown handler is built inside togglePlacementMode's closure (it needs
  // per-session axis-lock state), so it can't call the hook-level setGizmoMode directly without
  // becoming a dependency that would force togglePlacementMode to be redefined on every render.
  // Routing the call through a ref keeps the G/R/S implementation single-sourced in setGizmoMode
  // without adding that dependency.
  const applyLightPatchRef = useRef(applyLightPatch);
  applyLightPatchRef.current = applyLightPatch;
  const setGizmoModeRef = useRef(setGizmoMode);
  setGizmoModeRef.current = setGizmoMode;

  const selectById = useCallback(
    (id: EditableId | null): boolean => {
      const refs = ctx.refsRef.current;
      if (!refs || !ctx.placementModeRef.current) return false;

      if (id === null) {
        refs.transformCtl.detach();
        ctx.setSelectionBoth(null);
        return false;
      }

      switch (id.kind) {
        case "light": {
          if (id.key === "ambient") {
            // No position to attach a gizmo to — ctx.selection updates, but there's nothing to drag.
            ctx.setSelectionBoth(id);
            return false;
          }
          const proxy = isExtraLightKey(id.key)
            ? refs.extraRig.getProxy(extraLightId(id.key))
            : id.key === "key"
              ? refs.proxyKey
              : refs.proxyFill;
          ctx.setSelectionBoth(id);
          if (!proxy) return false;
          refs.transformCtl.attach(proxy);
          return true;
        }
        case "prop": {
          const propObj = ctx.propsGroupRef.current?.children.find(
            (c: THREE.Object3D) => c.userData.__propIdx === id.index,
          );
          if (!propObj) {
            ctx.setSelectionBoth(id);
            return false;
          }
          ctx.setSelectionBoth(id);
          refs.transformCtl.attach(propObj);
          return true;
        }
        case "character": {
          const model = ctx.charGroupRef.current?.children[0];
          if (!model) {
            ctx.setSelectionBoth(id);
            return false;
          }
          ctx.setSelectionBoth(id);
          refs.transformCtl.attach(model);
          return true;
        }
        case "scene":
          // The scene root isn't individually placeable.
          ctx.setSelectionBoth(id);
          return false;
      }
    },
    [ctx.setSelectionBoth],
  );
  return {
    applyCameraPreset,
    applyCharacterPatch,
    applyLightPatch,
    applyLookSettings,
    applyPropPatch,
    bringCharacterToView,
    removeProp,
    saveCurrentView,
    selectById,
    setAxisConstraint,
    setGizmoMode,
    setPropHidden,
    toggleFreeLook,
    togglePlacementMode,
  };
}
