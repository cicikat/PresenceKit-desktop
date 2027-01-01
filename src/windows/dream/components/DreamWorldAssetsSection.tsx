// World-assets tab section extracted from DreamPrefsPane.tsx (Phase 3).
import { StoryPicker, type DreamCatalog } from './DreamCatalog';
import {
  type DreamEntryMode,
  type DreamScenarioOption,
  type DreamSettings,
  type DreamState,
} from "../../../shared/api/dream-types";
import type { PromptAssetOption } from "../../../shared/api/types";
import { useI18n } from "../../../shared/i18n";
import { SettingRow, SelectPref, DynamicSelectPref } from "./dreamPrefsShared";
import { DreamResourceInspector } from "./DreamResourceInspector";
import { JailbreakMultiPicker } from "./JailbreakMultiPicker";

interface DreamWorldAssetsSectionProps {
  availablePresets: PromptAssetOption[];
  catalog: DreamCatalog;
  availableWorldCards: PromptAssetOption[];
  dreamState: DreamState | null;
  entryMode: DreamEntryMode;
  groupRoster: Record<string, { label: string; avatarDataUrl: string | null }>;
  isDreamActive: boolean;
  mode: "single" | "group";
  onEntryModeChange: (mode: DreamEntryMode) => void;
  onScenarioScriptIdChange: (scriptId: string) => void;
  patch: (update: Partial<DreamSettings>) => Promise<void>;
  scenarioScriptId: string;
  settings: DreamSettings;
  t: ReturnType<typeof useI18n>["t"];
}

export function DreamWorldAssetsSection(props: DreamWorldAssetsSectionProps) {
  const {
    availablePresets,
    catalog,
    availableWorldCards,
    dreamState,
    entryMode,
    groupRoster,
    isDreamActive,
    mode,
    onEntryModeChange,
    onScenarioScriptIdChange,
    patch,
    scenarioScriptId,
    settings,
    t,
  } = props;
  return (
    <div className="dream-prefs__groups">
      {mode === "single" && (
        <div className="dream-prefs__group">
          <div className="dream-prefs__group-head">
            <div className="dream-prefs__group-title">入梦模式</div>
          </div>
          <SettingRow label="模式">
            <SelectPref<DreamEntryMode>
              value={entryMode}
              options={catalog.rpg ? ["sandbox", "scenario", "mirror", "rpg"] : ["sandbox", "scenario", "mirror"]}
              labels={{
                sandbox: "沙盒",
                scenario: "剧本",
                mirror: "镜像",
                rpg: "跑团",
              }}
              onChange={onEntryModeChange}
              disabled={isDreamActive}
            />
          </SettingRow>
          {(entryMode === "scenario" || entryMode === "rpg") && (
            <SettingRow
              label={t("dream.prefs.scenarioId")}
            >
              <StoryPicker catalog={catalog} script={scenarioScriptId} disabled={isDreamActive} change={onScenarioScriptIdChange} />
            </SettingRow>
          )}
        </div>
      )}

      {mode === "single" && <DreamResourceInspector />}

      {mode === "group" && (dreamState?.roster?.length ?? 0) > 0 && (
        <div className="dream-prefs__group">
          <div className="dream-prefs__group-head">
            <div className="dream-prefs__group-title">{t("groupDream.prefs.perChar.title")}</div>
          </div>
          <div className="dream-prefs__grid">
            {dreamState!.roster!.map((charId) => (
              <SettingRow key={charId} label={groupRoster[charId]?.label ?? charId}>
                <JailbreakMultiPicker
                  selected={settings.per_char?.[charId]?.jailbreak_presets ?? []}
                  available={availablePresets}
                  disabled={isDreamActive}
                  onChange={(jailbreak_presets) =>
                    patch({
                      per_char: {
                        ...(settings.per_char ?? {}),
                        [charId]: { jailbreak_presets },
                      },
                    })
                  }
                />
              </SettingRow>
            ))}
          </div>
        </div>
      )}

      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">梦境世界卡</div>
        </div>
        <SettingRow label="世界卡">
          <DynamicSelectPref
            value={settings.world_layer}
            options={availableWorldCards}
            onChange={(v) => patch({ world_layer: v })}
            disabled={isDreamActive}
          />
        </SettingRow>
      </div>

      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">梦境破限</div>
        </div>
        <SettingRow label="破限预设">
          <JailbreakMultiPicker
            selected={settings.jailbreak_presets}
            available={availablePresets}
            disabled={isDreamActive}
            onChange={(presets) => patch({ jailbreak_presets: presets })}
          />
        </SettingRow>
      </div>

    </div>
  );
}
