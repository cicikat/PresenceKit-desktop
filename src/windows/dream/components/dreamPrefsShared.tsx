// Shared preference controls extracted from DreamPrefsPane.tsx (Phase 3).
import { type MemoryAccess, type BoundaryLevel, type LucidMode } from '../../../shared/api/dream-types';
import { PromptAssetOption } from '../../../shared/api/types';

export const MEMORY_ACCESS_LABELS: Record<MemoryAccess, string> = {
  card_only: '仅角色卡',
  relationship_summary: '关系摘要',
  full_snapshot: '完整快照',
};

export const BOUNDARY_LEVEL_LABELS: Record<BoundaryLevel, string> = {
  vague: '模糊',
  body_perceptible: '身体可感知',
  numbers_visible: '数值可见',
  threshold_break: '阈值突破',
};

export const LUCID_MODE_LABELS: Record<LucidMode, string> = {
  lucid_shared: '清明共享',
  non_lucid: '非清明',
};

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function SettingRow({ label, hint, deferred, children }: {
  label: string;
  hint?: string;
  deferred: boolean;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span className="mono" style={{ fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', letterSpacing: 1.2, color: 'var(--dt-ink-2)' }}>
          {label}
        </span>
        {deferred && (
          <span className="mono" style={{ fontSize: 'calc(9px * var(--dream-theme-font-scale, 1))', letterSpacing: 0.8, color: 'var(--dt-ink-4)', fontStyle: 'italic' }}>
            下次入梦生效
          </span>
        )}
      </div>
      {hint && (
        <div style={{ fontSize: 'calc(10px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-4)', lineHeight: 1.4, marginBottom: 2 }}>
          {hint}
        </div>
      )}
      {children}
    </div>
  );
}

export function SelectPref<T extends string>({
  value,
  options,
  labels,
  onChange,
  disabled = false,
}: {
  value: T;
  options: T[];
  labels: Record<T, string>;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map(opt => (
        <button
          key={opt}
          type="button"
          disabled={disabled}
          onClick={() => onChange(opt)}
          style={{
            padding: '4px 10px', borderRadius: 8, fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', cursor: disabled ? 'not-allowed' : 'pointer',
            fontFamily: 'var(--font-mono)', letterSpacing: 0.8,
            background: value === opt ? 'var(--dt-flower-dandelion)' : 'var(--dt-surface-2)',
            color: value === opt ? 'var(--dt-ink)' : 'var(--dt-ink-3)',
            border: value === opt ? '1px solid transparent' : '1px solid var(--dt-border-soft)',
            transition: 'background 0.15s, color 0.15s',
            opacity: disabled ? 0.55 : 1,
          }}
        >
          {labels[opt]}
        </button>
      ))}
    </div>
  );
}

export function DynamicSelectPref({
  value,
  options,
  onChange,
  disabled = false,
}: {
  value: string;
  options: PromptAssetOption[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map(opt => (
        <button
          key={opt.id}
          type="button"
          disabled={disabled}
          onClick={() => onChange(opt.id)}
          style={{
            padding: '4px 10px', borderRadius: 8, fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))', cursor: disabled ? 'not-allowed' : 'pointer',
            fontFamily: 'var(--font-mono)', letterSpacing: 0.8,
            background: value === opt.id ? 'var(--dt-flower-dandelion)' : 'var(--dt-surface-2)',
            color: value === opt.id ? 'var(--dt-ink)' : 'var(--dt-ink-3)',
            border: value === opt.id ? '1px solid transparent' : '1px solid var(--dt-border-soft)',
            transition: 'background 0.15s, color 0.15s',
            opacity: disabled ? 0.55 : 1,
          }}
        >
          {opt.label}
        </button>
      ))}
      {options.length === 0 && (
        <span style={{ fontSize: 'calc(10px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-4)' }}>
          读取中…
        </span>
      )}
    </div>
  );
}

export function StatusItem({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="dream-prefs__status-item">
      <div className="dream-prefs__status-label">{label}</div>
      <div className="dream-prefs__status-value">{value}</div>
      {detail && <div className="dream-prefs__status-detail">{detail}</div>}
    </div>
  );
}
