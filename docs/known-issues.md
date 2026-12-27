# docs/known-issues.md — 已知问题与技术债

## 发行版模型与透明桌宠（2026-12-13，partial）

本机隔离 Windows release 已验证桌宠透明、独立关闭、主窗回收和模型失败时的粒子 / 通话头像降级。Live2D 的 Pixi 生产 CSP 兼容、Cubism 授权与模型分发、资源目录映射尚未解决；降级不代表原模型已经可用。其他显卡和实际用户安装版仍待复核。见 [工单与复现步骤](../cc-tasks/20261213-pet-install-compat.md)。

> 活文档口径（2026-12-04 文档整理）：本文件只保留可证未解决条目；「历史快照」与「已修复」两节已按删除口径移除，原文可由 git 历史找回。修复后请在本文件改状态或直接删除该条。

## 输入与切页的 20ms 目标（2026-12-05，原生实机 observe）

已隔离逐键输入与历史渲染，空间页保留实例并对只读数据做短期复用。生产前端隔离测试使用 240 个聊天气泡、25 次输入和 30 次切页，首次生产测量输入 P95 3.0ms、切页到下一帧最大 19.4ms；随后用独立脚本开启严格预算复测，输入 P95 3.2ms、30 次切页中 1 次达 23.2ms，20ms 断言未通过；重复进入空间的列表、详情与记忆读取均为 1 次。脚本 `scripts/ui-latency-browser.mjs` 可复测，设置 PLAYWRIGHT_PACKAGE_JSON、PERF_BASE_URL、PERF_OUTPUT_DIR；PERF_ENFORCE_BUDGET=1 可启用 20ms 预算断言。

该结果只覆盖已测本地交互与页面反馈，不包含网络完成时间，也不是任意页面、机器负载或真实 Windows WebView 的硬实时保证。正式安装版、大型真实会话和模型/背景同时运行仍需实测；保留 open，不以浏览器数据代替验收。读取仍使用既有鉴权/角色与 revision，不新增落盘状态，无跨端影响。

## 夜间配色原生验收（2026-12-05，observe）

炭灰/蓝灰夜间配色替换了原紫色渐变与发光效果；夜间主题已在隔离浏览器打开聊天、私密空间四页、五类设置、创作空间、活动页和其他菜单检查，覆盖日夜往返切换、草稿保留与窄窗；主题包与内置 token 一致性和文字对比度回归通过。原生 Windows WebView、用户自定义配色/背景叠加与正式安装包尚待验收；浏览器替身不代表后端或设备联调。此次仅配色与装饰，无跨端影响。

## 角色创建与发布创作空间（2026-12-05，open）

产品归属为角色创建/发布、用户整理修改已有空间。桌面创建按钮、CreateSpaceModal、createStudioSpace
与 create_studio_space IPC 已删除，空态不再要求用户新建。已有空间的便签编辑与引用整理保留。
后端最新 main 中 /spaces REST 及 core/studio_spaces 已实现，但 core/tools 与工具注册没有调用它们的
专用创建/发布工具；self_create、workspace_create 分别操作 self/工作区文件，不写空间编排。
因此角色尚不能通过专用工具创建空间或发布引用，此链路未完成，不能用 REST 测试冒充角色联调。
后续需后端注册角色工具，复用 owner/char/realm、引用校验、revision 语义，再验证角色创建与用户编辑闭环。
本轮 8 项定向测试、构建及 6 项隔离页面检查验证用户无创建入口、已有编辑与引用路径；未调用真实创建或发布。

## 导航弹层与废弃入口清理（2026-12-05，current / 原生实机 partial）

梦境提示已脱离导航滚动容器，作品预览已提升至窗口内容层并盖住侧栏拖动线；分组文字、底部便签与重复说明已移除。
连接状态在个人徽标右下角以红/绿点呈现；玩耍组件、开关、专用硬件调用已删除，旧邀请只做兼容确认。
752 项前端测试、生产构建、结构检查与 Rust 检查通过；生产前端 19 项隔离浏览器检查验证提示、预览层级、
红绿点、入口删除、旧邀请确认与窄窗，IPC 使用替身。真实 Windows WebView 的 hover/focus、预览窗口及多屏 DPI 尚待验收。

## 对话侧栏返回与窄窗（2026-12-05，current / 原生实机 partial）

返回对话不再强制展开侧栏，保留按布局持久化的开合与 tab。17 项隔离浏览器交互检查覆盖私密空间/创作空间/活动/群聊返回、两种开合状态与刷新恢复、草稿保留和显式状态入口；原生 Windows 窗口仍待验收。无新增落盘字段或跨端影响。
附件入口已合并，视频通话移至语音旁；窄窗隐藏绿色 Ribbon，内容侧栏保留点击开合并使用浮层，宿主菜单及管理面板原生转发已删除。
生产前端隔离浏览器检查覆盖窄窗布局、横向溢出、草稿保留及 Ribbon 显隐和内容侧栏原点击开合、
统一附件选择/预览/发送、混发限制及视频房间进入/返回。IPC 使用隔离替身，真实文件选择器、
麦克风/视频设备以及 Windows WebView 的缩放和多屏 DPI 验收仍待完成；不将浏览器检查等同实机验收。
后端及手机契约不变，无跨端行为影响。

## 私密空间封面与新只读投影（2026-12-05，current / 实机 partial）

共同记忆已切换中期/情景记忆概括，今日动向已切换 `/moments/today`；封面支持本地上传、手动裁切与确认保存。
生产前端的隔离浏览器回归覆盖取消、1800×300 裁切、刷新回读、保存失败保留旧图、窄窗与离线，14 项通过；
真实配置的三个后端读取端点均返回 200，Rust 检查及路径/存储用途测试通过。
浏览器回归的 IPC 为隔离替身；真实 Tauri 文件选择器、安装包重启回读及多显示器 DPI 尚未验收，不能等同实机通过。
本次不改变后端接口、权限或移动端行为；新增状态仅为桌面本地封面路径。

