import { prepareOnboarding } from './features/onboarding/startupCheck';
import { deferredComponent } from "./shared/ui/deferredComponent";
import React, { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from "react";
import ReactDOM from "react-dom/client";
import { MainWindowFrame } from "./shared/window/MainWindowFrame";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import "./shared/theme/globals.css";
import "./shared/theme/pet-window.css";
import { initUIPrefs } from "./shared/uiPreferences";
import { initI18n, t } from "./shared/i18n";
import { LoadingSurface } from "./shared/window/LoadingSurface";
import { StartupSurface } from "./shared/window/StartupSurface";

const windowView = new URLSearchParams(window.location.search).get("window");
const isSatelliteWindow = windowView === "design-satellite";
const isMainWindow =
  !isSatelliteWindow &&
  windowView !== "pet" &&
  windowView !== "presence-nag" &&
  windowView !== "diary-detail" &&
  windowView !== "video-call-invite";

const { Component: AppRoot, preload: loadApplication } = deferredComponent<Record<string, never>>(() =>
  import("./features/app/AppRoot").then((module) => ({
    default: module.AppRoot,
  })),
);
const PetWindow = lazy(() =>
  import("./windows/pet/PetWindow").then((module) => ({
    default: module.PetWindow,
  })),
);
const PresenceNagWindow = lazy(() =>
  import("./windows/presence-nag/PresenceNagWindow").then((module) => ({
    default: module.PresenceNagWindow,
  })),
);
const DiaryDetailWindow = lazy(() =>
  import("./windows/diary-detail/DiaryDetailWindow").then((module) => ({
    default: module.DiaryDetailWindow,
  })),
);
const DesignSatelliteWindow = lazy(() =>
  import("./windows/design-satellite/DesignSatelliteWindow").then((module) => ({
    default: module.DesignSatelliteWindow,
  })),
);
const IncomingCallWindow = lazy(() =>
  import("./windows/room/IncomingCallWindow").then((module) => ({
    default: module.IncomingCallWindow,
  })),
);
const { Component: OnboardingGate, preload: loadOnboarding } = deferredComponent<{ children: ReactNode }>(() =>
  import("./features/onboarding/OnboardingGate").then((module) => {
    return { default: module.OnboardingGate };
  }),
);

function LoadingView() {
  return isMainWindow ? <StartupSurface /> : <LoadingSurface />;
}

class RoleLoadBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("[bootstrap] window role failed to load", error, info.componentStack);
  }

  closeWindow = () => {
    if (windowView === "pet") {
      void invoke("destroy_pet_window").catch(error => console.warn("[pet] close failed", error));
      return;
    }
    void getCurrentWindow()
      .close()
      .catch(() => {});
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main style={{ padding: 24, color: "var(--ink)" }}>
        <h1>{t("common.loadFailed")}</h1>
        <p>{t("common.windowLoadFailed")}</p>
        {isMainWindow && <button type="button" onClick={() => window.location.reload()}>
          {t("common.retry")}
        </button>}
        <button type="button" onClick={this.closeWindow}>
          {t("common.close")}
        </button>
      </main>
    );
  }
}

function RoleRoot() {
  if (windowView === "pet") return <PetWindow />;
  if (windowView === "presence-nag") return <PresenceNagWindow />;
  if (windowView === "diary-detail") return <DiaryDetailWindow />;
  if (windowView === "design-satellite") return <DesignSatelliteWindow />;
  if (windowView === "video-call-invite") return <IncomingCallWindow />;
  return (
    <OnboardingGate>
      <AppRoot />
    </OnboardingGate>
  );
}

initI18n();
// Render the window frame before disk IPC. Code can preload in parallel, but
// preference-dependent components mount only after the authoritative file loads.
const preferencesReady = isSatelliteWindow ? Promise.resolve() : initUIPrefs();
// Frontend readiness depends only on local code/preferences, never backend HTTP or WS.
// Once mounted, ChatPanel starts connection/history concurrently and keeps settings usable.
// Overlap the existing credential gate with the main bundle download.
if (isMainWindow) prepareOnboarding();
const roleReady = isMainWindow
  ? Promise.all([preferencesReady, loadApplication(), loadOnboarding()])
  : preferencesReady;
void preferencesReady.then(() => {
  if (!isSatelliteWindow) {
    import("./shared/theme/registry")
      .then((module) => module.initTheme())
      .catch((error) => console.warn("[theme] 初始化失败:", error));
    import("./shared/voice/crossWindowPlayback")
      .then((module) => module.initCrossWindowAudioPlayback())
      .catch((error) => console.warn("[voice] 初始化失败:", error));
  }
  if (isMainWindow) {
    import("./shared/avatars/store")
      .then((module) => module.avatarStore.init())
      .catch((error) => console.warn("[avatar] 初始化失败:", error));
  }
});

function Bootstrap() {
  const [ready, setReady] = React.useState(isSatelliteWindow);
  React.useEffect(() => {
    let disposed = false;
    const finish = () => {
      if (!disposed) setReady(true);
    };
    // Resolve code before mounting, so startup cannot waterfall through nested
    // Suspense fallbacks. Failed imports still reach RoleLoadBoundary on render.
    void roleReady.then(finish, finish);
    // Optional remote fonts must never hold up the first frame.
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLLinkElement>("#optional-fonts")?.setAttribute("media", "all");
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
    };
  }, []);
  return ready ? roleContent : <LoadingView />;
}

const roleContent = (
  <RoleLoadBoundary>
    <Suspense fallback={<LoadingView />}>
      <RoleRoot />
    </Suspense>
  </RoleLoadBoundary>
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isMainWindow ? (
      <MainWindowFrame>
        <Bootstrap />
      </MainWindowFrame>
    ) : (
      <Bootstrap />
    )}
  </React.StrictMode>,
);
