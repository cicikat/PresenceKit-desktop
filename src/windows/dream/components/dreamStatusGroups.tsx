// Dream status groups extracted from DreamPrefsPane.tsx (Phase 3).
import { type DreamState, type DreamScenarioState, type DreamMirrorCoreState } from '../../../shared/api/dream-types';
import { type DreamBackgroundAsset } from '../../../shared/avatars/store';
import { StatusItem } from './dreamPrefsShared';

export function scenarioValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

export function formatDreamMode(mode: string | null | undefined): string {
  if (mode === 'sandbox') return 'sandbox / 沙盒';
  if (mode === 'scenario') return 'scenario / 剧本';
  if (mode === 'mirror') return 'mirror / 镜像';
  return scenarioValue(mode);
}

export function getScenarioState(dreamState: DreamState): DreamScenarioState {
  return dreamState.scenario ?? {
    script_id: dreamState.script_id,
    current_stage_id: dreamState.current_stage_id,
    stage_turns: dreamState.stage_turns,
    ending_state: dreamState.ending_state,
    last_progress_signal: dreamState.last_progress_signal,
    satisfied_streak: dreamState.satisfied_streak,
    last_matched_exit_signs: dreamState.last_matched_exit_signs,
    last_blocked_events: dreamState.last_blocked_events,
  };
}

export function getMirrorState(dreamState: DreamState): DreamMirrorCoreState {
  return dreamState.mirror_core ?? dreamState.mirror ?? {};
}

export function MirrorStateGroup({ dreamState }: { dreamState: DreamState }) {
  const mode = dreamState.dream_mode ?? dreamState.mode;
  if (mode !== 'mirror') return null;

  const mirror = getMirrorState(dreamState);
  const bucketEntries = Object.entries(mirror.snapshot_buckets ?? {});
  const hints = mirror.symbolic_hints ?? [];

  return (
    <div className="dream-prefs__group">
      <div className="dream-prefs__group-head">
        <div className="dream-prefs__group-title">镜像模式状态</div>
        <div className="dream-prefs__group-hint">Mirror v0.1 · 只读后端 snapshot · 不写回长期状态</div>
      </div>
      <div className="dream-prefs__status-grid">
        <StatusItem label="模式" value={formatDreamMode(mode)} detail="MODE" />
        <StatusItem label="Mirror" value="v0.1" detail="MIRROR MODE" />
        <StatusItem label="版本" value={scenarioValue(mirror.version)} detail="MIRROR CORE VERSION" />
        <StatusItem label="来源" value={scenarioValue(mirror.source)} detail="SOURCE" />
        <StatusItem label="Bucket" value={bucketEntries.length ? `${bucketEntries.length} 项` : '—'} detail="SNAPSHOT BUCKETS" />
        <StatusItem label="Hints" value={hints.length ? `${hints.length} 条` : '—'} detail="SYMBOLIC HINTS" />
      </div>
      {(bucketEntries.length > 0 || hints.length > 0) && (
        <details className="dream-prefs__scenario-details">
          <summary>展开 Mirror 调试详情</summary>
          {bucketEntries.length > 0 && (
            <div className="dream-prefs__scenario-detail">
              <div>SNAPSHOT BUCKETS</div>
              <ul>{bucketEntries.map(([key, value]) => <li key={key}>{key}: {value}</li>)}</ul>
            </div>
          )}
          {hints.length > 0 && (
            <div className="dream-prefs__scenario-detail">
              <div>SYMBOLIC HINTS</div>
              <ul>{hints.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
            </div>
          )}
        </details>
      )}
    </div>
  );
}

export function ScenarioStateGroup({ dreamState }: { dreamState: DreamState }) {
  const mode = dreamState.dream_mode ?? dreamState.mode;
  if (mode !== 'scenario') return null;

  const scenario = getScenarioState(dreamState);
  const completed = scenario.ending_state === 'completed';
  const matchedExitSigns = scenario.last_matched_exit_signs ?? [];
  const blockedEvents = scenario.last_blocked_events ?? [];
  const hasDetails = matchedExitSigns.length > 0 || blockedEvents.length > 0;

  return (
    <div className="dream-prefs__group">
      <div className="dream-prefs__group-head">
        <div className="dream-prefs__group-title">剧本模式状态</div>
        <div className="dream-prefs__group-hint">只读开发信息 · 阶段推进与完成状态由后端负责</div>
      </div>
      {completed && <div className="dream-prefs__scenario-complete">剧本已完成</div>}
      <div className="dream-prefs__status-grid">
        <StatusItem label="模式" value={formatDreamMode(mode)} detail="MODE" />
        <StatusItem label="剧本" value={scenarioValue(scenario.script_id)} detail="SCRIPT ID" />
        <StatusItem label="当前阶段" value={scenarioValue(scenario.current_stage_id)} detail="CURRENT STAGE ID" />
        <StatusItem label="阶段轮次" value={scenarioValue(scenario.stage_turns)} detail="STAGE TURNS" />
        <StatusItem label="进展信号" value={scenarioValue(scenario.last_progress_signal)} detail="DEV · LAST PROGRESS SIGNAL" />
        <StatusItem label="满足连续数" value={scenarioValue(scenario.satisfied_streak)} detail="DEV · SATISFIED STREAK" />
        <StatusItem label="结束状态" value={scenarioValue(scenario.ending_state)} detail="ENDING STATE" />
      </div>
      {hasDetails && (
        <details className="dream-prefs__scenario-details">
          <summary>展开 Scenario 调试详情</summary>
          {matchedExitSigns.length > 0 && (
            <div className="dream-prefs__scenario-detail">
              <div>LAST MATCHED EXIT SIGNS</div>
              <ul>{matchedExitSigns.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
            </div>
          )}
          {blockedEvents.length > 0 && (
            <div className="dream-prefs__scenario-detail">
              <div>LAST BLOCKED EVENTS</div>
              <ul>{blockedEvents.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
            </div>
          )}
        </details>
      )}
    </div>
  );
}

export function BackgroundImportCard({
  label,
  background,
  saving,
  disabled,
  onImport,
  onClear,
}: {
  label: string;
  background: DreamBackgroundAsset;
  saving: boolean;
  disabled: boolean;
  onImport: () => void;
  onClear: () => void;
}) {
  return (
    <div className="dream-prefs__background-card">
      <div className="dream-prefs__background-label">{label}</div>
      <div
        className={`dream-prefs__background-preview${background.dataUrl ? ' has-image' : ''}`}
        style={background.dataUrl ? { backgroundImage: `url("${background.dataUrl}")` } : undefined}
      >
        {!background.dataUrl && <span>尚未导入背景</span>}
      </div>
      <div className="dream-prefs__background-actions">
        <button type="button" onClick={onImport} disabled={disabled}>
          {saving ? '保存中…' : '导入并裁切'}
        </button>
        {background.dataUrl && (
          <button type="button" onClick={onClear} disabled={disabled}>移除背景</button>
        )}
      </div>
    </div>
  );
}
