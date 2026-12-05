/* ============================================================
 * DreamFutureStage — 3D / 视频呈现的诚实占位（工单 Phase 4）
 * 原型口径：three / video 标注「即将支持」。这里不假装能用：
 * 说明状态，并提供一键切回立绘呈现的真实按钮。
 * ============================================================ */

import { useI18n } from '../../../shared/i18n';
import type { DreamPresentationMode } from '../dreamPresentation';

export function DreamFutureStage({ mode, onBackToLive2D }: {
  mode: Extract<DreamPresentationMode, 'three' | 'video'>;
  onBackToLive2D: () => void;
}) {
  const { t } = useI18n();
  return (
    <div style={{
      flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', padding: 24,
    }}>
      <div style={{
        maxWidth: 480, width: '100%', textAlign: 'center', borderRadius: 16,
        border: '1px dashed var(--dt-border)', background: 'var(--dt-surface-2)',
        padding: '34px 30px', color: 'var(--dt-ink)',
      }}>
        <div className="serif" style={{ fontSize: 19, fontWeight: 600 }}>
          {mode === 'three' ? t('v5.dream.future.threeTitle') : t('v5.dream.future.videoTitle')}
        </div>
        <p style={{ fontSize: 13, lineHeight: 1.8, color: 'var(--dt-ink-2)', margin: '12px 0 20px' }}>
          {mode === 'three' ? t('v5.dream.future.threeBody') : t('v5.dream.future.videoBody')}
        </p>
        <button type="button" onClick={onBackToLive2D} style={{
          padding: '9px 16px', borderRadius: 999, border: '1px solid var(--dt-border)',
          background: 'var(--dt-surface-deep)', color: 'var(--dt-ink)', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 13,
        }}>{t('v5.dream.future.backToLive2d')}</button>
      </div>
    </div>
  );
}
