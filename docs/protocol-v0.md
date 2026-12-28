# PresenceKit-desktop 协议 v0.1

> 状态：**现行、已冻结**（v0.1 legacy 正式协议）。本文件是桌面 wire 协议的唯一权威，后端多篇契约按 `PresenceKit-desktop/docs/protocol-v0.md` 引用本文件；v1 未排期、双端未实现（见文末 roadmap）。协议变更须同步后端契约与本仓 `docs/backend-integration.md`。
>
> 【轻修记录 2026-12-02】本篇头部原叠加的施工/验收记录已整段移出，本篇只保留现行正文；移出内容曾归档于 docs/history/protocol-v0-head-records.md，该归档件已随同日删除审计移出当前树，原文可由 git 历史找回。


DIST-02：`GET /video-call/state` 的顶层 `effective` 保留配置就绪语义。新增可选 `runtime_effective`、`endpoint_type` 和 `retry_after_seconds`；旧客户端继续按 `observe` 的 `unavailable`/退避时间重试。摄像头帧继续只上传主后端。

Brief 253.6 兼容扩展：POST /transcribe 保留 text，可返回 tone/audio_perception_id。
POST /desktop/chat 可附带 audio_perception_id，仅关联原样转写的语调；后端按 owner/char/channel/text
校验，5 分钟、一次性，失效时仅丢语调。send_chat IPC 对应 audioPerceptionId 可选参数；无新 WS 帧。

工单 A3 扩展：POST /transcribe 所有路径都返回 audio_perception_id（本地 STT 未开声学分析时仅标记语音来源），
可附 asr_quality {avg_logprob_mean, avg_logprob_min, no_speech_max, dropped_segments}（faster-whisper 才有）。
通话中一条消息由多个分段合成时，POST /desktop/chat 可带 voice_receipt_ids: string[]（最多 16）与可选
voice_receipt_texts: string[]（按位置对应各段原文），后端全部消费并取最差质量；旧 audio_perception_id /
audio_perception_text 继续兼容（客户端仍同时发送最后一段）。send_chat IPC 对应 voiceReceiptIds / voiceReceiptTexts。
后端据此给本轮记忆打 input_modality=voice 标记并在低置信时提示模型输入可靠性。

## Conversation calendar (2026-09-12)

Current: GET /chat-log/stats/calendar requires memory.read + state.read. All four metrics are scoped to owner + character; period=day/week/month/year with date, or start/end (up to 366 days). Missing history is null, never zero. Coverage and totals_partial disclose incomplete data. See backend `docs/modules/conversation/conversation-calendar.md`.
Roadmap: native desktop/mobile heatmap and day detail UI. Observe: real provider streaming usage and independent automation transport coverage. Existing history, WS/poll/ack/TTL remain unchanged.

## Brief 244：思考读取与消息标识（2026-09-11）

本单不新增/修改 WS 帧、正文、ack、TTL 或去重规则。HTTP /desktop/chat 的 canonical
turn_id 用于 GET /chat/turns/{turn_id}/reasoning（memory.read）；HTTP msg_id 只与
WS channel_message/message_segments/message_stream_* 的传输 ID 对账。
流式 msg_id 可以不同于 turn_id，禁止互换或按时间/内容猜测。当前 WS 未传 canonical
turn_id，因此 WS-only 消费端无明确关联时不展示入口。当前历史接口解析器也未返回已有日志
的 turn_id，恢复问题留后端工单。本仓只按显式字段为每次回复显示一个旁白入口；
具体 IPC 与降级见 backend-integration.md。


MCP 调用仍只在后端执行；桌面端只能收到不含远端工具细节的本地瞬态状态。

本文件是本仓与 `PresenceKit` 当前桌面通信协议的单一权威。v0.1 将现有 legacy 协议冻结为正式协议：不实现 v1，不协商 capabilities，不允许任一端单边新增 action。

## 连接

