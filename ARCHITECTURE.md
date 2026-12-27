本地文件 Agent 在 Tauri 的 `device_file_agent` 模块执行文本文件操作，以专用 HTTP poll/result 与后端协调。文件授权由主窗口偏好中的 `DeviceFileAgentSettings` 发起，部署切换隔离原有授权。


> 本篇口径（2026-12-04 整理）：只记当前架构总览——入口、状态所有权、消息与身份、边界。头部与尾部的 dated 增量记录已按删除口径移除（原文可由 git 历史找回），细节见 docs/frontend-structure.md 与 docs/modules/ 各模块文档包。

本仓是 Tauri + React + TypeScript 桌面客户端。后端负责业务状态、生成、权限与数据；
桌面负责呈现、本机授权及受控动作。施工入口为 `AGENTS.md`。

本地文件 Agent 在 Tauri 的 `device_file_agent` 模块执行文本文件操作，以专用 HTTP poll/result 与后端协调。文件授权由主窗口偏好中的 `DeviceFileAgentSettings` 发起，部署切换隔离原有授权。

## 入口与窗口

Ribbon 的 DreamEntryButton 自行导入轻量入口样式，不能依赖懒加载 DreamWindow 的 DreamTokens.css；
梦境页面及其余样式仍按需加载，避免冷页面入口变成原生按钮横杠。无跨端影响。

`src/main.tsx` 按 window query 懒加载独立 WebView：chat（默认）、pet、presence-nag、
diary-detail、design-satellite。主窗口中 Room 覆盖 Chat；Activity/群聊由 ChatWindow
主区域承载，保持 ChatPanel 实例与草稿。Dream 是独立 pipeline 的 overlay，不复用现实聊天状态。

| 子系统 | 当前责任与入口 | 详细文档 |
| --- | --- | --- |
| ChatWindow / ChatPanel | LayoutHost、Ribbon、Sidebar、消息/附件/引用/重试、HTTP/WS 对账、历史与思考入口 | [前端结构](docs/frontend-structure.md)、[对账](docs/contracts/chat-correlation.md) |
| Dream | 扉页选本、单人/群梦、阅读/立绘、HUD、挽留与收尾、只读梦册；不写现实 StateEngine | [Dream HUD](docs/modules/dream/dream-hud.md)、[记忆](docs/modules/companion/memory.md) |
| Activity | 阅读、棋类、梦种等活动；API 集中在 shared/api/activity-api.ts | [前端结构](docs/frontend-structure.md) |
| Pet / Room | 粒子、3D、Live2D 与交互；Pet 消费主窗口转发，不自建 WS | [桌宠](docs/modules/pet/pet-window-reference.md) |
| Diary | 私密空间（src/windows/private/）只读角色日记与独立详情窗 | [后端接入](docs/backend-integration.md) |
| Private Space | v5 私密空间：共同记忆、私人日记、陪伴花园、生活与纪念日；全部消费 SidebarPresenters 的真实投影，无接口处诚实空态 | [前端结构](docs/frontend-structure.md) |
| Theme / Layout / Design Mod | 主题 token、布局槽位、可信 ESM 合成与 native satellite | [主题](docs/modules/design-mod/ui-mods.md)、[布局](docs/modules/design-mod/layout-mods.md)、[Mod 作者入口](docs/modules/design-mod/design-mod-authoring.md) |
| Tauri / sensor | HTTP/WS token、窗口、文件、动作及键鼠/视觉采集；截图本地授权默认关闭 | [后端接入](docs/backend-integration.md)、设置边界 |

Room 的 GLB 透视相机预设由 ThreeCallStage 的场景加载过程提取，经 RoomWindow 右下角菜单选择；
主动视频来电由主窗口 WS 邀请创建独立窗口；来电窗口按邀请角色 ID 读取头像，拒绝立即关闭并异步回执，超时关闭有本地销毁兜底。接通仍回到主窗口 Room。
所选机位与人物站位写入本机 RoomSettings，原有场景×人物组合记忆继续生效。
摆放模式允许轨道视角调整，退出时保存相机；视频通话摄像头采集和后端视觉路由独立。
大场景中人物离开视野时，Room 底栏可按当前实时镜头一键找回人物；相机预设菜单是右下角
独立的低干扰浮动入口。

## 状态所有权

- RealitySessions 是桌面 grant 生命周期唯一所有者：新操作过期续建、临时失败释放、明确失效按代际清除；authGate 不重放操作，冻结媒体仍核验原代际。真实设备恢复验收 partial，见 session-ribbon 工单。

