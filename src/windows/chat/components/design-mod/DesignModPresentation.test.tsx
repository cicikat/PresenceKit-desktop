import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DesignComponentId } from "../../../../shared/design-mod/contract";
import { DesignModPresentation } from "./DesignModPresentation";

const ref = () => ({ current: null });
const attached: DesignComponentId[] = ["chat.sidebar.flow"];

describe("DesignModPresentation", () => {
  it("keeps the default shell mounted while rendering the mod layers and capability region", () => {
    const html = renderToStaticMarkup(
      <DesignModPresentation
        selectedId="mod-a"
        hostPhase="active"
        defaultShellVisible={false}
        modLayerVisible
        nativePage={false}
        renderChat={<div>chat-owner</div>}
        layerRef={ref()}
        underlayRef={ref()}
        componentLayerRef={ref()}
        overlayRef={ref()}
        attached={attached}
        renderSidebar={(tab) => <div>{`sidebar-${tab}`}</div>}
        diagnostic={{ phase: "active", message: "Ready" } as never}
        recoveryOpen
        onToggleRecovery={vi.fn()}
        onOpenPreferences={vi.fn()}
        onOpenAdminPanel={vi.fn()}
        t={(key) => key}
      />,
    );

    expect(html).toContain('data-design-mod-default-shell="hidden"');
    expect(html).toContain("chat-owner");
    expect(html).toContain('data-design-mod="mod-a"');
    expect(html).toContain("design-mod-underlay");
    expect(html).toContain("design-mod-components");
    expect(html).toContain("design-mod-overlay");
    expect(html).toContain("sidebar-flow");
    expect(html).toContain('role="dialog"');
  });
});