端点默认是 `ws://127.0.0.1:8080/ws/desktop`。连接由 Tauri Rust bridge 建立，并以 Bearer header 鉴权；token 不进入 URL 或 WebView。后端每 20 秒发送 `ping`，超过约 70 秒未收到 `pong` 时断开；客户端收到 `ping` 即回复 `pong`，60 秒无入站消息时主动重连，退避上限 30 秒。认证失败不自动重连。

## WebSocket 消息全集

| 类型 | 方向 | 字段 | ack |
|---|---|---|---|
| `hello` | C→S | `client: string`、`version: string` | 无 |
| `hello_ack` | S→C | `server_version: string` | 无 |
| `channel_message` | S→C | `content`、`msg_id`；可选 `source`、`char_id`、`round_id`、`sticker`、`artifacts[]` | 客户端立即回 `ack ok:true` |
| `message_segments` | S→C | `content`、`segments`、`msg_id`；可选 `source`、`char_id` | 无；只更新已有气泡 |
| `video_call_invite` | S→C | `invite_id`、`char_id`、`expires_in_seconds=10` | 独立置顶来电窗口；经 scoped HTTP 回传选择，不走 action ack |
| `credential_request` | S→C | `credential_request`（请求单公开视图：`credential_request_id`、`label`、`kind`、`site_name`、`url`、`username`、`notes`、`sandbox_task_id`、`expires_at`、`status`）、`ts` | 无；主窗口弹高优先填写窗，保存/拒绝经 Tauri 代理走 `/vault/*` REST，不走 action ack |
| `action` | S→C | `action`、`msg_id` | 执行完成后回 ack/nack |
| `ack` | C→S | `msg_id`、`ok`；失败可带 `error` | 无 |
| `ping` / `pong` | S→C / C→S | 无额外字段 | 无 |
| `message_stream_start` | S→C | `msg_id`；可选 `source`、`char_id`、`round_id` | 无 |
| `message_stream_delta` | S→C | `msg_id`、`delta` | 无 |
| `message_stream_end` | S→C | `msg_id` | 无 |
| `group_round_start` / `group_round_end` | S→C | `round_id`、`group_id` | 无 |
| `tool_status` | S→C | `status_id`、`kind`、`label`、`index`、`total`、`attempt`、`ttl_ms` | 无 |

`msg_id` 是不透明的非空字符串关联键。客户端不得把它解析为时间戳或数字，也不得依赖长度；
服务端保证自动生成的 ID 在同一进程内唯一。流式帧、canonical 消息与对应 ack 需要关联同一
对象时必须复用同一个 `msg_id`，不同并发 action 必须使用不同 ID。

`segments[]` 为 `{ type, text, perform? }`。`type` 是 `say | do | env | feel | narration`；`perform` 可选包含 `expression`、`intensity`、`head`、`posture`、`gaze`、`energy`，未知或非法字段忽略。

`channel_message` 可额外带 `sticker` 与有界 `artifacts[]`（id/filename/mime/size/download_url，可预览时加 preview_url）。这不是新的消息类型或 desktop action；旧客户端忽略未知字段。正文与本机绝对路径不在 payload 内。下载/预览走 HTTP `GET /chat/artifacts/{id}` 与 `/preview`（chat scope），由 Tauri 带 Bearer，不在 WebView 里裸 GET。

凭证保险箱填写请求（PR-4）：桌面主窗口收到 `credential_request` 后，`AppRoot` 校验请求单仍为 `pending` 且 `expires_at` 未过，才弹高优先填写窗并预填 `label`/`kind`/`site_name`/`url`/`username`/`notes`；载荷只含预填元数据，永不含秘密。用户点「保存并启用」经 Tauri `vault_create_credential` 代理 `POST /vault/credentials`（带 `credential_request_id`、`enabled=true`），点「拒绝」经 `vault_cancel_request` 代理 `POST /vault/requests/{id}/cancel`；失败在窗内显示，不静默。偏好面板「常规」页的密码保险箱分区经 `vault_list_credentials` / `vault_reveal_credential` / `vault_patch_credential` / `vault_delete_credential` 管理条目：列表默认掩码，明文只经 reveal 按需取回、只存组件状态，不落任何持久存储或日志。

