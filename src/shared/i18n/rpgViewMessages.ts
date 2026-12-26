export const rpgViewMessages: Record<string, Record<string, string>> = {
  'zh-CN': {
    self: '我的调查', companion: '同行者 · 同场目击', together: '已会合', apart: '分头行动',
    move: '前往', share: '分享这条线索', auto: '让同行者行动一次', left: '剩余次数',
    wait: '让同行者等待', stop: '中断并等待', waiting: '同行者正在等待', empty: '暂无共同目击记录',
    hint: '会合后可逐条分享线索', failed: '行动未确认，请查看最新进度。', invalid: '无法读取分头调查信息',
  },
  'en-US': {
    self: 'My investigation', companion: 'Companion · shared observations', together: 'Together', apart: 'Apart',
    move: 'Go to', share: 'Share this clue', auto: 'Let companion act once', left: 'Turns left',
    wait: 'Ask companion to wait', stop: 'Interrupt and wait', waiting: 'Companion is waiting', empty: 'No shared observations yet',
    hint: 'Meet up to share individual clues', failed: 'Action unconfirmed. Check the latest progress.', invalid: 'Investigation unavailable',
  },
};