## Ribbon 梦境入口横杠（2026-12-01，current / 部分场景 observe）

已复现冷页面按钮 16×6px、
图标 0×0px，悬停加载 DreamWindow 后恢复 38×38px / 14×14px。入口样式原先由懒加载页面持有，
现移到 DreamEntryButton.css 随按钮加载。提示另已改为 body portal，避免被 Ribbon 滚动区域裁切。Edge 冷启动/刷新/焦点/
滚动恢复/两套主题验证通过，真实 Windows Tauri 开发窗口刷新及工具栏上滑后入口正常。
长时运行、最小化恢复、多显示器 DPI 与正式安装包仍 observe；窄窗分隔线压缩是另一个 open 项。
见 `scripts/dream-entry-browser.mjs` 及 session-ribbon 工单；无跨端影响。

## Session 自恢复（2026-12-01，代码 current / 实机 partial）

过期的新操作、首次临时绑定失败与明确 session_not_found 后的后续操作可经原 RealitySessions 恢复。
不重放当前失败操作，不转移冻结语音/媒体身份；保留权限拒绝及未知结果对账。
21 项定向测试通过。真实后端重启、丢响应、双设备、Windows WebView 验收尚未运行；
WS 状态关联诊断与恢复中/断网的独立展示仍 open。详见施工单。

## 分阶段启动与首次离线 Session（2026-11-27，current / observe / open）

current：主窗口已移除绿栏空白底壳，HTML/React/本机配置检查使用同一加载页。生产隔离浏览器验证后端持续挂起或网络失败时窗口与设置仍可用，普通数据迟到不重建输入框、不丢草稿、不重复历史。

2026-12-01 已修复首次临时绑定失败永久缓存，下一次操作可重试，权限拒绝仍保留。真实安装版冷启动和物理断网/恢复待验收，稳定 200ms 仍 partial。详见 工单。

## 互动预览（partial）

本机调试资源曾缺少 space-preview.exe 与配套文件。当前受限环境下打包程序可启动，但 Chromium 启动退出，作品降级到静态页面。需在普通 Windows 桌面使用 scripts/space-preview-real-entry.mjs 复核点击和画面变化，再用实际客户端验证作品。保留隔离与静态回退。

## 启动白屏与 200ms 目标（2026-11-27，current / partial / open）

桌面启动与回复头像（partial）：浏览器隔离验证不能覆盖安装版 WebView2 冷启动和真实网络波动。仍需在安装版测量进程启动至输入框可见、连续回复及断线重连时的头像绘制。整段启动未达到 10 ms。

current：生产页面在 React 挂载前因 activeCharacter/backend/authGate 循环导入而停在绿栏空底壳的问题已修复；偏好、代码和本机 token 预查并行，设置及裁剪链路移出首屏。生产隔离浏览器最终首次页面约 195ms，热重载约 60–69ms；多轮冷页面仍出现约 216ms，稳定 200ms 目标 partial。原生安装版进程/WebView2 冷启动、真实文件 IO、DPI/GPU 和杀毒环境计时 open。不能以最后一次浏览器达标代替安装版验收。无跨端影响；证据、回归与运行命令见 工单。

## T4 Session Scope UI 联验（2026-11-24，open）

本地 Session 接入已提交检查点，隔离真实模型对话成功；最终版本的窗口重开历史、
服务端重启后失效反馈及附件/产物 UI 联验因用户停止 Computer Use 未完成。
旧无 Session 客户端不能配套新后端；未部署，远端 CI 和最终三仓 matrix 未验证。

## 首发额度失败提示（2026-11-22，observe）

聊天失败回执可携带模型额度错误，感叹号提示保留该原因和已有手动重发行为。隔离浏览器已验证原文、下一条草稿和请求去重。打包 Windows 客户端与线上新后端的联验待完成。见 [后端通信](backend-integration.md)。

## 工单56 流中断与历史显示（2026-11-15，observe / open）

第一轮 Markdown（observe）：合成浏览器、TS/Vite 和90项聊天/协议验证通过；
实际 Windows 安装包/WebView2、真实后端与 TTS 听感未验收。
旧 chat-send-retry-browser 的文字“重试”选择器与已有失败图标实现不符，脚本仍失败；
较新的 chat-recovery-browser 已覆盖该路径并通过。详见第一轮工单，不据单测宣称生产完成。

已修复流可见后忽略请求错误、失败回执删除部分正文；晚到完整回复原位替换，失败感叹号可显式重发。历史末尾 writer footer 不再显示。80项聊天测试、真实ChatPanel浏览器回归与构建通过；真实Windows断网及修改后的生产联调未验收，历史坏尾包形态仍open。见 [56交付](modules/chat/chat-recovery-stream-56.md)。

