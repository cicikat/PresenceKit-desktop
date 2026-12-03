import type { ReactNode } from "react";
import type { MessageKey } from "../../../../shared/i18n/locales/zh-CN";
import { DesignMountsSuspended } from "../../../../shared/design-mod/mounts";
import { hasCapabilityAttachment } from "../../../../shared/design-mod/components";
import type { DesignComponentId } from "../../../../shared/design-mod/contract";
import { DesignAwareRegion } from "../../../../shared/design-mod/regions";
import type { DesignModHostPhase } from "../../../../shared/design-mod/hostLayout";
import type { DesignModDiagnostic } from "../../../../shared/design-mod/types";

export function DesignModRecoveryOverlay({
  diagnostic,
  phase,
  open,
  onToggle,
  onOpenPreferences,
  onOpenAdminPanel,
  t,
}: {
  diagnostic: DesignModDiagnostic;
  phase: DesignModHostPhase;
  open: boolean;
  onToggle: () => void;
  onOpenPreferences: () => void;
  onOpenAdminPanel: () => void;
  t: (key: MessageKey) => string;
}) {
  const status = t("designMod.hostRecoveryHint").replace("{status}", diagnostic.message);
  return (
    <div className="design-mod-system-overlay" data-design-mod-system-overlay="true">
      <div
        className="design-mod-recovery"
        data-design-mod-needs-recovery={phase === "builtin-default" ? "false" : "true"}
      >
        {open && (
          <div className="design-mod-recovery__panel" role="dialog" aria-label={t("designMod.hostMenu")}>
            <div className="design-mod-recovery__status">{status}</div>
            <div className="design-mod-recovery__actions">
              <button type="button" className="design-mod-recovery__action" onClick={onOpenPreferences}>
                {t("designMod.hostOpenPreferences")}
              </button>
              <button type="button" className="design-mod-recovery__action" onClick={onOpenAdminPanel}>
                {t("designMod.hostOpenAdminPanel")}
              </button>
              <button type="button" className="design-mod-recovery__action" onClick={() => window.location.reload()}>
                {t("designMod.hostReloadPage")}
              </button>
            </div>
          </div>
        )}
        <button
          type="button"
          className="design-mod-recovery__trigger"
          aria-label={t("designMod.hostMenu")}
          aria-expanded={open}
          title={t("designMod.hostMenu")}
          onClick={onToggle}
        >
          {open ? "×" : "⋯"}
        </button>
      </div>
    </div>
  );
}

export function DesignModPresentation({
  selectedId,
  hostPhase,
  defaultShellVisible,
  modLayerVisible,
  nativePage,
  renderChat,
  children,
  layerRef,
  underlayRef,
  componentLayerRef,
  overlayRef,
  attached,
  renderSidebar,
  diagnostic,
  recoveryOpen,
  onToggleRecovery,
  onOpenPreferences,
  onOpenAdminPanel,
  t,
}: {
  selectedId: string;
  hostPhase: DesignModHostPhase;
  defaultShellVisible: boolean;
  modLayerVisible: boolean;
  nativePage: boolean;
  renderChat: ReactNode;
  children?: ReactNode;
  layerRef: React.RefObject<HTMLDivElement | null>;
  underlayRef: React.RefObject<HTMLDivElement | null>;
  componentLayerRef: React.RefObject<HTMLDivElement | null>;
  overlayRef: React.RefObject<HTMLDivElement | null>;
  attached: DesignComponentId[];
  renderSidebar: (tab: "flow" | "garden" | "diary" | "status") => ReactNode;
  diagnostic: DesignModDiagnostic;
  recoveryOpen: boolean;
  onToggleRecovery: () => void;
  onOpenPreferences: () => void;
  onOpenAdminPanel: () => void;
  t: (key: MessageKey) => string;
}) {
  return (
    <div
      className="design-mod-host-root"
      data-design-mod-host-phase={hostPhase}
      data-design-mod-default-shell-visible={defaultShellVisible ? "true" : "false"}
      data-design-mod-layer-visible={modLayerVisible ? "true" : "false"}
    >
      <div
        className="design-mod-default-shell"
        data-design-mod-default-shell={defaultShellVisible ? "visible" : "hidden"}
      >
        <DesignMountsSuspended.Provider value={nativePage}>{renderChat}</DesignMountsSuspended.Provider>
      </div>
      <div
        ref={layerRef}
        className="design-mod-host"
        data-design-mod={selectedId}
        data-trusted-design-mod="true"
        data-surface="main"
        data-design-mod-layer-visible={modLayerVisible ? "true" : "false"}
        style={{ display: modLayerVisible ? undefined : "none" }}
      >
        <div ref={underlayRef} className="design-mod-layer design-mod-underlay" />
        <div ref={componentLayerRef} className="design-mod-layer design-mod-components" />
        <div ref={overlayRef} className="design-mod-layer design-mod-overlay" />
        {children}
      </div>
      {modLayerVisible && (
        <div style={{ display: "none" }} aria-hidden="true">
          {(["flow", "garden", "diary", "status"] as const).map((tab) =>
            hasCapabilityAttachment(attached, tab) ? (
              <DesignAwareRegion key={tab} id={`chat.sidebar.${tab}`}>
                <div className="design-mod-sidebar-capability">{renderSidebar(tab)}</div>
              </DesignAwareRegion>
            ) : null,
          )}
        </div>
      )}
      <DesignModRecoveryOverlay
        diagnostic={diagnostic}
        phase={hostPhase}
        open={recoveryOpen}
        onToggle={onToggleRecovery}
        onOpenPreferences={onOpenPreferences}
        onOpenAdminPanel={onOpenAdminPanel}
        t={t}
      />
    </div>
  );
}
