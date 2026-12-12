import { useState, type CSSProperties, type ReactNode } from 'react';
import type { StudioItem } from '../../../shared/api/studio';
import type { StudioViewPreview, StudioViewV1 } from '../../../shared/api/studioView';
import { useI18n } from '../../../shared/i18n';
import { itemFallbackTitle, noteText, widgetKind } from '../studioModel';
import './designedStudioView.css';

function excerpt(item: StudioItem): string {
  const value = item.type === 'note' ? noteText(item) : widgetKind(item) === 'structured' ? item.data?.value : '';
  if (typeof value !== 'string') return '';
  const characters = Array.from(value.slice(0, 640).trim());
  return characters.length > 160 ? characters.slice(0, 160).join('') + '…' : characters.join('');
}

function Placement({ item, preview, children }: { item: StudioItem; preview: StudioViewPreview; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (preview === 'full') return children;
  const snippet = preview === 'excerpt' ? excerpt(item) : '';
  return (
    <div className="studio-designed-brief">
      <details className="studio-designed-envelope" onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>
          <span aria-hidden="true">{preview === 'title' ? '✉' : '≡'}</span>
          <strong>{itemFallbackTitle(item) || t('v5.studio.view.openItem')}</strong>
          <span aria-hidden="true" className="studio-designed-chevron">›</span>
        </summary>
        {open && children}
      </details>
      {!open && snippet && <div className="studio-designed-excerpt">{snippet}</div>}
    </div>
  );
}

export function DesignedStudioView({ view, items, renderCard }: {
  view: StudioViewV1;
  items: readonly StudioItem[];
  renderCard: (item: StudioItem) => ReactNode;
}) {
  const byId = new Map(items.map(item => [item.id, item]));
  return (
    <div className="studio-designed" data-theme={view.theme} style={{
      '--space-columns': view.columns, '--space-accent': view.accent,
      '--space-background': view.background, '--space-foreground': view.foreground,
    } as CSSProperties}>
      <header className="studio-designed-cover"><h2 className="serif">{view.title}</h2></header>
      {view.sections.map((section, i) => (
        <section className="studio-designed-section" key={i}>
          <h3 className="serif">{section.title}</h3>
          <div className="studio-designed-grid">
            {section.items.map(({item_id, span, preview}) => {
              const item = byId.get(item_id);
              if (!item) return null;
              return (
                <div key={item_id} style={{ '--space-span': span } as CSSProperties} className="studio-designed-placement">
                  <Placement item={item} preview={preview}>{renderCard(item)}</Placement>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
