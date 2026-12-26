export const improvMessages: Record<string, Record<string, string>> = {
  'zh-CN': {
    open: '即兴开团', back: '返回已有剧本', saved: '已保存的模组', theme: '题材', difficulty: '难度', minutes: '时长（分钟）',
    easy: '简单', normal: '普通', hard: '困难', exclude: '禁用元素（用逗号分隔）', generate: '生成草案',
    limit: '题材限 1–200 字，禁用元素最多 20 项，每项不超过 40 字。', busy: '处理中…',
    draft: '草案仅保留十分钟，确认后保存为固定版本。', confirm: '确认并保存', cancel: '取消草案',
    unavailable: '即兴开团暂不可用，可以返回已有剧本。', failed: '草案未通过校验或请求未完成，请检查设定后重试，或返回已有剧本。',
  },
  'en-US': {
    open: 'Improvise', back: 'Back to existing stories', saved: 'Saved modules', theme: 'Theme', difficulty: 'Difficulty', minutes: 'Minutes',
    easy: 'Easy', normal: 'Normal', hard: 'Hard', exclude: 'Excluded elements (comma-separated)', generate: 'Generate draft',
    limit: 'Use 1–200 characters for the theme and up to 20 exclusions of 40 characters each.', busy: 'Working…',
    draft: 'Drafts expire in ten minutes. Confirm to save a fixed version.', confirm: 'Confirm and save', cancel: 'Discard draft',
    unavailable: 'Improvisation is unavailable. You can return to existing stories.', failed: 'Could not validate or process the draft. Check the settings and retry or return to existing stories.',
  },
};
