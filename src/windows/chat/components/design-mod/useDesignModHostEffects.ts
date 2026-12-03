import { useEffect, type Dispatch, type SetStateAction } from "react";
import { runtimeDiagnostics } from "../../../../shared/runtimeDiagnostics";
import {
  clearDesignMounts,
  setDesignMount,
  setDesignRuntimeActive,
  subscribeDesignMounts,
} from "../../../../shared/design-mod/mounts";
import { DESIGN_COMPONENT_IDS, type DesignComponentId } from "../../../../shared/design-mod/contract";
import { publishDesignModDiagnostics } from "../../../../shared/design-mod/diagnostics";
import { listDesignMods, getSelectedDesignModId, restoreDefaultDesign } from "../../../../shared/design-mod/runtime";
import type { DesignRuntimeCoordinator } from "../../../../shared/design-mod/coordinator";
import { viewportStore, listenNativeWindowMotion } from "../../../../shared/design-mod/signals";
import type { DesignModDiagnostic, DesignModRecord } from "../../../../shared/design-mod/types";
import { getDesignModHostLayoutState, type DesignModHostPhase } from "../../../../shared/design-mod/hostLayout";
import type { SidebarPresenters } from "../../../../shared/design-mod/presenters";
import { GeometryRegistry } from "../../../../shared/design-mod/geometry";
import { EdgeObserverRegistry } from "../../../../shared/design-mod/edge";
import { ComponentAttachmentRegistry } from "../../../../shared/design-mod/components";
import type { DesignSatelliteBridge, DesignSatelliteDiagnostic } from "../../../../shared/design-mod/satellite";
import type { DesignModHostNavigation } from "./hostTypes";

export type MutableRef<T> = { current: T };

export interface SatellitePayloadSnapshot {
  generation: number;
  modId: string;
  sequence: number;
  state: unknown;
  chat: unknown;
  navigation: unknown;
  presenters: { status: unknown; flow: unknown };
}

interface BaseEffectsContext {
  presenters: SidebarPresenters;
  runtimePaused: boolean;
  edgeObserversRef: MutableRef<EdgeObserverRegistry | null>;
  satelliteBridgeRef: MutableRef<DesignSatelliteBridge | null>;
  isCovered: boolean;
  dreamActive: boolean;
  navigation: DesignModHostNavigation;
  navigationSnapshotRef: MutableRef<DesignModHostNavigation>;
  navigationListenersRef: MutableRef<Set<() => void>>;
  setRecords: Dispatch<SetStateAction<DesignModRecord[]>>;
  setAttached: Dispatch<SetStateAction<DesignComponentId[]>>;
  attachmentsRef: MutableRef<ComponentAttachmentRegistry>;
}