- `src/shared/state/store.ts` 的 `STATE_FIELD_OWNERSHIP` 区分 backend-polled、backend-pushed、local-derived、sensor-derived；所有 engine 修改走其明确入口。
- 主窗的连接配置提交时先清空旧角色与会话授权；角色资源按连接代次失效。ChatWindow 立即用 HTTP 发现新角色，不依赖 WS 握手。
- ChatWindow 持有 StateEngine；Pet 经 Tauri 事件接收快照。ToolStatusOverlay 是短命显示覆盖，不回写业务状态。
- SidebarPresenters 共享轮询、订阅与 consumer 生命周期；官方 Sidebar 与 Design Mod 消费同一份只读投影。
- UI preferences 是外观、布局和本机交互偏好。文件为原生持久层，localStorage 为镜像/浏览器 fallback；[边界及兼容例外](docs/modules/design-mod/ui-preference-boundary.md)。
- 角色、会话、domain、工具权限和后端生命周期以服务端契约为准。当前 `character.active` 镜像仍参与过滤，是待迁移债务；用户要求的“本机固定会话角色”尚需端到端显式角色协议，不能视为已实现。

## 消息与身份

ChatPanel 保留失败请求的本地重发草稿，以红色感叹号提供显式重发；新请求 ID 复用原用户气泡，
旧请求轮询结束，当前输入草稿保留。恢复查询不自动重发，详见 [对账契约](docs/contracts/chat-correlation.md)。

HTTP 经 `src/shared/api/` → Tauri command → Rust reqwest（显式 no_proxy）；WebView 不直接 fetch 后端。
WS 经 `ws_bridge.rs` 原生 Bearer 握手与 Tauri 事件，token 不进入 URL 或 WebView。
原生 WS 支持系统证书校验的 WSS；默认地址随 HTTP 配置推导，自定义 WS 地址保留。
首启与连接设置页共享地址联动逻辑，保存后自动重连；Ribbon 仍以 hello_ack 判定实时连接。
协议以 [protocol-v0](docs/protocol-v0.md) 为准，不因产品版本叫 v1 而推定已实现 v1 envelope。

ChatPanel 当前协调发送、流式临时消息、canonical channel、分段补充和按日历史。
历史文件元数据由后端持久化，`chatHistory.ts` 统一为启动与翻页恢复首段文件卡，支持纯文件回合。
本地请求槽由 ChatRequests 按气泡 ID 独立持有，loading 从 pending/stream wait 派生；
空流等待在本地请求全部结算后立即收起，无主空流另有 8 秒上限；
HTTP fallback 定时器由 ChatReplyFallbacks 按同一本地 ID 持有。呈现仍经 ChatPanel adapter；
完整 reconciler 尚未完成。无 request_id 的早期 WS 不猜归属。
ChatRecoveryState 分离执行状态与正文可用性。刷新直接呈现历史，恢复查询在后台进行；
completed 缺正文时按关联 ID 补读历史，只有 not_executed 且有本地草稿时提供再次发送入口。
ChatReceiptPolling 集中管理有界退避和独立截止计时；API 合并在途 GET，并在支持时
使用 Web Locks 协调多个 WebView。角色/连接配置变化重挂载 ChatPanel，使旧观察失效；恢复契约见
[chat-correlation](docs/contracts/chat-correlation.md)。
`msg_id` 是传输关联，`turn_id` 是可信回合身份，本地气泡 ID 是呈现身份；一回合允许多个分段气泡。
思考读取仅接受明确 canonical turn_id。后端历史解析已有可选 turn_id，真实部署/重启恢复仍需验收。
提交立即清空 composer，失败重试保留原消息与快照，不覆盖新草稿；无服务端幂等契约时不承诺只执行一次。

Reality/Dream/Activity 的旧 pseudo-stream 缺 request_id，当前启发式过滤不提供并发归属保证。
不得把缺字段的 stream 猜成已确认会话。跨仓需求与本仓进度原见 9.17 工单（已随删除审计移出当前树，git 历史可查）。

## Design Mod 边界

可信本地 Mod 通过官方 portal/presenter 使用能力，不建立第二份 HTTP/WS/history/TTS/StateEngine owner。
主窗口保留偏好与管理面入口；隐藏、Dream 或覆盖时暂停相应运行时工作。
scene、satellite、snapshot transport 保持独立服务。激活代次、lifecycle 与资源 ledger
由非 React 的 DesignRuntimeCoordinator 持有；Host 负责 mount/portal 与公开 API 构造。
Rust 根据 manifest 和主窗计算 native bounds；公开 updateBounds 兼容入口仍存在，尚未完成单一写入口迁移。
用户要求保留旧调用兼容，不能擅自移除。原生 DPI/多屏验收状态仅见统一台账。

