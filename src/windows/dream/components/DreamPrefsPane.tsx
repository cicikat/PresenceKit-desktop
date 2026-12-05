import { AppearancePreview } from '../../../shared/theme/AppearancePreview';
import { ThemePicker } from '../../../shared/theme/ThemePicker';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  DEFAULT_DREAM_SETTINGS,
  type DreamState,
  type DreamScenarioState,
  type DreamMirrorCoreState,
  type DreamEntryMode,
  type DreamSettings,
  type DreamStats,
  type MemoryAccess,
  type BoundaryLevel,
  type LucidMode,
  type DreamJailbreakPreset,
  type DreamScenarioOption,
} from '../../../shared/api/dream-types';
import {
  dreamGetSettings, dreamUpdateSettings, dreamGetStats,
  dreamGroupGetSettings, dreamGroupUpdateSettings, dreamListPresets, dreamListWorlds,
  dreamListScenarios, dreamGetCapabilities,
} from '../../../shared/api/dream';
import { getPromptAssets } from '../../../shared/api/backend';
import type { PromptAssetOption } from '../../../shared/api/types';
import {
  avatarStore,
  type DreamBackgroundAsset,
  type DreamBackgroundTone,
} from '../../../shared/avatars/store';
import {
  listDreamFonts,
  DREAM_DAY_DEFAULTS,
  DREAM_NIGHT_DEFAULTS,
  type DreamAppearance,
  type DreamFontOption,
} from '../../../shared/dreamAppearance';
import { Icon } from '../../../shared/ui/UIKit';
import { DreamBackgroundCropper } from '../../../shared/images/DreamBackgroundCropper';
import { useI18n } from '../../../shared/i18n';
import { getUIPref, setUIPref } from '../../../shared/uiPreferences';
import { DREAM_PRESENTATION_MODES, isDreamPresentationMode, type DreamPresentationMode } from '../dreamPresentation';
import { MEMORY_ACCESS_LABELS, BOUNDARY_LEVEL_LABELS, LUCID_MODE_LABELS, SaveState, SettingRow, SelectPref, DynamicSelectPref, StatusItem } from './dreamPrefsShared';
import { scenarioValue, formatDreamMode, getScenarioState, getMirrorState, MirrorStateGroup, ScenarioStateGroup, BackgroundImportCard } from './dreamStatusGroups';
import { DREAM_COLOR_GROUPS, DreamColorTab } from './DreamColorTab';
import { DreamWorldAssetsSection } from './DreamWorldAssetsSection';
import { DreamBehaviorSection } from './DreamBehaviorSection';
import { DreamContextSection } from './DreamContextSection';
import { DreamStatusSection } from './DreamStatusSection';
import { JailbreakMultiPicker } from './JailbreakMultiPicker';

type DreamPrefsTab = 'status' | 'context' | 'system' | 'world' | 'color' | 'other';

const DREAM_PREF_TABS: Array<[DreamPrefsTab, string]> = [
  ['status', '1 · 当前状态'],
  ['context', '2 · 梦境上下文'],
  ['system', '3 · 系统设置'],
  ['world', '4 · 世界'],
  ['color', '5 · 色彩'],
  ['other', '6 · 其他'],
];

function normalizeDreamSettings(raw: DreamSettings): DreamSettings {
  const settings = raw as DreamSettings & { jailbreak_preset?: string };
  let jailbreak_presets = settings.jailbreak_presets;
  if (!Array.isArray(jailbreak_presets) || jailbreak_presets.length === 0) {
    const legacy = settings.jailbreak_preset;
    jailbreak_presets = legacy ? [legacy] : DEFAULT_DREAM_SETTINGS.jailbreak_presets;
  }
  return {
    ...DEFAULT_DREAM_SETTINGS,
    ...settings,
    jailbreak_presets,
    display: {
      ...DEFAULT_DREAM_SETTINGS.display,
      ...settings.display,
    },
  };
}

