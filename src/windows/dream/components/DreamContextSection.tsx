// Context tab section extracted from DreamPrefsPane.tsx (Phase 3).
import { type MemoryAccess, type BoundaryLevel, type LucidMode } from '../../../shared/api/dream-types';
import { MEMORY_ACCESS_LABELS, BOUNDARY_LEVEL_LABELS, LUCID_MODE_LABELS, SettingRow, SelectPref } from './dreamPrefsShared';

export function DreamContextSection(props: any) {
  const { isDreamActive, mode, patch, settings, tab } = props;
  return (
    <div className="dream-prefs__groups">
      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">梦境上下文</div>
          <div className="dream-prefs__group-hint">控制进入梦境时允许读取的信息和感知深度</div>
        </div>
        <div className="dream-prefs__grid">
          <SettingRow label="记忆读取" deferred={isDreamActive}>
            <SelectPref<MemoryAccess>
              value={settings.memory_access}
              options={['card_only', 'relationship_summary', 'full_snapshot']}
              labels={MEMORY_ACCESS_LABELS}
              onChange={v => patch({ memory_access: v })}
            />
          </SettingRow>

          <SettingRow label="感知边界" deferred={isDreamActive}>
            <SelectPref<BoundaryLevel>
              value={settings.boundary_level}
              options={['vague', 'body_perceptible', 'numbers_visible', 'threshold_break']}
              labels={BOUNDARY_LEVEL_LABELS}
              onChange={v => patch({ boundary_level: v })}
            />
          </SettingRow>
        </div>
      </div>

      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">附加设定</div>
          <div className="dream-prefs__group-hint">控制梦中双方的清醒方式，并补充独立 lorebook 内容</div>
        </div>
        <div className="dream-prefs__grid">
          <SettingRow label="清明模式" deferred={isDreamActive}>
            <SelectPref<LucidMode>
              value={settings.lucid_mode}
              options={['lucid_shared', 'non_lucid']}
              labels={LUCID_MODE_LABELS}
              onChange={v => patch({ lucid_mode: v })}
            />
          </SettingRow>

          <SettingRow label="梦境 Lorebook" deferred={isDreamActive}>
            <button
              type="button"
              onClick={() => patch({ enable_dream_lorebook: !settings.enable_dream_lorebook })}
              className={`dream-prefs__toggle${settings.enable_dream_lorebook ? ' is-active' : ''}`}
            >
              {settings.enable_dream_lorebook ? '已启用' : '已禁用'}
            </button>
          </SettingRow>
        </div>
      </div>
    </div>
  );
}
