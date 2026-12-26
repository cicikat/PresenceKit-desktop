export const dreamHomeMessages: Record<string, Record<string,string>> = {
  'zh-CN': {
    locked:'当前场次无法安全接续，仅供阅读。', sync:'刷新本场', conflict:'本场进度已变化，请核对最新内容后再发送。', lost:'未确认送达，请先核对最新内容。',
    novel:'小说', chapter:'章节', intro:'序章', mark:'点击段落或按回车标记阅读位置', portraitMissing:'立绘暂不可用，可继续阅读。',
    home:'梦境首页', resume:'继续本场', start:'新梦', worlds:'世界库', stories:'剧本模组',
    cast:'选角', replay:'存档回放', memories:'回忆图鉴', empty:'暂无可选世界，请在世界库导入并另存。',
    branch:'本场', unknown:'模式未知', turned:'回合', selected:'选择出演世界', missing:'原世界已不可用，请重新选择。',
  },
  'en-US': {
    locked:'This session is read-only until it can resume safely.', sync:'Refresh session', conflict:'Progress changed. Check the latest messages before sending again.', lost:'Delivery uncertain. Check the latest messages first.',
    novel:'Novel', chapter:'Chapter', intro:'Prologue', mark:'Click a paragraph or press Enter to bookmark it', portraitMissing:'Portrait unavailable. You can keep reading.',
    home:'Dream home', resume:'Continue', start:'New dream', worlds:'World library', stories:'Scenarios',
    cast:'Casting', replay:'Replays', memories:'Memories', empty:'No worlds yet. Import and save a world in the library.',
    branch:'Session', unknown:'Unknown mode', turned:'Turns', selected:'Choose a world', missing:'World unavailable. Choose another.',
  },
};
