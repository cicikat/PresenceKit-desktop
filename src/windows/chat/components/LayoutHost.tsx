import type { CSSProperties, ReactNode } from 'react';
import { SLOT_IDS, type SlotId } from '../../../shared/layout/contract';
import type { LayoutManifest } from '../../../shared/layout/types';

interface LayoutHostProps {
  manifest: LayoutManifest;
  slots: Record<SlotId, ReactNode>;
  sidebarSize?: number;
}

export function LayoutHost({ manifest, slots, sidebarSize }: LayoutHostProps) {
  const orderedSlots = [...SLOT_IDS].sort((left, right) => (
    manifest.slots[left].order - manifest.slots[right].order
  ));

  return (
    <div
      className="chat-ui__layout"
      style={{ '--layout-ribbon-width': `${manifest.slots.ribbon.size ?? 64}px`, width: '100%', height: '100%', display: 'flex', flex: '1 1 auto', minHeight: 0, minWidth: 0, flexDirection: manifest.direction, position: 'relative', containerType: 'inline-size', containerName: 'chat-layout' } as CSSProperties}
    >
      {orderedSlots.map(slotId => {
        const slot = manifest.slots[slotId];
        const content = slots[slotId];
        if (slotId === 'sidebar' && !content) return null;
        const size = slotId === 'sidebar' ? (sidebarSize ?? slot.size) : slot.size;
        const style = slotId === 'main'
          ? { order: slot.order, flex: 1, minWidth: 0, minHeight: 0, position: 'relative' as const }
          : {
              order: slot.order,
              flex: size ? `0 0 ${size + (slotId === 'sidebar' ? 5 : 0)}px` : '0 0 auto',
              width: size ? size + (slotId === 'sidebar' ? 5 : 0) : undefined,
              height: '100%',
              minHeight: 0,
              minWidth: 0,
              display: slotId === 'sidebar' ? 'flex' : undefined,
              flexDirection: slotId === 'sidebar' ? manifest.direction : undefined,
            };
        const sidebarOnLeft = (manifest.slots.sidebar.order < manifest.slots.main.order) === (manifest.direction === 'row');
        return <div key={slotId} data-layout-slot={slotId} data-sidebar-edge={slotId === 'sidebar' ? (sidebarOnLeft ? 'left' : 'right') : undefined} style={style}>{content}</div>;
      })}
    </div>
  );
}