工单 266 来电：桌面主窗口收到 `video_call_invite` 后仅在固定会话角色匹配时创建独立置顶窗口。接通/拒绝经 Tauri 代理 `POST /video-call/invite/respond`（chat scope）；后端 10 秒超时返回 `unanswered`，迟到或重复回执为 409。接通进入原视频通话页，不自动开启摄像头/麦克风。主人点击挂断，经 `POST /video-call/invite/hangup` 回传一次，后端产生单次主动候选。手机端不处理此事件。

`tool_status` 仅覆盖侧栏“动向”NOW，不创建聊天气泡、不追加 timeline，也不写入 localStorage 或 `uiPreferences`。`ttl_ms` 从客户端接收时刻开始计算，过期事件直接丢弃、重连后不重放。相同 `status_id` 原位更新 `queued → waiting → terminal`；不同调用在本地串行展示，每项至少展示 1 秒。`pending_confirmation` 不显示在 NOW，确认交互仍由既有聊天流程承担。`label` 只能是后端本地 policy 配置的展示名；载荷不得包含远端工具名、description、参数或结果。旧客户端忽略未知类型即可。

## Desktop action allowlist

v0.1 只允许以下 9 类：

| action | 主要参数 | 客户端行为 |
|---|---|---|
| `minimize_window` | 无 | 最小化当前窗口 |
| `open_url` | `url` | 打开受支持 URL |
| `show_notify` | `text`，可选 `title` | 显示通知 fallback |
| `media_play_pause` | 无 | 播放/暂停媒体 |
| `play_netease` | `song_id` | 播放网易云歌曲 |
| `dream_invite` | 无 | 打开 Dream UI |
| `toy_invite` | 无 | 已废弃；仅兼容确认，不开窗、不访问硬件 |
| `presence_nag` | `text`，可选 `avatar` | 偏好开启时显示单实例提醒 |
| `avatar_directive` | 表情/注视/手势字段 | 由 avatar directive 订阅层消费 |

动作名兼容 `action_type` 与 `type`，参数优先从 `params` 读取，再兼容顶层字段。缺少动作名、参数无效、执行失败或未知 action 均不得静默成功，必须回复 `ack { msg_id, ok:false, error }`。v0.1 不新增 action 类型。

## HTTP 发送与 WS 回复

旧 HTTP Dream/活动动画也复用 message_stream_*：start 可带 char_id 而无 domain/round_id，
传输层 source=reality 不能证明它属于现实。现实 UI 拒绝这种未定域的角色动画；
若 start 带 char_id，必须显式 domain=reality 并匹配当前角色才可接收，群聊轮次仍排除。
delta/end 仅按已接收 start 的 msg_id 处理；不修改 wire 字段、ack 或 canonical 接收规则。

`POST /desktop/chat` 是 v0.1 正式发送路径，不是过渡态。assistant 回复可能先从 HTTP 响应到达，也可能从 WS `channel_message` 到达；同一回复的 HTTP `msg_id` 与 WS `channel_message.msg_id` / `message_segments.msg_id` 对齐。流式传输 ID 可能不同于 canonical `turn_id`，不得互换。

ChatPanel 以 WS 为主路径、HTTP 为延时 fallback；精确去重、早到 segments、TTL 与容量上限见 [chat-correlation.md](contracts/chat-correlation.md)。

## v1 roadmap（post-v0.1，未排期，双端未实现）

| 目标 | 方向 | 状态 |
|---|---|---|
| `assistant_message` 替代 `channel_message` | S→C | 未实现 |
| `state_update` | S→C | 未实现 |
| `user_message` | C→S | 未实现 |
| `client_event` | C→S | 未实现 |
| `v/ts/payload` envelope | 双向 | 未实现 |
| hello capabilities | C→S | 未实现 |