export function useDesignModHostBaseEffects({
  presenters,
  runtimePaused,
  edgeObserversRef,
  satelliteBridgeRef,
  isCovered,
  dreamActive,
  navigation,
  navigationSnapshotRef,
  navigationListenersRef,
  setRecords,
  setAttached,
  attachmentsRef,
}: BaseEffectsContext) {
  useEffect(() => {
    presenters.setPaused(runtimePaused);
    edgeObserversRef.current?.setPaused(runtimePaused);
    void satelliteBridgeRef.current?.api
      .setVisible(!runtimePaused)
      .catch((error) => console.warn("[design-satellite] 可见性同步失败:", error));
    return () => presenters.setPaused(true);
  }, [presenters, runtimePaused, edgeObserversRef, satelliteBridgeRef]);

  useEffect(() => {
    const syncSatelliteVisibility = () => {
      void satelliteBridgeRef.current?.api
        .setVisible(!document.hidden && !isCovered && !dreamActive)
        .catch((error) => console.warn("[design-satellite] 页面可见性同步失败:", error));
    };
    document.addEventListener("visibilitychange", syncSatelliteVisibility);
    syncSatelliteVisibility();
    return () => document.removeEventListener("visibilitychange", syncSatelliteVisibility);
  }, [isCovered, dreamActive, satelliteBridgeRef]);

  useEffect(() => {
    navigationSnapshotRef.current = navigation;
    navigationListenersRef.current.forEach((listener) => listener());
  }, [navigation, navigationSnapshotRef, navigationListenersRef]);

  useEffect(() => {
    let mounted = true;
    void listDesignMods()
      .then((values) => {
        if (mounted) {
          setRecords(values);
          publishDesignModDiagnostics({ available: values });
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [setRecords]);

  useEffect(() => {
    const unlisten = subscribeDesignMounts(() => setAttached(attachmentsRef.current.list()));
    return unlisten;
  }, [attachmentsRef, setAttached]);
}

interface RuntimeCleanupContext {
  satelliteBridgeRef: MutableRef<DesignSatelliteBridge | null>;
  satellitePayloadRef: MutableRef<SatellitePayloadSnapshot | null>;
  setSurfaceDiagnostics: Dispatch<SetStateAction<DesignSatelliteDiagnostic[]>>;
  coordinator: DesignRuntimeCoordinator;
  attachmentsRef: MutableRef<ComponentAttachmentRegistry>;
  setAttached: Dispatch<SetStateAction<DesignComponentId[]>>;
  setActive: Dispatch<SetStateAction<boolean>>;
  blobRevokeRef: MutableRef<(() => void) | null>;
  styleRef: MutableRef<HTMLStyleElement | null>;
  underlayRef: MutableRef<HTMLDivElement | null>;
  componentLayerRef: MutableRef<HTMLDivElement | null>;
  overlayRef: MutableRef<HTMLDivElement | null>;
}

export async function cleanupDesignModRuntime({
  satelliteBridgeRef,
  satellitePayloadRef,
  setSurfaceDiagnostics,
  coordinator,
  attachmentsRef,
  setAttached,
  setActive,
  blobRevokeRef,
  styleRef,
  underlayRef,
  componentLayerRef,
  overlayRef,
}: RuntimeCleanupContext) {
  const satelliteBridge = satelliteBridgeRef.current;
  satelliteBridgeRef.current = null;
  satellitePayloadRef.current = null;
  if (satelliteBridge) {
    const release = () => {
      void satelliteBridge.api
        .destroy()
        .catch((error) => console.warn("[design-satellite] satellite destroy failed", error));
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(release);
    else release();
  }
  setSurfaceDiagnostics([]);
  coordinator.cleanup();
  attachmentsRef.current.clear();
  for (const id of DESIGN_COMPONENT_IDS) setDesignMount(id, null);
  setAttached([]);
  setActive(false);
  setDesignRuntimeActive(false);
  blobRevokeRef.current?.();
  blobRevokeRef.current = null;
  styleRef.current?.remove();
  styleRef.current = null;
  underlayRef.current?.replaceChildren();
  componentLayerRef.current?.replaceChildren();
  overlayRef.current?.replaceChildren();
  restoreDefaultDesign();
}

interface PostActivationEffectsContext {
  coordinator: DesignRuntimeCoordinator;
  cleanupRuntime: () => Promise<void>;
  activate: (id: string) => Promise<void>;
  activateRef: MutableRef<(id: string) => Promise<void>>;
  records: DesignModRecord[];
  setRecords: Dispatch<SetStateAction<DesignModRecord[]>>;
  runtimePaused: boolean;
  selectedId: string;
  active: boolean;
  geometryRef: MutableRef<GeometryRegistry>;
  satelliteBridgeRef: MutableRef<DesignSatelliteBridge | null>;
  setFps: Dispatch<SetStateAction<number>>;
  diagnostic: DesignModDiagnostic;
  attached: DesignComponentId[];
  fps: number;
  surfaceDiagnostics: DesignSatelliteDiagnostic[];
  hostPhase: DesignModHostPhase;
  hostLayout: Pick<ReturnType<typeof getDesignModHostLayoutState>, "defaultShellVisible" | "modLayerVisible">;
  recoveryOpen: boolean;
  presenters: SidebarPresenters;
}

export function useDesignModHostPostActivationEffects({
  coordinator,
  cleanupRuntime,
  activate,
  activateRef,
  records,
  setRecords,
  runtimePaused,
  selectedId,
  active,
  geometryRef,
  satelliteBridgeRef,
  setFps,
  diagnostic,
  attached,
  fps,
  surfaceDiagnostics,
  hostPhase,
  hostLayout,
  recoveryOpen,
  presenters,
}: PostActivationEffectsContext) {
  useEffect(() => {
    // React StrictMode runs effect cleanup/setup once during development. The
    // cleanup must not leave the async activation path permanently marked as
    // unmounted, otherwise portal mounts move into the hidden layer while the
    // host never switches to active.
    coordinator.mount();
    return () => {
      coordinator.unmount();
      void cleanupRuntime();
      clearDesignMounts();
    };
  }, [coordinator, cleanupRuntime]);

  useEffect(() => {
    activateRef.current = activate;
  }, [activate, activateRef]);

  useEffect(() => {
    if (!records.length) return;
    void activateRef.current(getSelectedDesignModId());
    const listener = (event: Event) => {
      const key = (event as CustomEvent<{ key: string }>).detail?.key;
      if (key === "chat.designMod") void activateRef.current(getSelectedDesignModId());
      if (key === "chat.designMod.refresh") {
        void listDesignMods(true)
          .then((values) => {
            setRecords(values);
            publishDesignModDiagnostics({ available: values });
            void activateRef.current(getSelectedDesignModId());
          })
          .catch(() => {});
      }
    };
    window.addEventListener("emerald-ui-pref-change", listener);
    return () => window.removeEventListener("emerald-ui-pref-change", listener);
  }, [records.length, setRecords, activateRef]);

  useEffect(() => {
    if (runtimePaused || selectedId === "builtin-default" || !satelliteBridgeRef.current) return;
    let frame = 0;
    let frames = 0;
    let startedAt = performance.now();
    let previousFrameAt = startedAt;
    const tick = (now: number) => {
      frames += 1;
      runtimeDiagnostics.recordFrame(now - previousFrameAt);
      previousFrameAt = now;
      geometryRef.current.flush();
      if (now - startedAt >= 1000) {
        setFps(Math.round((frames * 1000) / (now - startedAt)));
        frames = 0;
        startedAt = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const abort = new AbortController();
    void listenNativeWindowMotion(abort.signal).catch(() => {});
    return () => {
      cancelAnimationFrame(frame);
      abort.abort();
    };
  }, [runtimePaused, selectedId, active, geometryRef, satelliteBridgeRef, setFps]);

  useEffect(() => {
    publishDesignModDiagnostics({
      diagnostic,
      attached,
      fps,
      activeSubscriptions: coordinator.ledger.size(),
      surfaces: surfaceDiagnostics,
      snapshotMetrics: satelliteBridgeRef.current?.api.getMetrics(),
      runtime: runtimeDiagnostics.snapshot(),
    });
  }, [attached, diagnostic, fps, surfaceDiagnostics, coordinator, satelliteBridgeRef]);

  useEffect(() => {
    const publishHostDiagnostics = () => {
      const viewport = viewportStore.get();
      publishDesignModDiagnostics({
        host: {
          phase: hostPhase,
          defaultShellVisible: hostLayout.defaultShellVisible,
          modLayerVisible: hostLayout.modLayerVisible,
          attached,
          viewport: {
            width: viewport.width,
            height: viewport.height,
            devicePixelRatio: viewport.devicePixelRatio,
          },
          recoveryEntry: {
            visible: true,
            open: recoveryOpen,
            canOpenPreferences: true,
            canRestoreDefault: true,
          },
        },
      });
    };
    publishHostDiagnostics();
    const unsubscribe = viewportStore.subscribe(publishHostDiagnostics);
    return () => {
      unsubscribe();
    };
  }, [attached, hostLayout.defaultShellVisible, hostLayout.modLayerVisible, hostPhase, recoveryOpen]);

  useEffect(() => {
    const publishPresenterDiagnostics = () => publishDesignModDiagnostics({ presenters: presenters.getDiagnostics() });
    publishPresenterDiagnostics();
    return presenters.subscribeDiagnostics(publishPresenterDiagnostics);
  }, [presenters]);
}