314（open / observe）：真实打包Chromium、ReactTSX、Three/WebGL、Rust保存回读/刷新及撤权后完整进程树退出已验证；完整Tauri窗口→远程HTTP→真实VLM、物理断网/崩溃/跨进程重启仍未验收。源码预览不执行Vite server/插件/任意npm依赖。撤权与在途native调用串行，响应超时20秒。macOS不广告browser能力。详见 [接入合同](backend-integration.md#314-隔离浏览器预览current--observe) 及相邻后端314交付记录。

318（open）：Windows Rust 文件测试覆盖原地修改、hash、反写保护和撤回。真实桌面聊天链路、物理断线、macOS 本机选择器和 TCC 待验收。JSON 以外的语法检查、构建和视觉检查返回 unknown。

> observe（2026-10-25）：情绪指令已补角色/来源/过期校验，原生切角和表演恢复仍待设备验收，见 [情绪接入合同](affective-engine-integration.md)。

## 桌宠侧边气泡（2026-10-27，current / observe）

current：侧边漫画气泡不覆盖立绘，按工作区左右位置选边；纯文本口型跟随每个显示段，修复后续段不张嘴。逻辑与实际 React/GLB 浏览器验证通过，原生坐标为模拟。真实 Windows 多显示器/DPI、拖动漫游、用户 TTS、Live2D 与发行窗口仍 observe；极窄工作区需要减小桌宠缩放以容纳侧翼。详见 cc-tasks/2026-10-27-pet-speech-bubble.md。无跨端影响。


## 307 聊天恢复（2026-11-12，current / 原生联调 open）

执行完成与正文恢复已分离；恢复查询不自动重发。2026-11-15 起，保留本地草稿的失败或未知结果
显示红色感叹号，允许用户显式用新 ID 重发；未知结果不保证原请求未执行。原恢复实现的 638 项 Vitest、
TypeScript、生产构建、cargo check 和真实 ChatPanel 的隔离浏览器场景通过。浏览器替换 Tauri/WS 外部边界，
未覆盖真实 Windows/Tauri 断网重连、快速重启、HTTP 返回中断及 OrangeVPS 部署联调，这些仍 open。
不支持 Web Locks 的旧 WebView 仅在单 WebView 内合并在途查询。Gmail 不在 307 范围。
规则、红绿证据与复现入口见 [聊天恢复契约](contracts/chat-correlation.md)。

2026-11-15 增量：41 项定向 Vitest、生产构建及真实 ChatPanel 隔离浏览器回归通过，覆盖失败提示、
双击只发一次、新 request_id、原气泡复用、保留新草稿、成功移除提示及既有恢复/去重。
截图为 ignored 产物 `.tmp/chat-send-retry.png`；真实安装版 Windows/Tauri 点击重发仍 open。
`npm.cmd run check:naming` 被未修改的 rigProfile/backgroundAssets/clipPlayer/roomToonValidation
测试中的 5 处既有字面名称阻断，本批新代码无该类命中。无新增协议、设置或手机行为影响。

312 将恢复收回后台。刷新时展示已保存的对话，成功后无正文的回执会触发历史补读。仅有旧请求 ID 且
服务端已无对应正文时没有可重建的用户消息。浏览器可模拟刷新和后台补读，原生 Windows 实窗刷新、
断线重连及部署联调仍 open。

## 叶瑄眼图绑定修复（2026-10-28，current / 原生窗口observe）

用户补充确认 hlr_yexuan_d5_20261027 后，原图对比复现06眼图与原生UV不匹配导致的重叠眼线/横条。已审计全部95个叶瑄目录，29个同类绑定逐项改为经过验证的兼容原始00图，含帝国槽1、零之帝国槽2；其余66个不同布局不批量换图。保留MOC、原生动作/表情/物理与原始归档，新增纹理文件名并更新配置引用/来源清单；29个完整原副本已备份。311张原生表情近景目检、145组左右眼端点、825次实际动作开始事件、29次重载、5368处引用和4938个资产哈希通过；28项Python测试通过。alpha覆盖率不再自动接受眼部绑定，见 docs/hlr-reviewed-eye-bindings.json、hlr-recovery-workflow.md 第8节及 cc-tasks/2026-10-28-yexuan-eyes.md。取证在Core.update提交边界记录参数，帧后库恢复的保存值不代表实际绘制值。真实Tauri/GPU窗口仍observe；不是宣称所有皮肤/游戏合成均已完整恢复。其他角色和官方示例的11个目录继续保持移出，无跨端业务影响。

## 叶瑄增量成品（2026-10-27，主体可用 / 游戏合成 partial）

本轮 115 配置中 114 生成最终运行候选；83 人物配置（含更新版、半身、幼年和 Q 版）通过实际 Core/Pixi 的嘴部、850 原生表情、2203 原生动作、重载与分开的逐图目检，已作为新 ID 安装。旧皮肤保留。冰峰专用 eye05、小山海主体11/12/13槽、帝国补充眼部和魔法帽等已恢复；不能再沿用旧“冰峰缺眼”状态。425 个本地配饰静态预设与原生表情分开计数。

仍 partial：27 动态卡面/场景层的完整背景、边界和游戏合成，1 黑色过场遮罩；这些没有安装为人物。布眼罩/绑带、玩偶样式、部分换装、绘画/专用渲染到纹理，以及白情2025单面辅助材质缺唯一绑定，保留省略与原始来源，不能称完整游戏外观。白情2024旧别名配置仍缺四项，原始审计保留阻塞。继续方向是原始绑定/材质证据或新资源，不能靠最高分或透明占位伪造完成。

入口：cc-tasks/2026-10-27-yexuan-incremental-runtime.md、hlr-recovery-workflow.md 第6/7节与本轮成品包 AGENTS.md。浏览器模拟 Tauri 传输，不写用户偏好；真实 Windows 双窗、用户 TTS/GPU 和发行包仍 observe。无跨端业务影响。

## 叶瑄剩余皮肤恢复（2026-10-25，主体可用 / 配饰 partial）

已逐 MOC 检查 13 份配置，找回独立眼图/素描本/额外服装绑定，新增 11 个主体皮肤变体。普通重复槽自动转换并未穷尽恢复可能，且清空 slot4 会删掉实际眼睛。冰峰腿/披风已找回，所需眼图 UV 仍不匹配本包通用眼图，未作为可用模型安装。其它未恢复的冠饰、帽子、狐耳或额外换装仍记录为省略，不能称完整游戏外观。工单见 cc-tasks/2026-10-25-yexuan-remaining-models.md，流程见 hlr-recovery-workflow.md 第 5 节。无跨端业务影响；真实 Tauri/GPU/TTS 仍 observe。

## 远程后端 WebSocket 状态（2026-10-18，partial）

根因：原生 tokio-tungstenite 默认未启用 TLS，HTTPS 聊天可用时 WSS 推送仍失败；首启只改 HTTP
而未联动 WS 也会遗留本机地址。已补 native-tls、默认地址推导/联动与保存自动重连，状态角标继续
等待 hello_ack。HTTP 认证测试不证明 WebSocket 可用。真实 Windows Tauri → 云端的证书、反代
Upgrade、握手、持续心跳和主动消息验收仍 observe，详见 `../cc-tasks/2026-10-18-remote-websocket-status.md`。

## Live2D 实际播音口型（2026-10-25，current / observe）

current：修复输出分析未绑定、Pet 误消费麦克风和 getTalking=false。生产 Pet/Room 的 HTMLAudio/WebAudio 验证覆盖静音、实际输出口型、分析不可用降级、暂停/重播/结束/卸载与 Idle 回归；原生动作的淡出按实际稳定状态验收。跨窗播音状态沿用已有行为事件，跨窗无音量样本时使用备用口型。2026-12-05 解除说话对原生动作通道的自动抢占，播音期间 Idle 与表情独立运行；真实模型连续播音、情绪叠加和显式手势的 Windows/Tauri 验收仍 open。真实 Windows/Tauri、用户 TTS 与设备仍 observe；见 [播音说明](live2d-playback.md)。剩余 HLR 模型与配饰未因本修复自动恢复。

## HLR Live2D 导入（2026-10-17，partial）

2026-10-25：统一批量实播验证发现并修复无 mask 模型卸载时 clippingManager.release 空引用；仅在释放瞬间补空 manager，绘制和真实遮罩释放不变。8 个无重复槽候选已完成浏览器画面/口型/动作及卸载重载检查，逐模型来源和最终基线见 [新版包恢复流程](hlr-recovery-workflow.md)。其余缺纹理或配饰绑定者仍阻塞，不用透明占位标作完整恢复。无跨端影响。

基础角色 `hlr_yexuan_mingyun_base` 已转换并通过真实浏览器渲染与动作链路检查。12 个重复配饰纹理槽尚未恢复，已用透明占位明确省略并记录来源清单；不能称为完整游戏外观。其它模型批量转换、游戏专用混合、原版点击反应、真实 Tauri 双窗和发行验收仍 open。见 [导入说明](live2d-resource-import.md) 和 `cc-tasks/2026-10-17-live2d-resource-import.md`。无新后端/手机契约。


## TV 真实动作导入（2026-10-11，partial）

已实播环胸/聊天，及点头/摇头/扶栏预览；证据见 [导入报告](motion-assets/tv-ual-import.md)。
环胸 900ms 插值过渡中双手/宽袖靠近或穿插，缺独立进入/退出动作；最终手腕、肩饰接触还需精修。
thinking 托腮、camera_reach、真实 Tauri/后端联调与其它皮肤目检仍 open。
头像启动失败后连接恢复刷新已通过生产主窗口浏览器夹具，真实退出重启为 observe。

## 角色资产与表演（CA-00～CA-09）遗留（2026-10-04，open）

工单：`cc-tasks/2026-09-27-character-assets-and-performance.md`。下列均**未做**，自动检查（vitest、tsc、cargo check）通过不代表验收。

- **真实窗口验收（open）**：Toon 材质与描边、表情映射、站姿、动作库、诊断，在 Room 与 Pet、开发与 Windows 发行版里一项都没有目检；Blender 参考场景比对也没做。
- **`.ptchar` 前端导入（open）**：后端 `inspect_character_package` / `install_character_package` 已有，缺前端入口、替换确认、revision 比较提示、`.prev/` 回滚入口；没有用真实包做过端到端和发行路径验证；安装/回滚流程只有路径、重复、映射的单测，摘要校验与替换回滚没有测过。
- **动作触发与素材（partial）**：2026-10-11 已接公共动作库及既有 perform 的头部/表情选择入口，不需要新增后端字段。任意 motion id、特殊摄像机动作仍不在后端契约中；预览 UI、缺失 authored 动作与真实窗口验收保持 open。见 `avatar-shared-motion-library.md`。
- **设置面板诊断入口（open）**：诊断快照与 `degraded` 可读可复制，但设置面板没有查看/复制按钮；Room 设置页曾有未提交改动，现已合入，可接。
- **本机覆盖管理界面（open）**：骨名映射、材质、表情、动作的预览与覆盖管理（CA-07）未做。
- **脸部 SDF 阴影（open，缺素材）**：需要用户提供与脸底色同 UV 的灰度阈值图，实现也未做。
- **脚接触与手部 IK（open）**：未实现，半身判定之外的脚滑无解。
- **GLASS 材质模板（open）**：识别后跳过。
- **Pet 不播放 GLB idle clip（open）**：只有形态键与程序化微动。
- **建模指南未被复现（open）**：`docs/人类说明书/room-model-import-guide.md` 已按实现重写，但没有从未配置的源模型走完整流程（CA-09 14.2），Blender 菜单级步骤未核实；`AGENTS.md`/`ARCHITECTURE.md`/`docs/pet-window-reference.md` 的入口同步未做。
- **当前样例模型的绑定问题（open）**：头发/眼骨须挂在头骨下，接缝顶点权重要统一，见上一条站姿断链条目；需用户重新导出。
- **双窗口与发行版回归（open，CA-08）**：双窗口一致性、发行包、性能与生命周期回归未开始。

## Room 可视化编辑器（2026-10-01，partial）

current：编辑模式右侧面板（对象清单 / 附加灯 / 阴影 / 外观预设 / 画面调色），Live2D 下仅调色；
详见 `frontend-structure.md` 与 `../cc-tasks/room-visual-editor.md`。静态测试、tsc、构建通过。
open：以下均需真实 Tauri 视频通话窗口目检，未做前不得视为验收——对象清单点选与 gizmo 联动、
改颜色/强度画面立即变、附加灯 helper 与代理球、阴影开关（含大场景 frustum）、`moodTint` 锁定提示、
调色在透明画布（alpha）下 bloom/暗角表现、窗口缩放后 bloom 不错位、5 个内置预设的实际观感（数值未经肉眼调校）、
Live2D `ColorMatrixFilter` 调色。关闭调色时帧率应与改动前一致（未做实测对比）。

## 自然站姿在断链骨架上造成脸发错位（2026-09-30，partial）

current：CA-03 的站姿偏移会沿父子链累加到头骨。当前 Room 模型同时带控制骨架与形变骨架，
脸跟着 `DEF-spine.*` 链走，头发与眼睛挂在另一分支，于是脸前移、头发与眼睛留在原地，看起来像头发往后错。
在线查看器只渲染绑定姿态，所以看不出来。`checkTopology()` 原本已经发现这些断链，但只打警告。
现在断链会作为门控：按躯干/左右臂/左右腿分组，链不完整的组不写站姿，并在
`standing.notes` 里说明原因，同时不把 `verified` 标成已完成。该模型五组全部跳过，
恢复为绑定姿态，外观与引入站姿之前一致。
open：这个模型本身仍没有自然站姿。要让它的站姿生效，得先用只导出 DEF 链的运行时导出
（`scripts/blender/export_runtime_glb.py`，尚未入库）重新导出；模型源文件未修改。
observe：浏览器/真实 Room 与 Pet 窗口的实测尚未完成，目前只通过从真实 GLB 节点树重建骨架的
单元验证确认五组全部跳过。
2026-10-03 追加（partial）：
- GLTFLoader 会把节点名里的 `. [ ] : /` 去掉，Blender 的 `DEF-eye.L` 到运行时是 `DEF-eyeL`，而候选骨名表按带点写，
  所以此前真实加载时只有 `DEF-spine` 一根骨被识别（头、眼、肩、四肢全部漏掉；单测直接造带点的骨名因此看不出来）。
  `BoneResolver` 现在把候选名、显式 boneMap 与实际骨名都按「去点号、小写」比较，真实 GLB 上 head/eye/肩/四肢均能识别。
- 识别修好后，躯干链断开（脸、眼、头发骨不在头骨之下）的模型会暴露另一个问题：呼吸、肩部噪声和头部微漂移
  只写在断开的链上，被拆成两半权重的头发接缝顶点（v008 的 Hair_Main 147/491、Hair_Fringe 12/74）被拉扯，
  headless 实测接缝 3–18mm。现在躯干链断开时跳过这三项连续待机动作（`standing.notes` 说明原因），
  同一脚本复测 15 秒待机帧间位移与漂移均为 0。
- 头发「骨骼与形态键抢同一处」的假设在该 GLB 上不成立：节点没有 `phys_chain` 属性，不会生成弹簧链，也没有 clip；
  `hairSway` 形态键不动发根（Hair_Main 顶部 15% 顶点最大 2mm，Hair_Fringe 为 0），但接缝处最大 53mm 的大幅摆动。
  是否就是用户看到的发根抽搐，需要真实窗口确认；根治仍是重新导出时让头发/眼骨挂在头骨之下。
open：真实 Room/Pet 窗口验收未做。
详见 `../cc-tasks/2026-09-27-character-assets-and-performance.md`。

## 角色资产与统一表演 CA-00（2026-09-29，partial）

current：六份可再生成的匿名 GLB 已由实际 GLTFLoader 解析，源码能力和 proposed/current 差异见
`character-performance-baseline.md`。现有 Room 可播 idle，Pet 尚无同等 clip 接线；现有导入器不读取
`character.json`，旧指南前文的可用承诺与后文现状互相矛盾。
observe：真实 Room/Pet 窗口的原行为、材质参考图、双窗口帧耗时与 10 分钟内存趋势均未采集；
匿名结构样本不能证明真实模型蒙皮、眼神或自然站姿。后续 CA-01～09 按工单推进，
未取得这些证据前保持 partial。此单只建立本地桌面验收基线，没有后端/手机消费或接口变化。
详见 `../cc-tasks/2026-09-27-character-assets-and-performance.md`。

## 主动视频来电窗口（2026-09-27，partial）

current：拒绝立即结束本地来电窗口并异步回报后端；倒计时到 0 后关闭窗口，关闭请求失败或卡住时销毁窗口。来电头像从邀请的角色 ID 读取，缺失时显示角色文字。
2026-09-27 后续修复：`capabilities/video-call-invite.json` 此前缺 `core:window:allow-destroy`，导致 `destroy()` 被 ACL 拒绝。由于窗口 `decorations: false` 且 `alwaysOnTop`，超时后按钮禁用、关不掉也点不动，表现为窗口卡死在屏幕最上层。已补该权限。
observe：真实 Windows Tauri 窗口中的超时、拒绝、接通，以及后端回执是否完成仍待复测。拒绝后若后端不可达，异步回执可能失败，后端仍以原 10 秒超时结算；没有改动服务端设置、手机消费或协议。
详见 `../cc-tasks/2026-09-27-video-call-invite-window.md`。

## 视频电话字幕与语音条（2026-09-26，partial）

current：视频电话不再渲染 `VoiceMessageBar` 控件；开启视频电话自动播放时，音频播放事件驱动 VN 字幕和人物说话状态；关闭时仅显示 VN 字幕。视频电话自动播放开关独立于桌面语音条开关。
observe：真实 Windows 视频通话窗口中的音频、字幕同步及两种设置组合仍待验收。后端 TTS 管理配置和手机消费路径未改。

## Room 场景相机预设（2026-09-26，partial）

current：支持提取 GLB 中多个透视相机，应用为人物镜头前正面站位及初始机位；
摆放模式可自由调整视角并在退出时保存。当前 `library_scene_v015.glb` 的 glTF `cameras`
数组为空，因此菜单给出导出提示。静态测试和构建覆盖代码路径。
open：含多个相机的新 GLB 与真实 Windows 视频通话窗口尚待验收；正交相机未作为预设。
本次仅改本机场景显示与偏好，无后端管理配置、端点、鉴权、手机消费或 relay 改动。
大场景人物拖出视野后可用底栏找回按钮按当前实时镜头重置人物站位与朝向；
右下角省略号已缩为 30px 浮动入口。真实 Windows 大场景拖动和找回仍待验收。

## Room 模型目录即时扫描（2026-09-26，partial）

current：开发版从 `public/room/`、发行版从设置页显示的本机可写 room 目录优先扫描和加载
角色/场景 GLB，内置资源兜底；设置页每 3 秒及窗口聚焦时刷新。切换仍保存与恢复场景×角色
机位站位。前端构建与 Rust `cargo check` 通过。
observe：真实 Windows 发行包新增 GLB、Room/Pet 模型渲染、来回切换机位仍待人工验收。
这是本机模型选择，不新增后端状态、管理面配置或手机消费路径；原视频通话服务调用链不变。

## 主聊天链跳过/失败后待机加载框（2026-09-21）

current：角色等待气泡由 pending 请求或空 `message_stream_start` 派生。HTTP 空回复
立即结算本地请求并结束对应空流；最后一条本地请求失败/结算后丢掉无主空流等待。
无本地请求的主动空流 8 秒后收起。右下角宿主 `⋯` 菜单可刷新页面重载 WebView。
observe：真实后端跳过主链、生成失败与空流迟到 token 的 Tauri 联调未跑。
未改后端/手机设置、协议或队列。

Brief 253.6 observe：语音凭据透传与请求层回归已完成，真实麦克风、Tauri 录音及远端 STT 联调未验收。
编辑转写文字后不再携带语调；语调来自服务可选字段，缺失为 unclear，不能当用户情绪事实。

## 聊天发送/重试/流式样式（2026-09-16，partial）

current：附件提交立即清空；失败原消息可手动重试且保留新草稿；样式标签流式即时渲染。
256 项测试、TypeScript、生产构建和隔离浏览器交互回归通过。
observe：真实 Tauri 文件路径上传、网络中断后后端是否已接收、手机联合与 release 验收未完成。
重试只复用本地气泡 ID；原 HTTP 契约无客户端幂等键，网络结果不明时不能保证后端恰好执行一次。
失败快照只在当前页面内存保存，重启不恢复。未改后端/手机，权限、队列、ack/TTL 不变。
open：后端三仓契约目录 `docs/contracts/three-repo/` 待其仓同步本条 current/observe 边界。
详见 `../cc-tasks/2026-09-16-chat-send-retry-render.md`。

## 聊天产物文件卡（2026-09-16）

current（2026-10-29）：桌面 ChatPanel 消费 live 与历史 `artifacts[]` 文件卡；刷新/翻页恢复首段卡片，纯文件回合可见。下载/预览走 Tauri Bearer，不新增 desktop action。
observe：用户本轮确认刷新与下载恢复可用；先前下载闪退未复现、根因未确认，未改下载实现。真实 Path C 端到端预览、release 验收仍待完成。刷新延时只在施工期间出现一次；后端日期/今日历史实测约 412/564ms，无持续延迟证据。
current：手机已有产物卡 UI；后台 pending 元数据补全仍为 observe。

## YOU 头像布局验收（2026-09-13，partial）

移除 transcript 对 YOU 头像重复预留的右边距；浏览器 1280/800px 几何断言及截图通过。
原头像开关与本地存储不变，无后端/手机设置、协议、权限或队列变化。
复验：设置 CHECK_YOU_LAYOUT=1 后运行 scripts/dream-isolation-browser.mjs。
真实 Tauri 窗口仍 open，后端跨仓总账待其仓同步；本单只修改客户端。

## 手机梦境广播 UI 隔离（2026-09-13，partial/open）

现实窗口误收旧 Dream 打字机流已修复，纯逻辑与浏览器 IPC 夹具回归通过；见
原 dream-isolation-2026-09-13 记录已随 2026-12-02 删除审计移出当前树（git 历史可查）。真实手机 + Tauri 联合验收仍 open。
后端无 domain 的旧动画缺完整请求归属；跨设备同时发 Dream/活动时的动画关联仍 open，
建议后端另单补 domain/request 归属。本单不修改其他仓库，后端三仓契约目录
同步待后端仓处理，不能把客户端过滤视为后端协议已升级。

## 资料接续联合验收（2026-09-13，observe）

后端图片/文档回读、生活记录待评估投递和静默工具结果接续已实现；管理面隔离实测与定向回归通过。
桌面无需新包，上传/WS/通知和本机截图授权不变。运行中后端需重启，真实桌面/手机/模型联合验证未完成。
设置职责原见 settings-control-audit.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）；后端详情见后端 `docs/modules/conversation/media-continuity-2026-09-13.md`。

### 聊天交互修整验收（2026-09-11，partial/open）

实现与浏览器夹具验证原见 ui-refinements-2026-09-11.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）。活动/群聊标准壳及 Design Mod
往返、气泡透明度、思考延迟占位与自动刷新、双端配色预览已实现。
open：真实 Tauri / 模型归档延迟 / release 验收；未跨仓修改后端总账，待后端仓同步。
思考空记录自动读取最多 30 次，缺 canonical ID 等待最多 60 秒；超时停止，不无限轮询。
手机思考入口已有源码（2026-09-17 只读核对），设备验收未执行；历史 turn_id 后端解析已实现，部署与真实重启联调仍 open。

### API 思考展开验收与跨端关联（Brief 244，2026-09-11，partial/open）

桌面 IPC、canonical 关联、每次回复一个居中旁白入口、角色与对话展示开关已实现；
详情原见 brief-244-reasoning.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）。展开不再显示模型/调用/来源字段。
**open：真实历史恢复验收**。2026-09-17 只读复核后端 chat_log._parse_day 已返回可信
assistant 元数据的 turn_id，并有 test_chat_log_turn_id.py 测试源码；本次未运行后端测试。
用户要求仅本仓，部署版本与真实重启恢复未确认；验收见
../cc-tasks/244-history-turn-id-backend-handoff.md。源码和夹具不等于运行中服务已验收。
open：真实 Tauri WebView + 真实后端 desktop token/模型归档联调、release 验收未完成；
浏览器 IPC 夹具不代表实机通过。手机已有 reasoning_widgets、showReasoning 设置和 loadTurnReasoning API（2026-09-17 只读核对），设备验收未执行。
仅收到 WS 的另一端没有 canonical turn_id（当前 WS 只有 transport msg_id），不提供
猜测入口；后端若补明确关联契约再接入。无关联旧归档、QQ/主动/Dream/Stage 仍 roadmap。
本单限定本仓，未修改后端 PresenceKit/docs/contracts/three-repo/（原 three-repo-interface-catalog）；
后端总账仍写客户端 roadmap，待后端仓按本仓验收文档同步 current/partial。
窄至 480px 且保留默认宽侧栏时，原布局会挤压整个聊天区；本单窄屏面板验收先收起侧栏，
全局小窗口布局适配保留 open，不以面板换行修复冒充整窗适配。

### Agent Runtime 浏览器旧后端 compatibility 路由待发布迁移确认（Brief 72，observe）

影响：桌面端不再配置 browser allowlist、提交或观测浏览器任务，也没有 Tauri bridge、
`bot_user_id`、URL/operation/params 缓存或恢复路径。后端 admin 面板独立拥有 worker、allowlist
和 task receipt；桌面端不会展示 token、cookie、profile、文件路径、完整 URL/query、页面正文或
原始参数。

证据：`tests/client-surface-retirement.test.ts` 锁定退役边界；真实 Tauri WebView 经 CDP
打开偏好并硬刷新后，旧标题、表单、提交按钮和 URL 输入均为 0。后端三仓接口总账仍将旧
owner bridge 标为 OpenAPI-deprecated compatibility，直到发布客户端完成迁移；当前 admin
`/settings/agent-runtime-browser*` 是唯一提交面。Brief 71 的旧 client 生命周期验收仍是
历史 `partial/open`，原验收记录见 git 历史中的 `docs/brief-71-acceptance-record.md`；运行验收登记见 `docs/runtime-acceptance-matrix.json`。

建议：由后端仓在确认发布迁移后删除 deprecated compatibility routes，并继续在 admin 面板完成
真实隔离浏览器验收；不得以这个历史缺口重新引入桌面任务表单、bridge 或自动确认/恢复行为。


- **苔庭 Design Mod（工单 66）** — `partial/open`。
  M1-M4 包结构、theme/layout、十个 Scene 节点、四组 subregions、presenter 错误木牌、DPR 像素植物、
  bounded edge 苔藓、Halo 与风铃 Island 已落地；manifest/入口语法、Design Mod 相关纯测试和 TypeScript
  检查通过。仍需 Windows 真实窗口验收：宽/窄窗口、100%/125%/175% DPI、双屏负坐标、拖窗同框、
  hide/restore、Mod A→苔庭→builtin ×20、Halo click-through、Island command ack，以及 release
  `resource_dir/design-mods` 读取。和纸纹理目前使用 CSS 纤维 underlay，`assets/washi.png` 位图待可用图像
  生成工具后补入；本 Mod 未新增 backend/mobile/API/WS/StateEngine 契约。

- **Design Mod freeform primitives and edge ornaments (work order 63)** — `partial/open`.
  Component composition, scene/edge APIs, bounded canvas ornaments, presenter
  selector isolation and lifecycle cleanup are covered by pure tests. Windows
  fixture acceptance remains open: verify five primitives at page edges/top,
  page and component ornaments through resize/tab switches, 100%/125%/175% DPI,
  negative multi-monitor coordinates, drag/window-motion interaction, and 20
  Mod/builtin switches. Native outer-window ornaments remain optional/open. This
  is desktop-local only; no backend or mobile settings, API, IPC, WS, queue,
  trace, or cross-repository contract was added.

- **Design Mod visual bleed and lifecycle closure (work order 62)** — `partial/open`.
  Contract, transform ownership, active-character diary scope, avatar revision,
  and awaited native teardown are covered by TypeScript/Rust tests. Windows real
  window acceptance remains open: verify transparent Halo pixels, 100%/125%/175%
  DPI, negative multi-monitor coordinates, 30-second Flow/Garden drags, avatar
  mutation refresh, and ten rapid Mod-to-builtin restores. This is a desktop
  local/UI repair only; it adds no backend setting, mobile setting, HTTP route,
  WS message, queue, trace, or cross-repository contract.

- **Design Mod lifecycle and content rect fix (work order 64)** — `partial/open`.
  Scene-node unregister/rebuild and content-rect geometry regression tests are
  covered by TypeScript/Rust tests. Real Windows acceptance remains open for
  transparent Halo pixels, unequal bleed/inset at 100%/125%/175% DPI, negative
  multi-monitor coordinates, and repeated Mod/builtin teardown. This remains a
  desktop-local repair with no backend, mobile, HTTP, WebSocket, or IPC contract.

- **Status subregion renderer and hook scope (work order 65)** — `partial/open`.
  `SubStatus` now portals `mood`, `activity` (including presence), and `timeline`
  (including telemetry) to their registered mounts. The same `--status-*` hook
  values are written to every official child mount, and the pure contract tests
  cover parent ownership, subregions, presenter-only, and presenter-derived hook
  values. The debug fixture now attaches all three Status subregions, so its
  activity/timeline content is not left in the hidden fallback tree. Remaining
  acceptance is real Windows debug verification across default/subregions/
  presenter-only switches, wide/narrow windows, and 100%/125%/175% DPI; this is
  desktop-local UI only and adds no backend, mobile, HTTP, WS, or IPC contract.

- **运行时性能基线与真实窗口验收（工单 60）** — `partial/open`。快照采样、合帧、20Hz 预算、暂停/恢复、诊断节流、头像优先加载、prompt-assets 去重和窗口协调器已接入并通过纯逻辑测试；2026-08-17 已在 Windows debug/175% DPI 验证 fixture 三个 surface 的创建、跟随和暂停销毁，但尚未完成 release resource_dir 的进程私有字节、frame p95、click-to-ack、100%/125% DPI、双屏和 20 次切换实测，记录模板原见 `docs/brief-60-runtime-baseline.md`（已随 2026-12-02 删除审计移出当前树，git 历史可查）。
- **客户端可见回归与窗口生命周期（工单 61）** — `partial/open`。Ribbon tooltip、桌宠 native 状态回填/重试、Onboarding 检查超时和 Mod payload generation 隔离已通过自动化检查；真实 Windows 窄窗口、DPI、桌宠连续开关、Activity 失败恢复和 20 次切换仍需实窗验收。

> 修复前请先对照代码确认问题仍存在；修复后在本文件改状态或移到已修复区。

---

## 当前仍存在（2026-07-16 清盘后权威清单）

- **支出意向单确认 / 拒绝** — `open`（外部前置）。等后端 Brief 63 冻结鉴权、二次确认和审计契约后实现写入口。
- **v1 WS 协议与用户输入 WS 化** — `post-v0.1`，见 [protocol-v0.md](protocol-v0.md)；v0.1 的 HTTP `/desktop/chat` 是正式契约。
- **花园 harvest / vase 详情与操作** — `post-v0.1`，后端先冻结详情和写接口；v0.1 发布范围见 git 历史中的 `docs/release-v0.1.md`。
- **日记 emotion 数据** — `post-v0.1`；客户端已安全判空；v0.1 发布范围见 git 历史中的 `docs/release-v0.1.md`。
- **Garden daily lifecycle 端到端体感** — `observe`；需至少一周真实周期记录发言频率和多事件体感。
- **旧客户端迁移状态地图** — `observe`；继续以 `ARCHITECTURE.md` 迁移关系和本文为准。
- **ChatPanel 对账 timer 竞态测试** — `post-v0.1`；下一步把 timer orchestration 抽为纯控制器，用 vitest 假时钟覆盖 WS 先到、timer 先到和 fallback 命中。
- **Dream 期间 Reality park / 退梦 flush 端到端验收** — `open`。当前 `ChatPanel` 已保持挂载，Dream 使用 overlay，静态前置条件已满足；仍需在真实后端连接下于入梦期间注入 Reality `channel_message` + `message_segments`，确认 Dream UI 不显示、退梦只 flush 一次且分段不重复。
- **macOS 客户端首轮真人冒烟** — `open`。Release CI 已配置产出 Universal `.dmg`，但 Windows 开发机无法验证透明置顶桌宠、多窗口、Live2D/WebGL 与实际 Gatekeeper 流程。首个 macOS 包须标注 experimental，并至少确认启动、连接本机后端和聊天收发。macOS sensor 当前固定降级为不可用（`sensor_not_supported_on_macos`），不申请 Accessibility 权限也不上传空数据。
- **可信设计 Mod / native satellite 真实窗口 fixture 验收** — `partial/open`。54/55/56/57/58 的默认高度链、宿主恢复入口、manifest v1/v2、Rust surface 生命周期、能力判定、DPI/负坐标纯逻辑测试和 presenter 生命周期已通过；2026-08-17 在 Windows debug/175% DPI 实测 Halo 透明 click-through、三个 owned surface、move/resize/minimize/restore/close，并修复同步 WebView 创建 deadlock 与 satellite 初始化提前退出。仍需右/顶部 island 的视觉点击/ack、100%/125% DPI、双屏负坐标、20 次 Mod 切换与 release `resource_dir/design-mods`。macOS/Linux surface 仅记录为 experimental，尚无真人验收，不能以逻辑测试替代。

本轮已关闭：TTS 合成播放（后端合成端点、Tauri bridge、聊天/桌宠语音条、场景自动播放与跨窗口顺序播放均已接通）；Panes 历史 TS 条目、backend-integration L213、ChatPanel 三处内联 `15000`、Tauri 模板名、Header 偏好死按钮、system 消息气泡、SubFlow 跨角色单桶。system 样式经现有代码核对已先于本工单修好；关闭证据保留在 Git 历史。

## 拆分收口原生交互验收（2026-12-04，open）

工单73的结构、TypeScript、构建及梦境/语音24项回归已通过；真实 Tauri 完整聊天正文、拖拽上传和语音交互手工验收仍 not-run。此项不改变跨端协议，编译与逻辑测试不能替代原生窗口验收。

## Everyday Life 原生验收（observe）

聊天、偏好与其他浮层已在 Windows Tauri 开发窗口截图查看；生产构建的隔离 IPC 夹具覆盖正常历史、刷新恢复、发送、两处其他入口、群聊/归档/状态、花圃选择、日夜主题、窄窗口及短窗口。私人空间打开时共享 presenter 被误暂停的问题已修复，花园与日记继续沿原数据源读取。

正式安装包、多显示器 DPI、真实长对话流式/语音/附件和断网重连的综合验收仍 observe；隔离浏览器证据不等同真实后端或发行验收。

## 工具时间线原生窗口验收

工具历史结果泄露的展示投影与纵向折叠已修复；真实 Windows Tauri 窗口的流式工具更新、断线重连、跨页历史与不同 DPI 交互仍待实窗验收。纯逻辑和浏览器夹具不能替代此项。无跨端影响。

## 平滑吐字原生窗口验收

主聊天新回复已接入按气泡串行播放的本地平滑缓冲；真实 Windows Tauri 的连续工具回复、停止、重连、历史对账、语音切换与长回复滚动仍需实窗验收。纯逻辑和独立组件浏览器检查不能替代整页/原生验收。无跨端影响。

### 单人梦境立绘阅读（partial）

缺模型、断网、快速重入与阅读推进已用合成消息在浏览器核验。带真实模型的原生窗口和跨设备时序仍待验收。旧伪流事件没有会话标识，HTTP 最终响应按梦境归属校验。

### 历史上传图片（PK-14G，partial）

桌面按当前角色会话读取聊天历史中的可用图片，保留原附言并支持点击重试。缺少媒体引用、原件已过期或权限撤销时无法恢复。真实安装版上传、跨设备回显与原生窗口仍待验收。
