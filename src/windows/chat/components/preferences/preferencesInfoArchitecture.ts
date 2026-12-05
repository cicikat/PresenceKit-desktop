import type { MessageKey } from '../../../../shared/i18n/locales/zh-CN';

export type ChatPreferenceTab =
  | 'general'
  | 'interface'
  | 'characterChat'
  | 'petInteraction'
  | 'advanced'
  | 'other';

export const CHAT_PREFERENCE_TABS: ReadonlyArray<{
  key: ChatPreferenceTab;
  labelKey: MessageKey;
}> = [
  { key: 'general', labelKey: 'settings.category.general' },
  { key: 'interface', labelKey: 'settings.category.interface' },
  { key: 'characterChat', labelKey: 'settings.category.characterChat' },
  { key: 'petInteraction', labelKey: 'settings.category.petInteraction' },
  { key: 'advanced', labelKey: 'settings.category.advanced' },
  { key: 'other', labelKey: 'settings.category.other' },
];

// This documents placement only. Rendering stays explicit in PreferencesPanel.
export const CHAT_PREFERENCE_SECTION_IDS: Readonly<Record<ChatPreferenceTab, readonly string[]>> = {
  // general 对账（v5 Phase 0/1）：渲染口径为准 — ComputerUse 与 DeviceFileAgent
  // 是 general 页的真实 section；adminPanelBridge 不是独立 section，它是
  // ConnectionSettingsPage 内的「管理面板」行，随 connection 一起登记。
  general: ['language', 'connection', 'diarySync', 'visualPerception', 'computerUse', 'deviceFileAgent', 'credentialVault'],
  interface: ['themes', 'chatHeader', 'layout', 'font', 'background', 'moodReactive', 'avatars', 'color', 'activityAppearance'],
  characterChat: ['currentCharacterStatus', 'reasoningDisplay', 'periodDate'],
  petInteraction: ['presencePopup', 'petVisualStyle', 'petMouse', 'petRoam', 'petRipple', 'playMode', 'desktopTts', 'call', 'coplay'],
  advanced: ['yandereVisual'],
  // v5 左轨无独立位的原有入口（cici 2026-12-05 拍板先全收进「其他」）：
  // 已删除的对话（原 Ribbon 归档）、帮助（原 Ribbon spec）、群聊、玩耍模式。
  other: ['archive', 'spec', 'group', 'toy'],
};

export const ACTIVITY_PREFERENCE_KEYS = [
  'activity.reading.fontSize',
  'activity.reading.maxWidth',
  'activity.board.theme',
  'activity.chess.pieceStyle',
  'activity.debug',
] as const;
