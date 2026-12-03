// World-assets tab section extracted from DreamPrefsPane.tsx (Phase 3).
import {
  type DreamEntryMode,
  type DreamScenarioOption,
  type DreamSettings,
  type DreamState,
} from "../../../shared/api/dream-types";
import type { PromptAssetOption } from "../../../shared/api/types";
import { useI18n } from "../../../shared/i18n";
import { SettingRow, SelectPref, DynamicSelectPref } from "./dreamPrefsShared";
import { MirrorStateGroup, ScenarioStateGroup } from "./dreamStatusGroups";
import { JailbreakMultiPicker } from "./JailbreakMultiPicker";

interface DreamWorldAssetsSectionProps {
  availablePresets: PromptAssetOption[];
  availableScenarios: DreamScenarioOption[];
  availableWorldCards: PromptAssetOption[];
  dreamState: DreamState | null;
  entryMode: DreamEntryMode;
  groupRoster: Record<string, { label: string; avatarDataUrl: string | null }>;
  isDreamActive: boolean;
  mode: "single" | "group";
  onEntryModeChange: (mode: DreamEntryMode) => void;
  onScenarioScriptIdChange: (scriptId: string) => void;
  patch: (update: Partial<DreamSettings>) => Promise<void>;
  rpgAvailable: boolean;
  scenarioScriptId: string;
  settings: DreamSettings;
  t: ReturnType<typeof useI18n>["t"];
}

export function DreamWorldAssetsSection(props: DreamWorldAssetsSectionProps) {
  const {
    availablePresets,
    availableScenarios,
    availableWorldCards,
    dreamState,
    entryMode,
    groupRoster,
    isDreamActive,
    mode,
    onEntryModeChange,
    onScenarioScriptIdChange,
    patch,
    rpgAvailable,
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
            <div className="dream-prefs__group-hint">选择下一次进入梦境时使用的模式 · 梦境进行中不可切换</div>
          </div>
          <SettingRow label="模式" deferred={isDreamActive}>
            <SelectPref<DreamEntryMode>
              value={entryMode}
              options={rpgAvailable ? ["sandbox", "scenario", "mirror", "rpg"] : ["sandbox", "scenario", "mirror"]}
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
          {entryMode === "scenario" && (
            <SettingRow
              label={t("dream.prefs.scenarioId")}
              hint={t("dream.prefs.scenarioIdHint")}
              deferred={isDreamActive}
            >
              <select
                className="dream-prefs__text-input"
                value={scenarioScriptId}
                disabled={isDreamActive}
                onChange={(event) => onScenarioScriptIdChange(event.target.value)}
              >
                <option value="">{t("dream.prefs.scenarioEmpty")}</option>
                {availableScenarios.map((scenario) => (
                  <option key={scenario.id} value={scenario.id}>
                    {scenario.title} · {scenario.id}
                    {scenario.source === "legacy" ? ` · ${t("dream.prefs.scenarioLegacy")}` : ""}
                  </option>
                ))}
              </select>
            </SettingRow>
          )}
          {entryMode === "mirror" && (
            <div className="dream-prefs__mode-note">
              镜像梦：根据现实状态与内在状态生成隐喻梦境。当前为 v0.1，只读，不写回长期状态。
            </div>
          )}
        </div>
      )}

      {mode === "group" && (dreamState?.roster?.length ?? 0) > 0 && (
        <div className="dream-prefs__group">
          <div className="dream-prefs__group-head">
            <div className="dream-prefs__group-title">{t("groupDream.prefs.perChar.title")}</div>
            <div className="dream-prefs__group-hint">{t("groupDream.prefs.perChar.hint")}</div>
          </div>
          <div className="dream-prefs__grid">
            {dreamState!.roster!.map((charId) => (
              <SettingRow key={charId} label={groupRoster[charId]?.label ?? charId} deferred={isDreamActive}>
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
          <div className="dream-prefs__group-hint">选择下一次入梦时使用的独立世界层</div>
        </div>
        <SettingRow label="世界卡" deferred={isDreamActive}>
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
          <div className="dream-prefs__group-hint">Dream 独立 D0 预设 · 不会写入 Reality prompt · 支持多选叠加</div>
        </div>
        <SettingRow label="破限预设" deferred={isDreamActive}>
          <JailbreakMultiPicker
            selected={settings.jailbreak_presets}
            available={availablePresets}
            disabled={isDreamActive}
            onChange={(presets) => patch({ jailbreak_presets: presets })}
          />
        </SettingRow>
      </div>

      {dreamState && <ScenarioStateGroup dreamState={dreamState} />}
      {dreamState && <MirrorStateGroup dreamState={dreamState} />}
    </div>
  );
}
