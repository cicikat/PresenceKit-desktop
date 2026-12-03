import type { ReactNode } from "react";
import type { SidebarPresenters } from "../../../../shared/design-mod/presenters";
import type { DesignModDiagnostic } from "../../../../shared/design-mod/types";
import type { DesignModHostPhase } from "../../../../shared/design-mod/hostLayout";
import type { StateEngine } from "../../../../shared/state/store";

export interface DesignModHostNavigation {
  groupView: string | null;
  sidebarTab: string;
  sidebarOpen: boolean;
}

export interface DesignModHostProps {
  nativePage?: boolean;
  engine: StateEngine;
  presenters: SidebarPresenters;
  toolStatus: unknown;
  isCovered: boolean;
  dreamActive: boolean;
  navigation: DesignModHostNavigation;
  commands: {
    closeSidebar: () => void;
    setSidebarTab: (tab: string) => void;
    openPrefs: () => void;
    openAdminPanel: () => void;
    restoreDefault: () => void;
  };
  renderSidebar: (tab: "flow" | "garden" | "diary" | "status") => ReactNode;
  renderChat: ReactNode;
  children?: ReactNode;
}

export function getDesignModHostPhase(
  selectedId: string,
  active: boolean,
  diagnosticPhase: DesignModDiagnostic["phase"],
): DesignModHostPhase {
  if (selectedId === "builtin-default") return "builtin-default";
  if (active) return "active";
  if (diagnosticPhase === "error") return "error";
  if (diagnosticPhase === "activating") return "activating";
  return "loading";
}
