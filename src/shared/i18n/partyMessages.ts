export const partyMessages: Record<string, Record<string, string>> = {
  'zh-CN': {
    player: '我的人物卡', character: '同行者', job: '职业', trait: '特质', background: '私人背景（选填）',
    body: '体魄', mind: '心智', agility: '敏捷', observe: '观察', persuade: '说服', fight: '格斗',
    scout: '调查员', careful: '善于捕捉细节', guide: '向导', calm: '临危不乱',
    confirm: '确认两张人物卡，开团后锁定初始配置', private: '背景仅供对应人物与主持人使用。',
    budget: '已分配', invalid: '请填好职业和特质，并用完各自的点数。', roster: '本团人物卡',
    missing: '本团未配置人物卡', healthy: '状态正常',
  },
  'en-US': {
    player: 'My character', character: 'Companion', job: 'Occupation', trait: 'Trait', background: 'Private background (optional)',
    body: 'Body', mind: 'Mind', agility: 'Agility', observe: 'Observe', persuade: 'Persuade', fight: 'Fight',
    scout: 'Investigator', careful: 'Notices small details', guide: 'Guide', calm: 'Calm under pressure',
    confirm: 'Confirm both cards and lock their starting values at entry', private: 'Backgrounds are for the respective character and the game master only.',
    budget: 'Allocated', invalid: 'Fill both occupations and traits, and spend the exact allowance on each card.',
    roster: 'Party cards', missing: 'No cards configured for this party', healthy: 'No conditions',
  },
};
