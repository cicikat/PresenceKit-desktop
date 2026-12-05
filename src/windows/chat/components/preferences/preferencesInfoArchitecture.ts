import type { MessageKey } from '../../../../shared/i18n/locales/zh-CN';

export type ChatPreferenceTab =
  | 'local'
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
  { key: 'general', labelKey: 'v5.settings.general' },
  { key: 'interface', labelKey: 'v5.settings.interface' },
  { key: 'local', labelKey: 'v5.settings.local' },
  { key: 'petInteraction', labelKey: 'v5.settings.pet' },
  { key: 'other', labelKey: 'settings.category.other' },
];

// This documents placement only. Rendering stays explicit in PreferencesPanel.
export const CHAT_PREFERENCE_SECTION_IDS: Readonly<Record<ChatPreferenceTab, readonly string[]>> = {
  // 管理面板入口属于 connection；本机授权页复用原有设置与命令。
  general: ['language', 'connection', 'diarySync'],
  local: ['visualPerception', 'computerUse', 'deviceFileAgent', 'credentialVault'],
  interface: ['themes', 'chatHeader', 'layout', 'font', 'background', 'moodReactive', 'avatars', 'color', 'activityAppearance'],
  characterChat: ['currentCharacterStatus', 'reasoningDisplay', 'periodDate'],
  petInteraction: ['presencePopup', 'petVisualStyle', 'petMouse', 'petRoam', 'petRipple', 'playMode', 'desktopTts', 'call', 'coplay'],
  advanced: ['yandereVisual'],
  // v5 左轨无独立位的原有入口（cici 2026-12-05 拍板先全收进「其他」）：
  // 已删除的对话（原 Ribbon 归档）、帮助（原 Ribbon spec）、群聊、玩耍模式。
  other: ['archive', 'spec', 'group', 'toy', 'status', 'characterChat', 'advanced'],
};

export const ACTIVITY_PREFERENCE_KEYS = [
  'activity.reading.fontSize',
  'activity.reading.maxWidth',
  'activity.board.theme',
  'activity.chess.pieceStyle',
  'activity.debug',
] as const;
