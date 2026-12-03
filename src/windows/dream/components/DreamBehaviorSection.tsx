// Behavior/system tab section extracted from DreamPrefsPane.tsx (Phase 3).
import { type BoundaryLevel, type DreamSettings } from "../../../shared/api/dream-types";
import { avatarStore } from "../../../shared/avatars/store";
import type { DreamBackgroundAsset, DreamBackgroundTone } from "../../../shared/avatars/store";
import type { DreamAppearance, DreamFontOption } from "../../../shared/dreamAppearance";
import { useI18n } from "../../../shared/i18n";
import { BOUNDARY_LEVEL_LABELS, SettingRow, SelectPref } from "./dreamPrefsShared";
import { BackgroundImportCard } from "./dreamStatusGroups";

interface DreamBehaviorSectionProps {
  appearance: DreamAppearance;
  backgroundCropTone: DreamBackgroundTone | null;
  backgroundError: string | null;
  backgroundSaving: boolean;
  backgrounds: Record<DreamBackgroundTone, DreamBackgroundAsset>;
  chooseBackgroundFile: (tone: DreamBackgroundTone) => void;
  fontLoadError: string | null;
  fonts: DreamFontOption[];
  isDreamActive: boolean;
  mode: "single" | "group";
  onAppearanceChange: (patch: Partial<DreamAppearance>) => void;
  patch: (update: Partial<DreamSettings>) => Promise<void>;
  saveCurrentColor: () => void;
  settings: DreamSettings | null;
  t: ReturnType<typeof useI18n>["t"];
  tab: string;
}

