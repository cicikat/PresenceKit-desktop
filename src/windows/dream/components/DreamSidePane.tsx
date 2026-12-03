import type { DreamArchiveMetadata, DreamState } from "../../../shared/api/dream-types";
import { DreamSidebar } from "./DreamSidebar";
import { DreamStatusSidebar } from "./DreamStatusSidebar";
import { DreamReplaySidebar } from "./DreamReplaySidebar";
import { SubHiddenStatePanel } from "./SubHiddenStatePanel";

type DreamSideTab = "flow" | "status" | "subconscious" | "replay";

export function DreamSidePane({
  tab,
  dreamState,
  mode,
  groupId,
  roster,
  herDataUrl,
  selectedReplayDreamId,
  onReplaySelect,
  onClose,
}: {
  tab: DreamSideTab;
  dreamState: DreamState | null;
  mode: "single" | "group";
  groupId: string | null;
  roster: Record<string, { label: string; avatarDataUrl: string | null }>;
  herDataUrl: string | null;
  selectedReplayDreamId: string | null;
  onReplaySelect: (item: DreamArchiveMetadata) => void;
  onClose: () => void;
}) {
  if (tab === "flow") {
    return <DreamSidebar dreamState={dreamState} herDataUrl={herDataUrl} onClose={onClose} />;
  }
  if (tab === "status") {
    return (
      <DreamStatusSidebar dreamState={dreamState} mode={mode} groupId={groupId} roster={roster} onClose={onClose} />
    );
  }
  if (tab === "replay") {
    return <DreamReplaySidebar selectedDreamId={selectedReplayDreamId} onSelect={onReplaySelect} onClose={onClose} />;
  }
  if (tab === "subconscious") {
    return (
      <aside
        className="dream-theme__sidebar dream-theme__sidebar--subconscious"
        aria-label="梦境潜意识"
        style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}
      >
        <div className="dream-side-placeholder__head">
          <div>
            <div className="dream-side-placeholder__title">潜意识</div>
            <div className="dream-side-placeholder__kicker">SUBCONSCIOUS</div>
          </div>
          <button type="button" className="dream-side-placeholder__close" onClick={onClose} aria-label="关闭侧栏">
            ×
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
          <SubHiddenStatePanel dreamState={dreamState} />
        </div>
      </aside>
    );
  }
  return null;
}