## 安全与设置

本机密钥仅置于 gitignore 的 client.local.json 或既有环境配置；桌面 token 不等于 admin 权限。
后端管理面维护模型密钥、路由策略、生成与运维观测；桌面设置只暴露已有授权能力与本机偏好。
桌面已移除 Agent Runtime Browser 控制面，不重新引入任务 URL、凭据或第二份后台台账。
新增文案走语义 i18n key，新增功能须核对原链路、后端管理面和手机消费面。

## 实现与验收入口

运行验收唯一登记：[runtime-acceptance-matrix.json](docs/runtime-acceptance-matrix.json)，
规则见 验收说明。自动化、夹具与真实设备证据分别记录。
剩余问题见 [known-issues](docs/known-issues.md)；接口变更同步 [backend-integration](docs/backend-integration.md)。

旧原型迁移：旧 UI 原型与 Python 桌宠仅为参考；当前各窗口实现以上述源码为准，不修改参考仓。
花园仍为只读，后续协议设计与未落地能力不得描述为 current。
历史施工叙述归档于 整理前快照，不作为当前契约。

## Everyday Life 界面与创作空间

- 主聊天 `ReplyRevealProvider` 按消息列表顺序排队，前一条接收并播完才允许下一条气泡出现；`useSmoothReply` 只在新到达的文字气泡上播放本地平滑缓冲，按接收均速的 85% 渐进显示；完整消息与回复对账仍由原 store/WS/HTTP 链路持有。历史初次挂载直接完整显示，canonical 到达保留未播完的尾部，卸载清理动画。无跨端影响。
- 聊天工具使用 `ToolActivityChain` 纵向可折叠时间线；`historyToolActivity.ts` 负责旧动作旁白的安全展示投影，工具结果不进入正文。折叠汇总状态由纯函数 `toolGroupStatus` 计算，不改变后端或手机契约。
- `src/shared/theme/everyday-life.css` 对齐 Everyday Life 原型：64px 左轨、255px 默认动向副栏、64px 对话标题、圆角消息与独立工具行。默认宽度不覆盖已保存的用户布局。`ChatHeader` 只展示角色、陪伴状态和通话入口，详细观测仍由原 presenter 提供。
- 左轨与偏好各提供同款 `OtherIcon`，左轨入口位于梦境下方。`OtherEntries` 共享群聊、删除归档、陪伴状态和帮助入口，统一回到 ChatWindow 的原动作；偏好「其他」另保留角色与对话、高级设置。偏好采用连接、界面、本机授权、语音桌宠、其他五类侧导航。
- 私密空间的记忆概括与今日动向使用冻结 Reality 身份的只读接口，日记/花园继续复用原 presenter；本机封面提供点击上传、手动裁切及遮罩，独立存于 avatars.json 的 private_cover。花园背景来自原型内嵌装饰素材，花圃选择与生长投影不新增持久状态或协议。以上外观调整无跨端影响。
- 创作空间 `src/windows/studio/` 接入后端 `/spaces`、`/studio/library`、`/studio/self-item`
  （契约见后端仓 `docs/contracts/three-repo/desktop-v5-studio-and-capabilities.md`）；
  HTML 产物只经既有 preview 通道 + `sandbox=""` iframe 渲染，不进主文档。
- 「一起做事」首页展示 `GET /capabilities/mcp` 的连接状态（`src/shared/api/capabilities.ts`），
  前端只保留展示白名单字段，不复刻任何 MCP 管理面。
- Room 的 VN 呈现器在 `src/shared/vn/`。Dream 通过 `dreamReader.ts` 只投影本场对话，阅读位置与现实消息独立，窗口之间禁止直引。
- Dream 全屏沉浸壳：左侧栏改为右侧默认收起抽屉，呈现模式（text / live2d / three / video）
  存 `uiPreferences` 的 `dream.presentationMode`；three / video 为诚实占位。
- 上述端点统一经新增 Tauri command（`src-tauri/src/commands/studio.rs`）以
  `no_proxy()` + Bearer 转发，前端不直连 HTTP。

## 子系统细节文档

