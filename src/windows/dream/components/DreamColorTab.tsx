// Dream color tab extracted from DreamPrefsPane.tsx (Phase 3).
import { AppearancePreview } from '../../../shared/theme/AppearancePreview';
import { ThemePicker } from '../../../shared/theme/ThemePicker';
import { useState } from 'react';
import { DREAM_DAY_DEFAULTS, DREAM_NIGHT_DEFAULTS, type DreamAppearance } from '../../../shared/dreamAppearance';
import { useI18n } from '../../../shared/i18n';

export const DREAM_COLOR_GROUPS: Array<{ label: string; tokens: string[] }> = [
  { label: '背景', tokens: ['--dt-bg-1', '--dt-bg-2', '--dt-bg-3'] },
  { label: '文字', tokens: ['--dt-ink', '--dt-ink-2', '--dt-ink-3', '--dt-ink-4'] },
  { label: '花卉装饰', tokens: ['--dt-flower-dandelion', '--dt-flower-rose', '--dt-flower-bluebell', '--dt-flower-daisy', '--dt-flower-sun'] },
  { label: '强调色', tokens: ['--dt-accent-rose', '--dt-accent-violet', '--dt-accent-azure'] },
];

export function DreamColorTab({
  appearance,
  onAppearanceChange,
}: {
  appearance: DreamAppearance;
  onAppearanceChange: (patch: Partial<DreamAppearance>) => void;
}) {
  const { t } = useI18n();
  const [tone, setTone] = useState<'day' | 'night'>('day');

  const overrides = tone === 'day' ? appearance.colorOverridesDay : appearance.colorOverridesNight;
  const defaults = tone === 'day' ? DREAM_DAY_DEFAULTS : DREAM_NIGHT_DEFAULTS;

  const handleChange = (token: string, hex: string) => {
    const updated = { ...overrides, [token]: hex };
    onAppearanceChange(
      tone === 'day'
        ? { colorOverridesDay: updated }
        : { colorOverridesNight: updated },
    );
  };

  const handleReset = (token: string) => {
    const updated = { ...overrides };
    delete updated[token];
    onAppearanceChange(
      tone === 'day'
        ? { colorOverridesDay: updated }
        : { colorOverridesNight: updated },
    );
  };

  const handleResetAll = () => {
    onAppearanceChange(
      tone === 'day'
        ? { colorOverridesDay: {} }
        : { colorOverridesNight: {} },
    );
  };

  const hasAnyOverride = Object.keys(overrides).length > 0;

  const fontScale = 'calc(1px * var(--dream-theme-font-scale, 1))';

  return (
    <div className="dream-prefs__groups">
      <div className="dream-prefs__group">
        <div className="dream-prefs__group-head">
          <div className="dream-prefs__group-title">色彩自定义</div>
          <div className="dream-prefs__group-hint">分别编辑日间 / 夜间的 Dream 配色 · 改动即时预览</div>
        </div>

        {/* Tone switcher */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 12, alignItems: 'center' }}>
          {(['day', 'night'] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setTone(t)}
              style={{
                padding: '4px 12px', borderRadius: 8,
                fontSize: `calc(11px * var(--dream-theme-font-scale, 1))`,
                fontFamily: 'var(--font-mono)', letterSpacing: 0.8,
                background: tone === t ? 'var(--dt-flower-dandelion)' : 'var(--dt-surface-2)',
                color: tone === t ? 'var(--dt-ink)' : 'var(--dt-ink-3)',
                border: tone === t ? '1px solid transparent' : '1px solid var(--dt-border-soft)',
                cursor: 'pointer', transition: 'background 0.15s',
              }}
            >
              {t === 'day' ? '☀ 日间' : '☾ 夜间'}
            </button>
          ))}
          {hasAnyOverride && (
            <button
              type="button"
              onClick={handleResetAll}
              style={{
                marginLeft: 'auto', padding: '4px 10px', borderRadius: 8,
                fontSize: `calc(10px * var(--dream-theme-font-scale, 1))`,
                fontFamily: 'var(--font-mono)', letterSpacing: 0.6,
                background: 'transparent', color: 'var(--dt-ink-4)',
                border: '1px solid var(--dt-border-soft)', cursor: 'pointer',
              }}
            >
              重置全部
            </button>
          )}
        </div>

        <AppearancePreview dream tokens={{ ...defaults, ...overrides }} />
        <div style={{ marginBottom: 16 }}>
          <h3>{t('appearance.sharedTheme')}</h3>
          <p>{t('appearance.sharedTheme.hint')}</p>
          <ThemePicker key={tone} slot={tone} />
        </div>
        {/* Color groups */}
        {DREAM_COLOR_GROUPS.map(group => (
          <div key={group.label} style={{ marginBottom: 14 }}>
            <div style={{
              fontSize: `calc(10px * var(--dream-theme-font-scale, 1))`,
              fontWeight: 600, color: 'var(--dt-ink-4)',
              letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6,
            }}>
              {group.label}
            </div>
            {group.tokens.map(token => {
              const hasOverride = token in overrides;
              const currentHex = overrides[token] ?? defaults[token] ?? '#888888';
              return (
                <div key={token} style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '3px 0',
                }}>
                  <input
                    type="color"
                    value={currentHex}
                    onChange={e => handleChange(token, e.target.value)}
                    style={{
                      width: 26, height: 26, padding: 2, border: '1px solid var(--dt-border-soft)',
                      borderRadius: 4, cursor: 'pointer', background: 'transparent',
                      flexShrink: 0,
                    }}
                    title={token}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontSize: `calc(10px * var(--dream-theme-font-scale, 1))`,
                      color: hasOverride ? 'var(--dt-ink-2)' : 'var(--dt-ink-4)',
                      fontFamily: 'var(--font-mono)', letterSpacing: 0.5,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {token.replace(/^--/, '')}
                    </div>
                  </div>
                  <div style={{
                    fontSize: `calc(9px * var(--dream-theme-font-scale, 1))`,
                    color: 'var(--dt-ink-4)', fontFamily: 'var(--font-mono)',
                  }}>
                    {currentHex.toUpperCase()}
                  </div>
                  {hasOverride && (
                    <button
                      type="button"
                      onClick={() => handleReset(token)}
                      title="恢复默认"
                      style={{
                        background: 'transparent', border: 'none', color: 'var(--dt-ink-4)',
                        cursor: 'pointer', fontSize: `calc(11px * var(--dream-theme-font-scale, 1))`,
                        padding: '0 2px', lineHeight: 1,
                      }}
                    >
                      ↺
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}

        <div style={{
          fontSize: `calc(10px * var(--dream-theme-font-scale, 1))`,
          color: 'var(--dt-ink-4)', lineHeight: 1.5, marginTop: 4,
        }}>
          调整颜色后立即生效 · 点击 ↺ 恢复单个 token 默认值
        </div>
      </div>
    </div>
  );
}
