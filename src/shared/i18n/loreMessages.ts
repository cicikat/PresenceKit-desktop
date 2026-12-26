export const loreMessages: Record<string, Record<string, string>> = {
  'zh-CN': {
    conversions: '文本转换', sampleText: '本地试填消息', input: '输入', context: '发给模型', display: '助手展示',
    guide: '勾选后展开一次宏。输入和模型按顺序处理，助手展示用同一原文独立试算。只转全局字面匹配，可加首尾锚点，需自行指定阶段。仅展开公开变量。试填姓名、变量与消息留在本地。',
    patternError: '模式无效，仅支持 1–48 字的安全字面匹配', replacementError: '替换无效，仅支持 0–128 字纯文本',
    disabledSource: '源规则已停用', overflow: '跳过结果为空或超限的已选规则（最多 64 次、4096 字）', original: '查看原文',
    macroLimit: '超过 64 个宏或 4096 字，本次保留原始宏。', testChar: '角色名', testUser: '用户名', testValue: '试填变量',

    direct: '直接支持 · 字面关键词或常驻文本', converted: '已转换 · 可选纯文本片段',
    dependency: '需依赖 · 原宿主或外部资源', unsupported: '不支持 · 无法直接导入此设置',
    enhance: '启用世界书增强', sample: '本地试填正文或关键词', budget: '动态字数', depth: '递归深度', limit: '动态条数',
    notice: '试填不会发送。实际对话还会扫描最近五条正文，并按出演方式筛选常驻素材。深度为 0 时只匹配一层。',
    disabled: '未选用', duplicate: '重复文本，已合并', resident: '常驻触发源', separate: '单独处理，不参与触发',
    unmatched: '未命中', depthStop: '达到递归深度', overBudget: '超过字数预算', overLimit: '达到条数上限',
    triggered: '命中', order: '注入顺序', invalid: '请检查增强参数范围，选用素材不得超过 128 条、合计 24000 字。',
  },
  'en-US': {
    conversions: 'Text transformations', sampleText: 'Local sample message', input: 'Input', context: 'Sent to model', display: 'Assistant display',
    guide: 'Select a rule to expand macros once. Input precedes context. Display uses the original sample independently. Choose a stage for each global literal match with optional anchors. Only public variables expand. Sample names, variable and text stay local.',
    patternError: 'Invalid pattern. Use 1–48 safe literal characters.', replacementError: 'Invalid replacement. Use 0–128 plain characters.',
    disabledSource: 'Disabled in source', overflow: 'Skipped rules with blank output or exceeding 64 matches or 4,096 characters', original: 'View original',
    macroLimit: 'Over 64 macros or 4,096 characters. Kept macros unchanged.', testChar: 'Character', testUser: 'User', testValue: 'Sample variable',

    direct: 'Supported · literal keywords or permanent text', converted: 'Converted · selectable plain text',
    dependency: 'Requires original host or external assets', unsupported: 'Unsupported · cannot import these settings',
    enhance: 'Enable enhanced lore', sample: 'Local sample text or keywords', budget: 'Dynamic characters', depth: 'Recursion depth', limit: 'Dynamic entries',
    notice: 'The sample stays local. Live chat also scans the last five messages and filters resident text by role. Depth 0 matches directly only.',
    disabled: 'Not selected', duplicate: 'Duplicate text merged', resident: 'Permanent trigger source', separate: 'Handled separately, no triggers',
    unmatched: 'No match', depthStop: 'Depth reached', overBudget: 'Character budget exceeded', overLimit: 'Entry limit reached',
    triggered: 'Matched', order: 'Injection order', invalid: 'Check the settings and select at most 128 entries totaling 24,000 characters.',
  },
};
