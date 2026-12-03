// Status tab section extracted from DreamPrefsPane.tsx (Phase 3).
import { MEMORY_ACCESS_LABELS, BOUNDARY_LEVEL_LABELS, StatusItem } from "./dreamPrefsShared";
import type { DreamState, DreamStats, DreamSettings } from "../../../shared/api/dream-types";
import type { PromptAssetOption } from "../../../shared/api/types";

interface DreamStatusSectionProps {
  availableWorldCards: PromptAssetOption[];
  dreamState: DreamState | null;
  dreamStats: DreamStats | null;
  settings: DreamSettings | null;
  tab: string;
}

export function DreamStatusSection(props: DreamStatusSectionProps) {
  const { availableWorldCards, dreamState, dreamStats, settings, tab } = props;
  return (
    <div className="dream-prefs__groups">
      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">当前可信状态</div>
          <div className="dream-prefs__group-hint">只读汇总 · 当前生效读取冻结快照，其余项目暂显示已保存偏好</div>
        </div>
        <div className="dream-prefs__status-grid">
          <StatusItem
            label="当前世界"
            value={
              settings
                ? (availableWorldCards.find((w) => w.id === settings.world_layer)?.label ?? settings.world_layer)
                : "—"
            }
            detail="WORLD LAYER"
          />
          <StatusItem
            label="当前生效"
            value={dreamState?.frozen_world?.replace(/_/g, " ") ?? "—"}
            detail="FROZEN WORLD"
          />
          <StatusItem
            label="已经历"
            value={dreamStats !== null ? String(dreamStats.total_valid) : "—"}
            detail="VALID DREAMS"
          />
          <StatusItem
            label="Lorebook"
            value={settings ? (settings.enable_dream_lorebook ? "已启用" : "已禁用") : "启用 / 禁用状态"}
            detail="DREAM LOREBOOK"
          />
          <StatusItem
            label="Memory"
            value={settings ? MEMORY_ACCESS_LABELS[settings.memory_access] : "角色卡 / 关系摘要 / 完整快照"}
            detail="MEMORY ACCESS"
          />
          <StatusItem
            label="Boundary"
            value={settings ? BOUNDARY_LEVEL_LABELS[settings.boundary_level] : "阈值突破"}
            detail="PERCEPTION BOUNDARY"
          />
        </div>
      </div>
    </div>
  );
}
