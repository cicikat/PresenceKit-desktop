export const loreMessages: Record<string, Record<string, string>> = {
  'zh-CN': {
    direct: '直接支持 · 字面关键词或常驻文本', converted: '已转换 · 可选纯文本片段',
    dependency: '需依赖 · 原宿主或外部资源', unsupported: '不支持 · 无法直接导入此设置',
    enhance: '启用世界书增强', sample: '本地试填正文或关键词', budget: '动态字数', depth: '递归深度', limit: '动态条数',
    notice: '试填不会发送。实际对话还会扫描最近五条正文，并按出演方式筛选常驻素材。深度为 0 时只匹配一层。',
    disabled: '未选用', duplicate: '重复文本，已合并', resident: '常驻触发源', separate: '单独处理，不参与触发',
    unmatched: '未命中', depthStop: '达到递归深度', overBudget: '超过字数预算', overLimit: '达到条数上限',
    triggered: '命中', order: '注入顺序', invalid: '请检查增强参数范围，选用素材不得超过 128 条、合计 24000 字。',
  },
  'en-US': {
    direct: 'Supported · literal keywords or permanent text', converted: 'Converted · selectable plain text',
    dependency: 'Requires original host or external assets', unsupported: 'Unsupported · cannot import these settings',
    enhance: 'Enable enhanced lore', sample: 'Local sample text or keywords', budget: 'Dynamic characters', depth: 'Recursion depth', limit: 'Dynamic entries',
    notice: 'The sample stays local. Live chat also scans the last five messages and filters resident text by role. Depth 0 matches directly only.',
    disabled: 'Not selected', duplicate: 'Duplicate text merged', resident: 'Permanent trigger source', separate: 'Handled separately, no triggers',
    unmatched: 'No match', depthStop: 'Depth reached', overBudget: 'Character budget exceeded', overLimit: 'Entry limit reached',
    triggered: 'Matched', order: 'Injection order', invalid: 'Check the settings and select at most 128 entries totaling 24,000 characters.',
  },
};
