import { useCallback, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "../../../shared/i18n";
import { getCurrentThemeId, getDayNight, subscribe as subscribeTheme } from "../../../shared/theme/registry";
import { chatSessionMetrics } from "../../../shared/design-mod/metrics";
import { GeometryRegistry, geometryFromRect } from "../../../shared/design-mod/geometry";
import { edgeGeometry, EdgeObserverRegistry } from "../../../shared/design-mod/edge";
import { SceneScheduler } from "../../../shared/design-mod/scene";
import { nativeMotionStore, pointerStore, viewportStore } from "../../../shared/design-mod/signals";
import type { DesignComponentId } from "../../../shared/design-mod/contract";
import {
  applyDesignModPackage,
  designModReadApi,
  formatDiagnostic,
  getSelectedDesignModId,
  importDesignMod,
  loadDesignModPackage,
  type ActivationContext,
} from "../../../shared/design-mod/runtime";
import {
  ComponentAttachmentRegistry,
  type DesignCapability,
  type DesignCompositionMode,
} from "../../../shared/design-mod/components";
import { publishDesignModDiagnostics } from "../../../shared/design-mod/diagnostics";
import { setDesignMount, setDesignRuntimeActive } from "../../../shared/design-mod/mounts";
import type { SidebarPresenters } from "../../../shared/design-mod/presenters";
import { selectPresenterSnapshot } from "../../../shared/design-mod/presenters/selector";
import { getDesignModHostLayoutState } from "../../../shared/design-mod/hostLayout";
import type { DesignModDiagnostic, DesignModRecord, DesignSurface } from "../../../shared/design-mod/types";
import { DesignModPresentation } from "./design-mod/DesignModPresentation";
import {
  useDesignModGeometryInvalidation,
  useDesignModHostWindowSignals,
  type NativeMainSnapshot,
} from "./design-mod/useDesignModHostWindowSignals";
import {
  DesignSatelliteBridge,
  cropSatellitePresenterSnapshot,
  type DesignSatelliteBounds,
  type DesignSatelliteCommand,
  type DesignSatelliteDiagnostic,
} from "../../../shared/design-mod/satellite";
import { canReuseSatellitePayload } from "../../../shared/design-mod/satellitePayload";
import { TransformController } from "../../../shared/design-mod/transform";
import { DesignRuntimeCoordinator } from "../../../shared/design-mod/coordinator";
import {
  cleanupDesignModRuntime,
  useDesignModHostBaseEffects,
  useDesignModHostPostActivationEffects,
  type SatellitePayloadSnapshot,
} from "./design-mod/useDesignModHostEffects";
import { getDesignModHostPhase, type DesignModHostProps } from "./design-mod/hostTypes";

export function DesignModHost({
  nativePage = false,
  engine,
  presenters,
  isCovered,
  dreamActive,
  navigation,
  commands,
  renderSidebar,
  renderChat,
  children,
}: DesignModHostProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState(getSelectedDesignModId);
  const [diagnostic, setDiagnostic] = useState<DesignModDiagnostic>(formatDiagnostic("idle", "builtin-default"));
  const [records, setRecords] = useState<DesignModRecord[]>([]);
  const [attached, setAttached] = useState<DesignComponentId[]>([]);
  const [surfaceDiagnostics, setSurfaceDiagnostics] = useState<DesignSatelliteDiagnostic[]>([]);
  const [active, setActive] = useState(false);
  const [fps, setFps] = useState(0);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [coordinator] = useState(() => new DesignRuntimeCoordinator());
  const attachmentsRef = useRef(new ComponentAttachmentRegistry());
  const geometryRef = useRef(new GeometryRegistry());
  const edgeObserversRef = useRef<EdgeObserverRegistry | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const underlayRef = useRef<HTMLDivElement>(null);
  const componentLayerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef<HTMLStyleElement | null>(null);
  const blobRevokeRef = useRef<(() => void) | null>(null);
  const satelliteBridgeRef = useRef<DesignSatelliteBridge | null>(null);
  const navigationSnapshotRef = useRef(navigation);
  const navigationListenersRef = useRef(new Set<() => void>());
  const nativeSnapshotRef = useRef<NativeMainSnapshot | null>(null);
  const nativeSnapshotInFlightRef = useRef<Promise<NativeMainSnapshot> | null>(null);
  const satellitePayloadRef = useRef<SatellitePayloadSnapshot | null>(null);
  const runtimePaused = isCovered || dreamActive || document.hidden;
  useDesignModHostWindowSignals(isCovered, runtimePaused, nativeSnapshotRef);
  useDesignModGeometryInvalidation(geometryRef);

  const hostPhase = getDesignModHostPhase(selectedId, active, diagnostic.phase);
  const hostLayout = getDesignModHostLayoutState(hostPhase, nativePage);

  useDesignModHostBaseEffects({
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
  });

  const cleanupRuntime = useCallback(
    () =>
      cleanupDesignModRuntime({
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
      }),
    [coordinator],
  );

  const activate = useCallback(
    async (requestedId: string) => {
      const isCurrentRequest = coordinator.beginActivation();
      const requestId = coordinator.activeRequest;
      await cleanupRuntime();
      if (!isCurrentRequest()) return;
      setSelectedId(requestedId);
      if (requestedId === "builtin-default") {
        setDiagnostic(formatDiagnostic("idle", t("designMod.default")));
        publishDesignModDiagnostics({
          manifest: null,
          diagnostic: formatDiagnostic("idle", "builtin-default"),
          attached: [],
          nativeCapabilities: [],
        });
        return;
      }
      const record = records.find((candidate) => candidate.manifest.id === requestedId);
      if (!record) {
        const next = formatDiagnostic("error", t("designMod.fallback"), `找不到 ${requestedId}`);
        setDiagnostic(next);
        publishDesignModDiagnostics({ diagnostic: next });
        return;
      }
      const phase = formatDiagnostic("loading", t("designMod.loading"));
      setDiagnostic(phase);
      publishDesignModDiagnostics({
        manifest: record.manifest,
        diagnostic: phase,
        nativeCapabilities: record.nativeSurfaceAvailability ?? [],
      });
      try {
        const pkg = await loadDesignModPackage(record);
        if (!isCurrentRequest()) return;
        applyDesignModPackage(pkg);
        if (pkg.styleText) {
          const style = document.createElement("style");
          style.dataset.designModStyle = pkg.manifest.id;
          style.textContent = pkg.styleText;
          document.head.appendChild(style);
          styleRef.current = style;
        }
        const imported = importDesignMod(pkg.entrySource);
        let module: { activate?: unknown };
        try {
          module = await imported.modulePromise;
        } catch (error) {
          imported.revoke();
          throw error;
        }
        if (!isCurrentRequest()) {
          imported.revoke();
          return;
        }
        blobRevokeRef.current = imported.revoke;
        if (typeof module.activate !== "function") throw new Error("entry.js 必须导出 activate(host)");
        const phaseActivating = formatDiagnostic("activating", t("designMod.activating"));
        setDiagnostic(phaseActivating);
        publishDesignModDiagnostics({ diagnostic: phaseActivating });
        const surface: DesignSurface = "main";
        const componentLayer = componentLayerRef.current;
        const underlay = underlayRef.current;
        const overlay = overlayRef.current;
        if (!componentLayer || !underlay || !overlay) throw new Error("设计舞台尚未就绪");
        const satelliteBridge =
          pkg.nativeSurfacePackages.length > 0
            ? new DesignSatelliteBridge(
                pkg.manifest.id,
                requestId,
                pkg.nativeSurfacePackages,
                async (surfaceId, sequence, descriptor) => {
                  const currentWindow = getCurrentWindow();
                  if (!nativeSnapshotRef.current && !nativeSnapshotInFlightRef.current) {
                    nativeSnapshotInFlightRef.current = Promise.all([
                      currentWindow.outerPosition().catch(() => ({ x: 0, y: 0 })),
                      currentWindow.outerSize().catch(() => ({
                        width: Math.round(window.innerWidth * (window.devicePixelRatio || 1)),
                        height: Math.round(window.innerHeight * (window.devicePixelRatio || 1)),
                      })),
                      currentWindow.scaleFactor().catch(() => window.devicePixelRatio || 1),
                      currentWindow.isVisible().catch(() => !document.hidden),
                      currentWindow.isFocused().catch(() => document.hasFocus()),
                      currentWindow.isMaximized().catch(() => false),
                    ])
                      .then(([position, size, dpi, visible, focused, maximized]) => {
                        const snapshot = {
                          position,
                          size,
                          dpi,
                          visible,
                          focused,
                          maximized,
                        };
                        nativeSnapshotRef.current = snapshot;
                        return snapshot;
                      })
                      .finally(() => {
                        nativeSnapshotInFlightRef.current = null;
                      });
                  }
                  const native = nativeSnapshotRef.current ?? (await nativeSnapshotInFlightRef.current!);
                  const payloadKey = {
                    generation: requestId,
                    modId: pkg.manifest.id,
                    sequence,
                  };
                  if (!canReuseSatellitePayload(satellitePayloadRef.current, payloadKey)) {
                    satellitePayloadRef.current = {
                      generation: requestId,
                      modId: pkg.manifest.id,
                      sequence,
                      state: cropSatellitePresenterSnapshot(engine.get()),
                      chat: cropSatellitePresenterSnapshot(chatSessionMetrics.get()),
                      navigation: cropSatellitePresenterSnapshot(navigationSnapshotRef.current),
                      presenters: {
                        status: cropSatellitePresenterSnapshot(presenters.status.get()),
                        flow: cropSatellitePresenterSnapshot(presenters.flow.get()),
                      },
                    };
                  }
                  const payload = satellitePayloadRef.current;
                  if (!payload) throw new Error("设计卫星快照尚未生成");
                  geometryRef.current.flush();
                  const mainBounds: DesignSatelliteBounds = {
                    x: native.position.x,
                    y: native.position.y,
                    width: native.size.width,
                    height: native.size.height,
                    dpi: native.dpi,
                  };
                  const anchors = Object.fromEntries(
                    attachmentsRef.current.list().map((id) => {
                      const geometry = geometryRef.current.get(id);
                      if (!geometry) return [id, { x: 0, y: 0, width: 0, height: 0, visible: false }];
                      return [
                        id,
                        {
                          x: mainBounds.x + Math.round(geometry.rect.left * native.dpi),
                          y: mainBounds.y + Math.round(geometry.rect.top * native.dpi),
                          width: Math.round(geometry.rect.width * native.dpi),
                          height: Math.round(geometry.rect.height * native.dpi),
                          visible: geometry.visible,
                        },
                      ];
                    }),
                  );
                  return {
                    schemaVersion: 1 as const,
                    sequence,
                    generation: requestId,
                    modId: pkg.manifest.id,
                    surfaceId,
                    surface: {
                      bounds: descriptor?.bounds ?? mainBounds,
                      contentRect: descriptor?.content_rect ?? mainBounds,
                    },
                    updatedAt: Date.now(),
                    main: {
                      bounds: mainBounds,
                      visible: native.visible,
                      focused: native.focused,
                      maximized: native.maximized,
                    },
                    nativeWindow: nativeMotionStore.get(),
                    window: {
                      visible: native.visible,
                      focused: native.focused,
                      covered: isCovered,
                      paused: runtimePaused,
                    },
                    pointer: pointerStore.get(),
                    theme: { id: getCurrentThemeId(), ...getDayNight() },
                    state: payload.state,
                    chat: payload.chat,
                    navigation: payload.navigation,
                    presenters: payload.presenters,
                    anchors,
                  };
                },
                async (command: DesignSatelliteCommand) => {
                  const params =
                    command.params && typeof command.params === "object"
                      ? (command.params as Record<string, unknown>)
                      : {};
                  switch (command.command) {
                    case "closeSidebar":
                      commands.closeSidebar();
                      break;
                    case "setSidebarTab":
                      commands.setSidebarTab(String(params.tab ?? "flow"));
                      break;
                    case "openPreferences":
                      commands.openPrefs();
                      break;
                    case "restoreDefaultDesign":
                      commands.restoreDefault();
                      break;
                    case "retryMood":
                      presenters.status.commands.retryMood();
                      break;
                    case "retryActivity":
                      presenters.status.commands.retryActivity();
                      break;
                    case "retrySensor":
                      presenters.status.commands.retrySensor();
                      break;
                    case "refreshFlow":
                      presenters.flow.commands.refresh();
                      break;
                    case "refreshGarden":
                      presenters.garden.commands.refresh();
                      break;
                    case "refreshDiary":
                      presenters.diary.commands.refresh();
                      break;
                    case "selectDiaryCharacter":
                      presenters.diary.commands.selectCharacter(String(params.characterId ?? ""));
                      break;
                    case "openDiaryEntry":
                      await presenters.diary.commands.openEntry(String(params.entryId ?? ""));
                      break;
                    default:
                      throw new Error(`未注册的设计卫星命令: ${command.command}`);
                  }
                },
                !runtimePaused,
              )
            : null;
        satelliteBridgeRef.current = satelliteBridge;
        if (satelliteBridge) {
          const unsubscribe = satelliteBridge.api.subscribe(() =>
            setSurfaceDiagnostics([...satelliteBridge.api.get()]),
          );
          coordinator.ledger.add(unsubscribe);
          await satelliteBridge.start();
          if (!isCurrentRequest()) return;
          setSurfaceDiagnostics([...satelliteBridge.api.get()]);
          await satelliteBridge.api.setVisible(!runtimePaused);
          if (!isCurrentRequest()) return;
        }
        const geometryCleanups = new Map<DesignComponentId, () => void>();
        const edgeObservers = new EdgeObserverRegistry();
        edgeObservers.setPaused(runtimePaused);
        edgeObserversRef.current = edgeObservers;
        let pageVersion = 0;
        let pageKey = "";
        const pageEdge = () => {
          const viewport = viewportStore.get();
          const nextKey = `${viewport.width}:${viewport.height}:${viewport.visible}`;
          if (nextKey !== pageKey) {
            pageKey = nextKey;
            pageVersion += 1;
          }
          return edgeGeometry(
            "page",
            geometryFromRect(
              {
                x: 0,
                y: 0,
                top: 0,
                left: 0,
                width: viewport.width,
                height: viewport.height,
                right: viewport.width,
                bottom: viewport.height,
              },
              viewport.visible,
              pageVersion,
            ),
            viewport.devicePixelRatio,
          );
        };
        const publishGeometry = () => {
          const changed = geometryRef.current.flush();
          changed.forEach((id) => {
            const snapshot = geometryRef.current.get(id);
            if (snapshot) edgeObservers.publish(edgeGeometry(id, snapshot, viewportStore.get().devicePixelRatio));
          });
          edgeObservers.publish(pageEdge());
          scene.schedule();
          return changed;
        };
        const scene = new SceneScheduler({
          viewport: () => viewportStore.get(),
          component: (id) => geometryRef.current.get(id),
        });
        coordinator.ledger.add(() => scene.dispose());
        coordinator.ledger.add(geometryRef.current.subscribeDirty(publishGeometry));
        coordinator.ledger.add(
          viewportStore.subscribe(() => {
            edgeObservers.publish(pageEdge());
            scene.schedule();
          }),
        );
        coordinator.ledger.add(() => {
          if (edgeObserversRef.current === edgeObservers) edgeObserversRef.current = null;
        });
        const componentApi = {
          setComposition: (capability: DesignCapability, mode: DesignCompositionMode) =>
            attachmentsRef.current.setComposition(capability, mode),
          getComposition: (capability: DesignCapability) => attachmentsRef.current.getComposition(capability),
          attach: (id: DesignComponentId, mount: HTMLElement) => {
            const attachment = attachmentsRef.current.attach(id, mount);
            setDesignMount(id, mount);
            const unregisterGeometry = geometryRef.current.register(id, mount);
            const removeGeometryLedger = coordinator.ledger.add(unregisterGeometry);
            geometryCleanups.set(id, () => {
              unregisterGeometry();
              removeGeometryLedger();
            });
            publishGeometry();
            setAttached(attachmentsRef.current.list());
            return attachment;
          },
          detach: (id: DesignComponentId) => {
            const didDetach = attachmentsRef.current.detach(id);
            if (didDetach) {
              geometryCleanups.get(id)?.();
              geometryCleanups.delete(id);
              setDesignMount(id, null);
              publishGeometry();
              setAttached(attachmentsRef.current.list());
            }
            return didDetach;
          },
          list: () => attachmentsRef.current.list(),
        };
        const presenterApi = (
          presenter: SidebarPresenters[keyof Pick<SidebarPresenters, "status" | "flow" | "garden" | "diary">],
          name: string,
        ) => ({
          schemaVersion: presenter.schemaVersion,
          get: () => presenter.get(),
          subscribe: (listener: () => void) => {
            const unsubscribe = presenter.subscribe(listener);
            let active = true;
            const remove = coordinator.ledger.add(() => {
              if (active) {
                active = false;
                unsubscribe();
              }
            });
            return () => {
              if (!active) return;
              active = false;
              unsubscribe();
              remove();
            };
          },
          select: <T,>(
            selector: (snapshot: any) => T,
            listener: () => void,
            equal?: (first: T, second: T) => boolean,
          ) =>
            selectPresenterSnapshot(
              () => presenter.get(),
              presenter.subscribe.bind(presenter),
              selector,
              listener,
              equal,
            ),
          commands: presenter.commands,
          acquire: (consumerId: string) => {
            const release = presenter.acquire(`mod:${pkg.manifest.id}:${name}:${consumerId}`);
            let active = true;
            const remove = coordinator.ledger.add(() => {
              if (active) {
                active = false;
                release();
              }
            });
            return () => {
              if (!active) return;
              active = false;
              release();
              remove();
            };
          },
          getDiagnostics: () => presenter.getDiagnostics(),
          subscribeDiagnostics: (listener: () => void) => presenter.subscribeDiagnostics(listener),
          setPaused: (paused: boolean) => presenter.setPaused(paused),
        });
        const signals = {
          state: {
            get: () => engine.get(),
            subscribe: engine.subscribe.bind(engine),
          },
          chat: {
            get: chatSessionMetrics.get,
            subscribe: chatSessionMetrics.subscribe,
          },
          navigation: {
            get: () => navigationSnapshotRef.current,
            subscribe: (listener: () => void) => {
              navigationListenersRef.current.add(listener);
              return () => navigationListenersRef.current.delete(listener);
            },
          },
          theme: {
            get: () => ({
              id: getCurrentThemeId(),
              ...getDayNight(),
              tokens: Object.fromEntries(
                Array.from({ length: document.documentElement.style.length }, (_, i) => {
                  const key = document.documentElement.style.item(i);
                  return [key, document.documentElement.style.getPropertyValue(key)];
                }),
              ),
            }),
            subscribe: subscribeTheme,
          },
          viewport: {
            get: viewportStore.get,
            subscribe: viewportStore.subscribe,
          },
          pointer: { get: pointerStore.get, subscribe: pointerStore.subscribe },
          nativeWindow: {
            get: nativeMotionStore.get,
            subscribe: nativeMotionStore.subscribe,
          },
        };
        const host = {
          version: 2,
          trust: "trusted-local-code" as const,
          surface,
          manifest: pkg.manifest,
          signals,
          root: layerRef.current,
          layers: { underlay, components: componentLayer, overlay },
          components: componentApi,
          presenters: {
            status: presenterApi(presenters.status, "status"),
            flow: presenterApi(presenters.flow, "flow"),
            garden: presenterApi(presenters.garden, "garden"),
            diary: presenterApi(presenters.diary, "diary"),
          },
          geometry: {
            get: (id: DesignComponentId) => {
              publishGeometry();
              return geometryRef.current.get(id);
            },
            observe: (id: DesignComponentId, listener: (value: unknown) => void) =>
              geometryRef.current.observe(id, listener as never),
            flush: publishGeometry,
          },
          edges: {
            get: (target: "page" | DesignComponentId) => {
              publishGeometry();
              return target === "page"
                ? pageEdge()
                : (() => {
                    const snapshot = geometryRef.current.get(target);
                    return snapshot ? edgeGeometry(target, snapshot, viewportStore.get().devicePixelRatio) : null;
                  })();
            },
            observeEdge: (target: "page" | DesignComponentId, listener: (value: unknown) => void) =>
              edgeObservers.observeEdge(target, listener as never),
          },
          scene: {
            create: (element: HTMLElement, options: any) => {
              const layer =
                options?.layer === "underlay" ? underlay : options?.layer === "components" ? componentLayer : overlay;
              if (!layer) throw new Error("Scene layer is unavailable");
              layer.appendChild(element);
              const node = scene.create(element, options);
              coordinator.ledger.add(() => node.dispose());
              return node;
            },
            schedule: () => scene.schedule(),
          },
          transforms: {
            create: (basePosition?: { x: number; y: number }, visualTransform?: string) =>
              new TransformController(basePosition, visualTransform),
          },
          commands: {
            closeSidebar: commands.closeSidebar,
            setSidebarTab: commands.setSidebarTab,
            openPreferences: commands.openPrefs,
            restoreDefaultDesign: commands.restoreDefault,
          },
          surfaces: satelliteBridge?.api ?? {
            get: () => [],
            subscribe: () => () => {},
            setVisible: async () => {},
            updateBounds: async () => {},
            destroy: async () => {},
          },
          assets: {
            url: (path: string) =>
              designModReadApi.assetUrl(pkg.assetRootId, `assets/${path.replace(/^assets\//, "")}`, (url) =>
                coordinator.ledger.add(() => URL.revokeObjectURL(url)),
              ),
          },
          diagnostics: {
            add: (message: string) => setDiagnostic(formatDiagnostic("active", message)),
          },
        };
        const ok = await coordinator.lifecycle.activate(
          (context) =>
            (
              module.activate as (
                host: any,
                context?: ActivationContext,
              ) => void | (() => void) | Promise<void | (() => void)>
            )(host, context),
          (error) => {
            const next = formatDiagnostic("error", t("designMod.fallback"), error);
            setDiagnostic(next);
            publishDesignModDiagnostics({ diagnostic: next });
          },
        );
        if (!ok) throw new Error("设计 Mod activate 未完成");
        if (isCurrentRequest()) {
          const next = formatDiagnostic("active", t("designMod.active"));
          setDiagnostic(next);
          setActive(true);
          setDesignRuntimeActive(true);
          publishDesignModDiagnostics({
            diagnostic: next,
            attached: attachmentsRef.current.list(),
          });
        }
      } catch (error) {
        if (!isCurrentRequest()) return;
        await cleanupRuntime();
        const next = formatDiagnostic("error", t("designMod.fallback"), error);
        setDiagnostic(next);
        publishDesignModDiagnostics({ diagnostic: next });
      }
    },
    [cleanupRuntime, coordinator, engine, navigation, presenters, records, t, commands],
  );

  const activateRef = useRef(activate);
  useDesignModHostPostActivationEffects({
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
  });

  // The normal layout stays mounted so ChatPanel keeps its history, draft and WS owner.
  // DesignAwareRegion portals its already-created React nodes into Mod-owned mounts.
  return (
    <DesignModPresentation
      selectedId={selectedId}
      hostPhase={hostPhase}
      defaultShellVisible={hostLayout.defaultShellVisible}
      modLayerVisible={hostLayout.modLayerVisible}
      nativePage={nativePage}
      renderChat={renderChat}
      children={children}
      layerRef={layerRef}
      underlayRef={underlayRef}
      componentLayerRef={componentLayerRef}
      overlayRef={overlayRef}
      attached={attached}
      renderSidebar={renderSidebar}
      diagnostic={diagnostic}
      recoveryOpen={recoveryOpen}
      onToggleRecovery={() => setRecoveryOpen((value) => !value)}
      onOpenPreferences={commands.openPrefs}
      onOpenAdminPanel={commands.openAdminPanel}
      t={t}
    />
  );
}