## 工具链与动作旁白（2026-09-12，partial）
新增 tool_activity WS 展示事件；字段为 event_id、chain_id、char_id、source=reality、
origin=chat|autonomy、tool_name、status、ts。status 为 running/success/error/unknown/pending_confirmation。
无 ack、不进发言/TTS、不携带参数结果；ChatPanel 按角色过滤、按调用去重、同链连接。
历史 /chat-log 增加可选 entry_kind=narration 和 tool_activity；近期工具回执复用既有 30 条 action_trace，
与同 event_id 旧旁白对账。设置 chat.toolActivityVisible 仅控制本地展示，默认 true。
实现、验证及原生/手机 open 边界原见 docs/tool-activity-2026-09-12.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）。


## 按需截图三端接入（2026-09-12，partial）

原详见仓库 `docs/screen-observation-2026-09-12.md`（已随 2026-12-02 删除审计移出当前树，git 历史可查）。后端 `observe_user_screen` 通过独立 HTTP poll/result 请求活跃电脑或手机的新截图，UUID/凭据绑定、20 秒 TTL、30 秒设备新鲜度和本地授权均参与门控；图像只在内存中处理。

管理面提供全局开关、effective state 与 `/perception/screen/status` 无正文观测；电脑视觉观察页、手机系统配置页各有独立本地授权，默认关闭。全局开启时自主工具继承启用，显式工具禁用优先；角色消息继续走原通知/免打扰链路。桌面 IPC 新增可选 onDemandEnabled；手机使用专用 screen_observation 通道与无障碍 worker，不改 mobile poll/ack/relay。

实现及构建/定向测试通过，真实双设备、锁屏、OEM 后台及 VLM/消息联合验收保持 open。管理面既有国际化测试 3 项失败保持 open，详见施工记录，不能将静态检查作为真实设备验收。


## 工单284当前合同

Reality 活动对话由同一 owner/char 的 canonical turn sink 落盘，使用原有脱敏、来源与回合去重。阅读、棋局和 Minecraft 保留独立交互界面；回复只由调用窗口消费，不进行全局主聊天伪流转播。结构化棋步、页面正文、文件和工具回执不批量转换成聊天消息。Dream 隔离不变。

活动请求可携带 request_id，重试须复用同一值；返回 turn_id、msg_id、request_id、source_ref。配置 owner 是服务端身份，客户端不能用 uid 切换用户。新状态使用 revision 比较写入，旧快照拒绝覆盖；state_events 保留实际状态变化。活动对话的 canonical event 携带 activity_record 引用，派生记忆可通过源 event 回到完整分页记录。旧局部 transcript 可原地查询，不自动导入历史或增加指标。

GET /activity/records（state.read）默认仅列来源元数据；指定 source_ref 才读取原文。query_activity_records 使用 dispatcher 身份；未指定引用时关键词/时间查询跨当前身份的活动原文。概要是 revision 绑定的分段摘录，标注 coverage/pending，回复发送后构建；失败保留原文，后续对话或关闭重试。canonical 撤回也遮蔽已关联的局部召回，并使旧概要失效。

表达状态 has_signal=false 表示无短时信号，区别于明确 neutral。来源 turn/source_at/version/expires_at 可观测，最多30分钟且只读不续期；旧固定 mood 不转成新余韵。prompt 的 expression_afterglow 是可裁剪层，prompt_eligible 表示资格，实际注入以 prompt 观测为准。没有新增模型情绪检测、随机活动或成长等级控制开关。
## 292-B 陪玩HTTP设备采集扩展

新增POST `/coplay/device/poll|result`（activity+sensor.write+ws.desktop），20秒一次性租约绑定连接/角色/配置；GET `/coplay/state` 可选collection状态。采集运行在Windows客户端，现有视觉runner生命周期持有，不增加WS消息、IPC或聊天字段。截图最多1280边/1MiB JPEG，需本地按需截图许可、后端开关及前台游戏归属；离线不推断退出。详见backend-integration.md及后端docs/coplay-device-contract.md；真实设备联合验收observe。


