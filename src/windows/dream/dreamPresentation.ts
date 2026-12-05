/* 梦境呈现模式（工单 Phase 4）：持久化在 uiPreferences
 * `dream.presentationMode`，默认 live2d。text / live2d 是真实
 * 舞台；three / video 目前只有诚实占位，可一键回切。 */

export type DreamPresentationMode = 'live2d' | 'text' | 'three' | 'video';

export const DREAM_PRESENTATION_MODES: readonly DreamPresentationMode[] = ['live2d', 'text', 'three', 'video'];

export function isDreamPresentationMode(value: unknown): value is DreamPresentationMode {
  return value === 'live2d' || value === 'text' || value === 'three' || value === 'video';
}
