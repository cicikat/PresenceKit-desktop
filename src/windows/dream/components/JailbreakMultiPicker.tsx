// Jailbreak preset multi-picker extracted from DreamPrefsPane.tsx (Phase 3).
import { useState } from 'react';
import { type DreamJailbreakPreset } from '../../../shared/api/dream-types';
import { PromptAssetOption } from '../../../shared/api/types';

export function JailbreakMultiPicker({
  selected,
  available,
  disabled,
  onChange,
}: {
  selected: DreamJailbreakPreset[];
  available: PromptAssetOption[];
  disabled: boolean;
  onChange: (presets: DreamJailbreakPreset[]) => void;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const unselected = available.filter(a => !selected.includes(a.id));

  const remove = (id: string) => onChange(selected.filter(s => s !== id));
  const add = (id: string) => { onChange([...selected, id]); setDropdownOpen(false); };

  const labelOf = (id: string) => available.find(a => a.id === id)?.label ?? id;

  const btnBase: React.CSSProperties = {
    fontFamily: 'var(--font-mono)',
    fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    border: '1px solid var(--dt-border-soft)',
    borderRadius: 8,
    background: 'var(--dt-surface-2)',
    color: 'var(--dt-ink-3)',
    padding: '3px 10px',
    letterSpacing: 0.8,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {selected.map((id,index) => (
        <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))',
            letterSpacing: 0.8,
            background: 'var(--dt-flower-dandelion)',
            color: 'var(--dt-ink)',
            padding: '3px 10px',
            borderRadius: 8,
            border: '1px solid transparent',
          }}>
            {labelOf(id)}
          </span>
          {[-1,1].map(direction => <button key={direction} type="button" style={btnBase}
            disabled={disabled || !selected[index+direction]} onClick={()=>{
              const next = [...selected];
              next[index] = selected[index+direction];
              next[index+direction] = id;
              onChange(next);
            }}>{direction < 0 ? '↑' : '↓'}</button>)}
          <button
            type="button"
            disabled={disabled}
            onClick={() => remove(id)}
            style={{ ...btnBase, padding: '3px 8px', fontSize: 'calc(12px * var(--dream-theme-font-scale, 1))' }}
            aria-label={`移除 ${labelOf(id)}`}
          >×</button>
        </div>
      ))}
      {unselected.length > 0 && (
        <div style={{ position: 'relative', alignSelf: 'flex-start' }}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setDropdownOpen(v => !v)}
            style={{ ...btnBase }}
          >+ 添加</button>
          {dropdownOpen && (
            <div style={{
              position: 'absolute',
              top: 'calc(100% + 4px)',
              left: 0,
              background: 'var(--dt-surface-2)',
              border: '1px solid var(--dt-border-soft)',
              borderRadius: 8,
              padding: '4px 0',
              zIndex: 20,
              minWidth: 140,
              boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
            }}>
              {unselected.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => add(item.id)}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '5px 14px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'calc(11px * var(--dream-theme-font-scale, 1))',
                    letterSpacing: 0.8,
                    color: 'var(--dt-ink-2)',
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {selected.length === 0 && available.length === 0 && (
        <span style={{ fontSize: 'calc(10px * var(--dream-theme-font-scale, 1))', color: 'var(--dt-ink-4)' }}>
          读取中…
        </span>
      )}
    </div>
  );
}