export function DreamBehaviorSection(props: DreamBehaviorSectionProps) {
  const {
    appearance,
    backgroundCropTone,
    backgroundError,
    backgroundSaving,
    backgrounds,
    chooseBackgroundFile,
    fontLoadError,
    fonts,
    isDreamActive,
    mode,
    onAppearanceChange,
    patch,
    saveCurrentColor,
    settings,
    t,
    tab,
  } = props;
  return (
    <div className="dream-prefs__groups">
      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">系统设置</div>
          <div className="dream-prefs__group-hint">Dream UI 个性化 · 修改会立即保存并作用于当前 Dream 窗口</div>
        </div>
        <div className="dream-prefs__system-list">
          <SettingRow label="聊天字体大小" deferred={false}>
            <div className="dream-prefs__range-row">
              <input
                type="range"
                min={11}
                max={24}
                step={1}
                value={appearance.chatFontSize}
                onChange={(event) =>
                  onAppearanceChange({
                    chatFontSize: Number(event.target.value),
                  })
                }
              />
              <span>{appearance.chatFontSize}px</span>
            </div>
          </SettingRow>

          <SettingRow label="主题字体大小" hint="控制聊天区域以外的 Dream 界面文字" deferred={false}>
            <div className="dream-prefs__range-row">
              <input
                type="range"
                min={11}
                max={22}
                step={1}
                value={appearance.themeFontSize}
                onChange={(event) =>
                  onAppearanceChange({
                    themeFontSize: Number(event.target.value),
                  })
                }
              />
              <span>{appearance.themeFontSize}px</span>
            </div>
          </SettingRow>

          <SettingRow label="字体包" hint="动态读取 public/fonts/ 下的字体文件" deferred={false}>
            <select
              className="dream-prefs__select"
              value={appearance.fontFile ?? ""}
              onChange={(event) => onAppearanceChange({ fontFile: event.target.value || null })}
            >
              <option value="">默认字体</option>
              {fonts.map((font) => (
                <option key={font.fileName} value={font.fileName}>
                  {font.label}
                </option>
              ))}
            </select>
            {fontLoadError && <div className="dream-modal__error">字体目录读取失败：{fontLoadError}</div>}
          </SettingRow>

          <SettingRow label="颜色方案" hint="选择 RGB 颜色并保存为自己的配色" deferred={false}>
            <div className="dream-prefs__color-row">
              <input
                type="color"
                value={appearance.accentColor}
                onChange={(event) => onAppearanceChange({ accentColor: event.target.value })}
                aria-label="选择 Dream 主题色"
              />
              <span>{appearance.accentColor.toUpperCase()}</span>
              <button type="button" onClick={saveCurrentColor}>
                保存当前配色
              </button>
            </div>
            {appearance.savedColors.length > 0 && (
              <div className="dream-prefs__saved-colors">
                {appearance.savedColors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`使用配色 ${color}`}
                    title={color}
                    style={{ background: color }}
                    onClick={() => onAppearanceChange({ accentColor: color })}
                  />
                ))}
              </div>
            )}
          </SettingRow>
        </div>
      </div>

      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">聊天背景</div>
          <div className="dream-prefs__group-hint">
            日间与夜间分别导入 · 只作用于 Dream 聊天区域 · 图片与头像一同保存在运行时 AppData
          </div>
        </div>
        <div className="dream-prefs__background-grid">
          <BackgroundImportCard
            label="日间背景"
            background={backgrounds.day}
            saving={backgroundSaving && backgroundCropTone === "day"}
            disabled={backgroundSaving}
            onImport={() => chooseBackgroundFile("day")}
            onClear={() => avatarStore.clearDreamBackground("day")}
          />
          <BackgroundImportCard
            label="夜间背景"
            background={backgrounds.night}
            saving={backgroundSaving && backgroundCropTone === "night"}
            disabled={backgroundSaving}
            onImport={() => chooseBackgroundFile("night")}
            onClear={() => avatarStore.clearDreamBackground("night")}
          />
        </div>
        {backgroundError && <div className="dream-modal__error">背景保存失败：{backgroundError}</div>}
        <SettingRow label="背景模糊度" hint="控制 Dream 聊天窗口中导入背景的模糊力度" deferred={false}>
          <div className="dream-prefs__range-row">
            <input
              type="range"
              min={0}
              max={36}
              step={1}
              value={appearance.backgroundBlur}
              onChange={(event) =>
                onAppearanceChange({
                  backgroundBlur: Number(event.target.value),
                })
              }
            />
            <span>{appearance.backgroundBlur}px</span>
          </div>
        </SettingRow>
        {mode === "single" && settings && (
          <div className="dream-prefs__developer-row">
            <span>开发者模式</span>
            <button
              type="button"
              title="开启后在 Dream 状态页显示生理唤醒指标"
              onClick={() =>
                patch({
                  display: {
                    physiological_arousal: settings.display?.physiological_arousal !== true,
                  },
                })
              }
              className={`dream-prefs__toggle${settings.display?.physiological_arousal === true ? " is-active" : ""}`}
            >
              {settings.display?.physiological_arousal === true ? "已开启" : "已关闭"}
            </button>
          </div>
        )}
      </div>

      {mode === "group" && settings && (
        <div className="dream-prefs__group">
          <div className="dream-prefs__group-head">
            <div className="dream-prefs__group-title">{t("groupDream.prefs.shared.title")}</div>
            <div className="dream-prefs__group-hint">{t("groupDream.prefs.shared.hint")}</div>
          </div>
          <div className="dream-prefs__grid">
            <SettingRow label={t("groupDream.prefs.boundary")} deferred={isDreamActive}>
              <SelectPref<BoundaryLevel>
                value={settings.boundary_level}
                options={["vague", "body_perceptible", "numbers_visible", "threshold_break"]}
                labels={BOUNDARY_LEVEL_LABELS}
                onChange={(boundary_level) => patch({ boundary_level })}
              />
            </SettingRow>
            <SettingRow label={t("groupDream.prefs.lorebook")} deferred={isDreamActive}>
              <button
                type="button"
                onClick={() =>
                  patch({
                    enable_dream_lorebook: !settings.enable_dream_lorebook,
                  })
                }
                className={`dream-prefs__toggle${settings.enable_dream_lorebook ? " is-active" : ""}`}
              >
                {settings.enable_dream_lorebook ? t("groupDream.prefs.enabled") : t("groupDream.prefs.disabled")}
              </button>
            </SettingRow>
          </div>
        </div>
      )}
    </div>
  );
}