interface DreamPrefsPaneProps {
  open: boolean;
  dreamState: DreamState | null;
  mode?: 'single' | 'group';
  groupId?: string | null;
  groupRoster?: Record<string, { label: string; avatarDataUrl: string | null }>;
  entryMode: DreamEntryMode;
  scenarioScriptId: string;
  appearance: DreamAppearance;
  onEntryModeChange: (mode: DreamEntryMode) => void;
  onScenarioScriptIdChange: (scriptId: string) => void;
  onAppearanceChange: (patch: Partial<DreamAppearance>) => void;
  onClose: () => void;
}

// ── Dream color editor ───────────────────────────────────────────────────────

export function DreamPrefsPane({
  open,
  dreamState,
  mode = 'single',
  groupId = null,
  groupRoster = {},
  entryMode,
  scenarioScriptId,
  appearance,
  onEntryModeChange,
  onScenarioScriptIdChange,
  onAppearanceChange,
  onClose,
}: DreamPrefsPaneProps) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<DreamSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dreamStats, setDreamStats] = useState<DreamStats | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [tab, setTab] = useState<DreamPrefsTab>('status');
  const [fonts, setFonts] = useState<DreamFontOption[]>([]);
  const [fontLoadError, setFontLoadError] = useState<string | null>(null);
  const [backgrounds, setBackgrounds] = useState(() => avatarStore.get().dreamBackgrounds);
  const [availablePresets, setAvailablePresets] = useState<PromptAssetOption[]>([]);
  const [availableWorldCards, setAvailableWorldCards] = useState<PromptAssetOption[]>([]);
  const [availableScenarios, setAvailableScenarios] = useState<DreamScenarioOption[]>([]);
  const [rpgAvailable, setRpgAvailable] = useState(false);
  const [backgroundCropSrc, setBackgroundCropSrc] = useState<string | null>(null);
  const [backgroundCropTone, setBackgroundCropTone] = useState<DreamBackgroundTone | null>(null);
  const [backgroundSaving, setBackgroundSaving] = useState(false);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const backgroundFileRef = useRef<HTMLInputElement>(null);
  const backgroundFileToneRef = useRef<DreamBackgroundTone>('day');
  const [presentationMode, setPresentationMode] = useState<DreamPresentationMode>(() => { const saved = getUIPref<unknown>('dream.presentationMode', 'live2d'); return isDreamPresentationMode(saved) ? saved : 'live2d'; });
  const choosePresentationMode = (next: DreamPresentationMode) => { setPresentationMode(next); setUIPref('dream.presentationMode', next); };

  const isDreamActive = dreamState?.status === 'DREAM_ACTIVE' || dreamState?.status === 'DREAM_EXIT_REQUESTED';

  useEffect(() => {
    if (!open || mode === 'group') return;
    dreamGetCapabilities().then(cap => setRpgAvailable(cap.rpg?.available === true && (cap.supported_modes ?? []).includes('rpg'))).catch(() => setRpgAvailable(false));
  }, [open, mode]);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setLoadError(null);
    try {
      const loaded = mode === 'group' && groupId
        ? await dreamGroupGetSettings(groupId)
        : await dreamGetSettings();
      setSettings(normalizeDreamSettings(loaded));
    } catch (error) {
      setSettings(current => current ?? normalizeDreamSettings(DEFAULT_DREAM_SETTINGS));
      setLoadError(String(error));
    } finally {
      setSettingsLoading(false);
    }
  }, [groupId, mode]);

  useEffect(() => {
    if (!open || settings || settingsLoading) return;
    void loadSettings();
  }, [loadSettings, open, settings, settingsLoading]);

  useEffect(() => {
    if (!open) return;
    dreamGetStats().then(setDreamStats).catch(() => {});
  }, [open]);

  useEffect(() => avatarStore.subscribe(config => {
    setBackgrounds(config.dreamBackgrounds);
  }), []);

  useEffect(() => {
    if (!open || tab !== 'system') return;
    setFontLoadError(null);
    listDreamFonts()
      .then(setFonts)
      .catch(error => setFontLoadError(String(error)));
  }, [open, tab]);

  useEffect(() => {
    if (!open || tab !== 'world') return;
    if (mode === 'group') {
      Promise.all([dreamListPresets(), dreamListWorlds()])
        .then(([presets, worlds]) => {
          setAvailablePresets(presets);
          setAvailableWorldCards(worlds);
        })
        .catch(() => {});
      return;
    }
    getPromptAssets().then(data => {
      setAvailablePresets(data.dream_presets ?? []);
      setAvailableWorldCards(data.world_cards ?? []);
    }).catch(() => {});
  }, [mode, open, tab]);

  useEffect(() => {
    if (!open || mode === 'group') return;
    getPromptAssets()
      .then(data => setAvailableWorldCards(data.world_cards ?? []))
      .catch(() => {});
    dreamListScenarios().then(setAvailableScenarios).catch(() => setAvailableScenarios([]));
  }, [mode, open]);

  const patch = useCallback(async (update: Partial<DreamSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...update };
    setSettings(next);
    setSaveState('saving');
    try {
      const resp = mode === 'group' && groupId
        ? await dreamGroupUpdateSettings(groupId, update)
        : await dreamUpdateSettings(update);
      const savedSettings = normalizeDreamSettings(resp.settings);
      setSettings(savedSettings);
      window.dispatchEvent(new CustomEvent<DreamSettings>('dream-settings-updated', { detail: savedSettings }));
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 1500);
    } catch {
      setSettings(settings);
      setSaveState('error');
      setTimeout(() => setSaveState('idle'), 2000);
    }
  }, [groupId, mode, settings]);

  const chooseBackgroundFile = (tone: DreamBackgroundTone) => {
    backgroundFileToneRef.current = tone;
    backgroundFileRef.current?.click();
  };

  const handleBackgroundFile = (file: File) => {
    setBackgroundCropTone(backgroundFileToneRef.current);
    setBackgroundCropSrc(URL.createObjectURL(file));
  };

  const closeBackgroundCropper = () => {
    if (backgroundCropSrc) URL.revokeObjectURL(backgroundCropSrc);
    setBackgroundCropSrc(null);
    setBackgroundCropTone(null);
  };

  const saveBackground = async (blob: Blob) => {
    if (!backgroundCropTone) return;
    setBackgroundSaving(true);
    setBackgroundError(null);
    try {
      await avatarStore.setDreamBackground(backgroundCropTone, blob);
      closeBackgroundCropper();
    } catch (error) {
      setBackgroundError(String(error));
    } finally {
      setBackgroundSaving(false);
    }
  };

  const saveCurrentColor = () => {
    if (appearance.savedColors.includes(appearance.accentColor)) return;
    onAppearanceChange({ savedColors: [...appearance.savedColors, appearance.accentColor] });
  };

  if (!open) return null;

  return (
    <>
      {backgroundCropSrc && (
        <DreamBackgroundCropper
          imageSrc={backgroundCropSrc}
          onConfirm={saveBackground}
          onCancel={closeBackgroundCropper}
        />
      )}
      <input
        ref={backgroundFileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: 'none' }}
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) handleBackgroundFile(file);
          event.target.value = '';
        }}
      />
      <div
        className="dream-modal__backdrop"
        onClick={onClose}
        role="presentation"
      >
      <section
        className="dream-modal dream-modal--prefs"
        aria-label="梦境偏好"
        role="dialog"
        aria-modal="true"
        onClick={e => e.stopPropagation()}
      >
        <header className="dream-modal__header">
          <Icon name="settings" size={17} />
          <div className="dream-modal__title">偏好</div>
          <div className="dream-modal__kicker">DREAM SETTINGS</div>
          <div className="dream-modal__header-spacer" />
          {saveState === 'saving' && (
            <span className="dream-modal__save-state">保存中…</span>
          )}
          {saveState === 'saved' && (
            <span className="dream-modal__save-state dream-modal__save-state--saved">已保存</span>
          )}
          {saveState === 'error' && (
            <span className="dream-modal__save-state dream-modal__save-state--error">保存失败</span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭偏好"
            className="dream-modal__close"
          >
            ×
          </button>
        </header>

        <nav className="dream-prefs__tabs" aria-label="梦境偏好分类">
          {DREAM_PREF_TABS.filter(([key]) => mode === 'single' || key !== 'context').map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`dream-prefs__tab${tab === key ? ' is-active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="dream-modal__body">
          {isDreamActive && (
            <div className="dream-modal__notice">
              梦境进行中 — 以下修改将在<strong>下次入梦</strong>时生效。
            </div>
          )}

          {loadError && (
            <div className="dream-modal__error">
              加载失败，当前显示默认设置：{loadError}
              <button type="button" onClick={() => void loadSettings()}>重试读取</button>
            </div>
          )}

          {tab === 'status' && (
            <DreamStatusSection availableWorldCards={availableWorldCards} dreamState={dreamState} dreamStats={dreamStats} settings={settings} tab={tab} />
          )}

          {mode === 'single' && tab === 'context' && settings && (
            <DreamContextSection isDreamActive={isDreamActive} mode={mode} patch={patch} settings={settings} tab={tab} />
          )}

          {mode === 'single' && tab === 'context' && settingsLoading && !settings && (
            <div className="dream-prefs__placeholder">正在读取梦境上下文…</div>
          )}

          {tab === 'system' && (
            <SettingRow label={t('v5.dream.presentationMode')} hint={t('v5.dream.presentationModeHint')} deferred={false}>
              <SelectPref value={presentationMode} options={[...DREAM_PRESENTATION_MODES]} onChange={choosePresentationMode} labels={{
                live2d: t('v5.dream.mode.live2d'), text: t('v5.dream.mode.text'),
                three: t('v5.dream.mode.three'), video: t('v5.dream.mode.video'),
              }} />
            </SettingRow>
          )}

          {tab === 'system' && (
            <DreamBehaviorSection appearance={appearance} backgroundCropTone={backgroundCropTone} backgroundError={backgroundError} backgroundSaving={backgroundSaving} backgrounds={backgrounds} chooseBackgroundFile={chooseBackgroundFile} fontLoadError={fontLoadError} fonts={fonts} isDreamActive={isDreamActive} mode={mode} onAppearanceChange={onAppearanceChange} patch={patch} saveCurrentColor={saveCurrentColor} settings={settings} t={t} tab={tab} />
          )}

          {tab === 'world' && settings && (
            <DreamWorldAssetsSection availablePresets={availablePresets} availableScenarios={availableScenarios} availableWorldCards={availableWorldCards} dreamState={dreamState} entryMode={entryMode} groupRoster={groupRoster} isDreamActive={isDreamActive} mode={mode} onEntryModeChange={onEntryModeChange} onScenarioScriptIdChange={onScenarioScriptIdChange} patch={patch} rpgAvailable={rpgAvailable} scenarioScriptId={scenarioScriptId} settings={settings} t={t} />
          )}

          {tab === 'world' && settingsLoading && !settings && (
            <div className="dream-prefs__placeholder">正在读取梦境世界设置…</div>
          )}

          {tab === 'color' && (
            <DreamColorTab appearance={appearance} onAppearanceChange={onAppearanceChange} />
          )}

          {tab === 'other' && (
            <div className="dream-prefs__placeholder" style={{ fontStyle: 'italic' }}>
              未完待续
            </div>
          )}

        </div>
      </section>
    </div>
    </>
  );
}