共享 Live2D 驱动将说话口型与原生身体动作、表情分离，播音不自动抢占 Idle。

Room 屏幕/音频所有权、角色动作帧生命周期、Avatar 共享动作库、Live2D 资源与摆放、桌宠气泡等子系统细节不在本总览展开，见 docs/modules/room/、docs/modules/avatar/、docs/modules/pet/ 与 docs/frontend-structure.md 对应章节。

## Windows Computer Use（301）

CU-05 的云端截图授权由主窗口设置页在开会话时传入 Rust，随当前设备、角色和范围同步到后端。界面只读取授权状态。

`src-tauri/src/computer_use/` 模块持有短时本机授权，负责 UIA、截图、输入和停止。后端任务通过专用 HTTPS/HTTP scoped 轮询与回执关联，Tauri 状态供主窗口和桌宠消费。图片只保存在执行器内存，视觉定位时原生客户端直连已授权的本机或私网模型。

## 启动与交互延迟（2026-11-15）

主窗口入口直接调用 onboarding/startupCheck.ts 的 prepareOnboarding，与业务模块下载并行执行一次凭据检查。OnboardingGate 消费同一份结果，鉴权通过前不挂载聊天。

主窗口先渲染标题栏；偏好读取、AppRoot/Onboarding 代码和本机 token 配置预查并行，偏好就绪且鉴权通过后才挂载业务。`src/features/app/AppRoot.tsx` 管理主聊天与 Room 覆盖页及来电事件。Dream、设置整体与偏好子页由 shared/ui/deferredComponent 按需载入；设置首次打开后保留实例。activeCharacter 仅在显式刷新时动态导入 backend，避免与 authGate 的启动导入环。辅助透明窗口不使用 HTML 主窗底壳。无跨端影响；最新计时与原生 open 见 白屏修复工单，此前数据见 原工单。

## 分阶段启动加载页（2026-11-27）

主窗口 HTML 首次绘制显示完整加载页；Bootstrap 与本机鉴权检查复用 StartupSurface，不再出现绿栏空白底壳。语义文案来自 shared/i18n/startupMessages.ts，由 locale 与 Vite HTML 转换共享，中英文在 React 接管前后保持一致。前端就绪仅等待代码、权威偏好与本机配置，不等待后端 HTTP/WS；业务挂载后连接、历史与状态并行补入。辅助窗口 React 接管前不显示主窗加载页。无跨端影响；生产离线/挂起回归、首次 Session 失败的现有恢复限制和原生 open 见 工单。

## 聊天窗口自适应与入口边界

聊天区沿用一份 ChatPanel 与历史/草稿状态。内容侧栏保留原点击开合及窄窗浮层，绿色 Ribbon 在布局宽度不超过 640px 时隐藏，
恢复宽窗后重新显示导航；侧栏开合状态不因缩放改变，收起时不显示圆点。输入操作按 composer 宽度收为图标。
加号菜单统一选择图片和文件，原图片/文档分类和请求链不变；视频通话位于语音输入旁。
右下角宿主菜单、连接页管理面板入口及其本地原生转发服务已删除，偏好仍可从左轨进入。

创作空间的创建与发布归角色。桌面用户只整理和修改已有空间，不直接注册或调用创建空间 IPC。
后端现有 REST 已按 owner/character 隔离，但角色创建/发布工具在当前 main 中仍是 open；
self 文件与 Muse 空间编排不是同一存储，不能用 self_create 或 workspace_create 冒充发布工具。

创作空间侧栏显隐仅由 ChatWindow 持有，StudioWindow 以 navOpen/onToggleNav 受控接入；
左轨与内部箭头共用同一切换函数，沿用 studio.navOpen 偏好，不重复缓存。纯 UI 修复，无跨端影响。

对话侧栏的开合与 tab 由 `useChatAppearanceController` 持有，开合沿用按布局保存的本机偏好；页面返回只切换主视图，不展开侧栏或改写偏好。在对话页重复点击对话图标仍切换侧栏，显式状态入口仍打开对应面板。此导航修复无跨端影响。

输入草稿由单个 ChatPanel 的 ChatInputState 持有，输入区独立订阅；发送、语音和附件仍沿原链路读取同一草稿。页面首次挂载使用低优先级 transition，私密空间和创作空间在同一身份代际内保留实例，隐藏时暂停数据消费。只读投影与空间详情使用有时限的窗口内缓存；角色、连接配置及鉴权变化清空旧投影，不引入新的业务真值或持久化设置。接口和手机行为不变。
