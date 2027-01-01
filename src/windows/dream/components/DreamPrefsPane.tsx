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
  type MemoryAccess,
  type BoundaryLevel,
  type LucidMode,
  type DreamJailbreakPreset,
  type DreamScenarioOption,
} from '../../../shared/api/dream-types';
import {
  dreamGetSettings, dreamUpdateSettings,
  dreamGroupGetSettings, dreamGroupUpdateSettings, dreamListPresets, dreamListWorlds,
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
import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import { type DreamPresentationMode } from '../dreamPresentation';
import { type SaveState, SettingRow, SelectPref } from './dreamPrefsShared';
import { DREAM_COLOR_GROUPS, DreamColorTab } from './DreamColorTab';
import { DreamWorldAssetsSection } from './DreamWorldAssetsSection';
import { DreamBehaviorSection } from './DreamBehaviorSection';
import { DreamContextSection } from './DreamContextSection';
import { JailbreakMultiPicker } from './JailbreakMultiPicker';
type DreamPrefsTab = 'context' | 'system' | 'world' | 'color';
const DREAM_PREF_TABS: Array<[DreamPrefsTab, string]> = [
  ['context', '梦境上下文'],
  ['system', '系统设置'],
  ['world', '世界'],
  ['color', '色彩'],
];
function normalizeDreamSettings(raw: DreamSettings): DreamSettings {
  const settings = raw as DreamSettings & { jailbreak_preset?: string };
  let jailbreak_presets = settings.jailbreak_presets;
  if (!Array.isArray(jailbreak_presets)) {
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
import type { DreamCatalog } from './DreamCatalog';
interface DreamPrefsPaneProps {
  worldTab?: boolean;
  catalog: DreamCatalog;
  open: boolean;
  dreamState: DreamState | null;
  mode?: 'single' | 'group';
  groupId?: string | null;
  groupRoster?: Record<string, { label: string; avatarDataUrl: string | null }>;
  currentPresentation: DreamPresentationMode; onPresentation: (mode: DreamPresentationMode) => void;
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
  worldTab,
  catalog,
  open,
  dreamState,
  mode = 'single',
  groupId = null,
  groupRoster = {},
  entryMode, currentPresentation, onPresentation,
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
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [tab, setTab] = useState<DreamPrefsTab>(mode === 'group' ? 'system' : 'context');
  useEffect(() => { if (open && worldTab) setTab('world'); }, [open,worldTab]);
  const [fonts, setFonts] = useState<DreamFontOption[]>([]);
  const [fontLoadError, setFontLoadError] = useState<string | null>(null);
  const [backgrounds, setBackgrounds] = useState(() => avatarStore.get().dreamBackgrounds);
  const [availablePresets, setAvailablePresets] = useState<PromptAssetOption[]>([]);
  const [availableWorldCards, setAvailableWorldCards] = useState<PromptAssetOption[]>([]);
  const [backgroundCropSrc, setBackgroundCropSrc] = useState<string | null>(null);
  const [backgroundCropTone, setBackgroundCropTone] = useState<DreamBackgroundTone | null>(null);
  const [backgroundSaving, setBackgroundSaving] = useState(false);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const backgroundFileRef = useRef<HTMLInputElement>(null);
  const backgroundFileToneRef = useRef<DreamBackgroundTone>('day');
  const novel = dreamHomeMessages[useI18n().language].novel;
  const presentationMode = currentPresentation === 'live2d' || currentPresentation === 'novel' ? currentPresentation : 'text';
  const choosePresentationMode = (next: DreamPresentationMode) => onPresentation(next);
  const isDreamActive = dreamState?.status === 'DREAM_ACTIVE' || dreamState?.status === 'DREAM_EXIT_REQUESTED';
  const editor = useRef<DreamSettings | null>(null);
  const generation = useRef(0);
  const pending = useRef<Partial<DreamSettings>>({});
  const running = useRef<Promise<void> | null>(null);
  const [saveError,setSaveError] = useState('');
  const loadSettings = useCallback(async () => {
    const token = ++generation.current;
    setSettingsLoading(true);
    setLoadError(null);
    try {
      await running.current;
      if (token !== generation.current) return;
      const loaded = normalizeDreamSettings(mode === 'group' && groupId
        ? await dreamGroupGetSettings(groupId) : await dreamGetSettings());
      if (token !== generation.current) return;
      const same = loaded.char_id === editor.current?.char_id && mode !== 'group';
      if (!same) { pending.current = {}; setSaveError(''); setSaveState('idle'); }
      editor.current = loaded;
      setSettings({...loaded,...pending.current});
    } catch (error) {
      if (token === generation.current) setLoadError(String(error));
    } finally {
      if (token === generation.current) setSettingsLoading(false);
    }
  }, [groupId, mode]);
  useEffect(() => {
    if (open) void loadSettings();
    return () => { generation.current++; };
  }, [loadSettings, open]);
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
  const patch = useCallback(async (update: Partial<DreamSettings>) => {
    if (!editor.current || settingsLoading || loadError) return;
    pending.current = {...pending.current,...update};
    setSettings({...editor.current,...pending.current});
    if (running.current) return running.current;
    setSaveState('saving');
    setSaveError('');
    const drain = async () => {
      while (Object.keys(pending.current).length && editor.current) {
        const delta = pending.current;
        pending.current = {};
        const target: DreamSettings = editor.current;
        try {
          const resp = mode === 'group' && groupId
            ? await dreamGroupUpdateSettings(groupId,delta)
            : await dreamUpdateSettings(delta,target);
          const saved:DreamSettings = normalizeDreamSettings({...target,...resp.settings,
            etag:resp.etag ?? target.etag,char_id:resp.char_id ?? target.char_id});
          editor.current = saved;
          setSettings({...saved,...pending.current});
          window.dispatchEvent(new CustomEvent<DreamSettings>('dream-settings-updated',{detail:saved}));
        } catch (err) {
          pending.current = {...delta,...pending.current};
          const code = String(err).match(/412|428|422|500/)?.[0];
          if (code === '412' && mode !== 'group') {
            try {
              const fresh = await dreamGetSettings();
              if (fresh.char_id === target.char_id) {
                editor.current = fresh;
                setSettings({...fresh,...pending.current});
              }
            } catch { /* the pending edit remains retryable */ }
          }
          setSaveError(code === '412' ? t('dream.prefs.conflict') : code === '428' ? t('dream.prefs.target')
            : code === '422' ? t('dream.prefs.invalid') : code === '500' ? t('dream.prefs.disk') : t('dream.prefs.network'));
          setSaveState('error');
          return;
        }
      }
      setSaveState('saved');
    };
    running.current = drain().finally(()=>{running.current = null;});
    return running.current;
  }, [groupId, mode, settingsLoading, loadError, t]);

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
          <div className="dream-modal__header-spacer" />
          {saveState === 'saving' && (
            <span className="dream-modal__save-state">保存中…</span>
          )}
          {saveState === 'saved' && (
            <span className="dream-modal__save-state dream-modal__save-state--saved">已保存</span>
          )}
          {saveState === 'error' && (
            <span className="dream-modal__save-state dream-modal__save-state--error">{saveError}
              <button onClick={()=>void patch({})}>{t('dream.prefs.retry')}</button>
              <button onClick={()=>{pending.current={}; setSaveState('idle'); void loadSettings();}}>{t('dream.prefs.reload')}</button></span>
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

          {loadError && (
            <div className="dream-modal__error">
              加载失败，当前显示默认设置：{loadError}
              <button type="button" onClick={() => void loadSettings()}>重试读取</button>
            </div>
          )}

          {mode === 'single' && tab === 'context' && settings && (
            <DreamContextSection isDreamActive={isDreamActive} mode={mode} patch={patch} settings={settings} tab={tab} />
          )}

          {mode === 'single' && tab === 'context' && settingsLoading && !settings && (
            <div className="dream-prefs__placeholder">正在读取梦境上下文…</div>
          )}

          {tab === 'system' && (
            <SettingRow label={t('v5.dream.presentationMode')}>
              <SelectPref value={presentationMode} options={["text", "novel", "live2d"]} onChange={choosePresentationMode} labels={{
                novel, live2d: t('v5.dream.mode.live2d'), text: t('v5.dream.mode.text'),
              }} />
            </SettingRow>
          )}

          {tab === 'system' && (
            <DreamBehaviorSection appearance={appearance} backgroundCropTone={backgroundCropTone} backgroundError={backgroundError} backgroundSaving={backgroundSaving} backgrounds={backgrounds} chooseBackgroundFile={chooseBackgroundFile} fontLoadError={fontLoadError} fonts={fonts} isDreamActive={isDreamActive} mode={mode} onAppearanceChange={onAppearanceChange} patch={patch} saveCurrentColor={saveCurrentColor} settings={settings} t={t} tab={tab} />
          )}

          {tab === 'world' && settings && (
            <DreamWorldAssetsSection availablePresets={availablePresets} catalog={catalog} availableWorldCards={availableWorldCards} dreamState={dreamState} entryMode={entryMode} groupRoster={groupRoster} isDreamActive={isDreamActive} mode={mode} onEntryModeChange={onEntryModeChange} onScenarioScriptIdChange={onScenarioScriptIdChange} patch={patch} scenarioScriptId={scenarioScriptId} settings={settings} t={t} />
          )}

          {tab === 'world' && settingsLoading && !settings && (
            <div className="dream-prefs__placeholder">正在读取梦境世界设置…</div>
          )}

          {tab === 'color' && (
            <DreamColorTab appearance={appearance} onAppearanceChange={onAppearanceChange} />
          )}



        </div>
      </section>
    </div>
    </>
  );
}