## 294 生成图产物
既有 artifacts[] 支持可选 kind=image 和 image/png、image/jpeg、image/webp。沿原即时回复/推送/历史链路保留元数据，旧文本卡片兼容；chat scope 与会话/角色授权不变。使用固定id的原产物端点带鉴权加载，不拼接带token的图片URL。显示缩略图、放大和失败重试，25MiB有界传输。
桌面使用 preview_chat_image IPC 返回data URL，下载使用原保存对话框；手机复用ChatImage全屏缩放，saveChatImage(name,mime,bytes) 经AppSettingsStore/PlatformSettingsChannel/MainActivity通道调用系统ACTION_CREATE_DOCUMENT保存二进制图片，不新增存储权限或后台服务。模型密钥、默认连接、角色白名单与用户prompt约束由后端管理面统一配置，客户端不复制设置。真实图像服务/原生窗口/真机保存器验收为observe。
### Computer Use 的 HTTP 扩展（CU-05）

Computer Use 的授权与截图定位走 REST。现有 WebSocket 消息结构继续适用于桌宠订阅。见 [后端接入](backend-integration.md#302-cu-05-云端视觉)。

322 设备开关授权通过 `/computer-use/poll` 的 `switch_authorization` 协商。后端按心跳续租，设备还可因关闭、紧急停止、锁屏或断连撤销授权。新设备收到 `list_windows` 后回传带身份的窗口列表，`focus_window` 只接受本任务已列出的窗口句柄。后续帧和输入绑定选中窗口。先部署后端，再启用新桌面。


313 ambient uses REST /sensor/ambient with a scoped Reality session; the desktop WebSocket wire protocol does not carry these readings.
313 B: `device-file-agent.v1` HTTP polls may advertise `operations` for independent read commands `list_dir/stat/find_name/search_text/read_page`. Old clients omit this field; the updated backend returns `unsupported_operation` instead of sending an unsupported command. Atomic action options are JSON in `query`; discovery returns bounded entries/cursor/truncation, read returns hash/line range/has_more. This does not change desktop WebSocket messages. Backend-first rollout is required.

File commands require immutable `operation_intent=inspect|search|read|edit|create`. Missing/unknown intent is rejected. The desktop rejects writes and journal entries for read intents even when the folder grant permits writing; create intent cannot patch/undo, and subsequent commands cannot elevate intent. Update the backend before this desktop; roll back the desktop first. An old desktop lacks this independent guard, and an updated desktop cannot consume commands from an old backend.


## 2026-11-27：单轮删除与服务端停止

Reality 聊天新增 Session-scoped `/conversation/state`、精确 turn delete 与 execution/request stop；WS `conversation_changed` 只做无正文 revision 提示。前台 2s state 补校准独立于原 ACK/seq/history_index，删除按 canonical turn_id 屏蔽迟到 history/WS/HTTP，恢复重读已加载旧日页。停止只保留安全已见前缀为显示记录，不写普通记忆，不保证上游停止计费或撤回已完成工具动作。

桌面 `shared/api/conversation.ts` → allowlisted Tauri `conversation_request`；右键确认删除，输入区停止与独立删除记录列表/详情/恢复/repair。`chat.recovery` 为 desktop profile 专用，手机 profile 不含。手机 `ConversationControl` → BackendClient，长按确认删除、输入区停止，仍 final-only WS，无恢复 API/UI。权限、归档、失败与 CAS 状态以后端为真；没有新增本地能力开关。

观测：后端 executions/state/mutations 与 desktop archive。自动化覆盖 scoped 请求、真实取消、迟到/重连过滤、长按菜单；desktop 隔离组件浏览器验收不等于 native/双设备/真实模型验收。未安装新包、未生产部署。旧无可靠来源的 facts/identity 不做猜测批量删除，恢复向量待既有 missing-projection 修复，Dossier 源恢复后需重算。

## 气泡心情

POST /v1/chat/moods 使用 chat 与 X-Presence-Session。读取传 turns（最多 64 个稳定轮 ID），返回 rows 和 palette。写入传 turn、服务端 anchor、version、op、emoji（空串撤销）。409 刷新，conversation_changed 的 mood 只刷新当前态，断线重读。无锚点不操作。
