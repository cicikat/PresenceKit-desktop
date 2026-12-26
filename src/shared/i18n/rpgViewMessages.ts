export const rpgViewMessages: Record<string, Record<string, string>> = {
  'zh-CN': {
    map: '地图', inventory: '背包', quests: '任务', visited: '已到访', ground: '地面', offers: '同行者可交换',
    supplies: '补给', noSupplies: '先使用食物补充体力', locked: '已上锁', mapUnavailable: '地图暂不可用，仍可尝试移动',
    pickup: '拾取', give: '交给同行者', take: '收下', equip: '装备', unequip: '卸下', consume: '食用（补给 +3）',
    self: '我的调查', companion: '同行者 · 同场目击', together: '已会合', apart: '分头行动',
    move: '前往', share: '分享这条线索', auto: '让同行者行动一次', left: '剩余次数',
    wait: '让同行者等待', stop: '中断并等待', waiting: '同行者正在等待', empty: '暂无共同目击记录',
    hint: '会合后可逐条分享线索', failed: '行动未确认，请查看最新进度。', invalid: '无法读取分头调查信息',
  },
  'en-US': {
    map: 'Map', inventory: 'Backpack', quests: 'Quests', visited: 'Visited', ground: 'On the ground', offers: 'Offered',
    supplies: 'Supplies', noSupplies: 'Eat before moving', locked: 'Locked', mapUnavailable: 'Map unavailable. You can still try moving.',
    pickup: 'Pick up', give: 'Give', take: 'Accept', equip: 'Equip', unequip: 'Unequip', consume: 'Eat (+3 supplies)',
    self: 'My investigation', companion: 'Companion · shared observations', together: 'Together', apart: 'Apart',
    move: 'Go to', share: 'Share this clue', auto: 'Let companion act once', left: 'Turns left',
    wait: 'Ask companion to wait', stop: 'Interrupt and wait', waiting: 'Companion is waiting', empty: 'No shared observations yet',
    hint: 'Meet up to share individual clues', failed: 'Action unconfirmed. Check the latest progress.', invalid: 'Investigation unavailable',
  },
};
